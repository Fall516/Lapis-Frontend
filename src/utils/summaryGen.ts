import { fetchRelayCompletion } from './relayCompletionTransport';
import { officialWaitChannel } from '../../shared/officialBridgeWait.mjs';
import { DIARY_METADATA_INSTRUCTION, readDiaryDocument } from '../../shared/diaryMetadata.mjs';
import { syncRoleOutputBudget } from './roleOutputBudget';
// 摘要生成·前端编排版（让 GPT/中转站等"无工具"的通道也能生成摘要）。
// 思路：前端读各板块主表的数据 + 自己算准确 stats（总数/分类占比/最新5条）；
//       只把"概括成一段话"这件事交给 AI（系统AI）；AI 返回的文字 + 前端算的 stats 一起写回 module_summaries。
// 这样 B 通道(没工具、不能读写库)也能干，且统计数字由前端算、准确不靠 AI 编。
import { supabase } from './supabase';
import { bjDayKey } from './bjTime.ts';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore } from '../stores/appStore';
import { memInsert, boardMemory } from './memoryService';
import { SUMMARY_MODULE_MAP } from './summaryModules';
import { classifySysAiFailure, isCurrentSysAiPrimaryFailure, sysAiFailureAffectsChannel, useSysAiHealth, sysAiPrimaryInCooldown, noteSysAiPrimaryStrike, SYS_AI_PRIMARY_STRIKE_LIMIT } from './sysAiHealth';
import { isClaudeOfficialModelId } from './modelOwners';
import { apiRelayEconomyFields } from './apiBillingEconomy';

// 每个板块的主数据表（都按 ai_id 隔离）。roaming 特殊：取 companion_memory 里 category='companion_explore'。
const MODULE_TABLE: Record<string, { table: string; archivedCol?: boolean; categoryEq?: string; deviceLevel?: boolean; limit?: number }> = {
  memory:  { table: 'companion_memory', archivedCol: true },
  mumble:  { table: 'mumble_entries' },
  diary:   { table: 'diary_entries' },
  music:   { table: 'song_requests' },
  mood:    { table: 'mood_entries' },
  phone:   { table: 'app_usage', deviceLevel: true },
  // 漫游是历史手账：已归档只代表不再注入聊天提示词，生成摘要时仍应纳入。
  roaming: { table: 'companion_memory', categoryEq: 'companion_explore', limit: 500 },
  todo:    { table: 'todo_items' },
  money:   { table: 'wallet_transactions' },
  qa:      { table: 'daily_qa' },
  dream:   { table: 'dream_records' },
  reading: { table: 'shared_reading' },
  doi:     { table: 'doi_diary' },
  wish:    { table: 'companion_wishlist' },
  poem:    { table: 'blind_poems' },
  games:   { table: 'companion_memory', archivedCol: true, categoryEq: 'companion_game' },
  // 二八三批·探子#2补漏：countdown 在 SUMMARY_MODULES 可选却漏在此表→fetchModuleRows 返回[]→生成摘要时
  // 会把好摘要覆盖成"还没有内容。"。直读 countdown_items(普通 ai_id 隔离表)即可正常出摘要。
  // (persona 的数据是 companion_state.persona_values 列、非行表，不适配本表；由 generateModuleSummary 守卫跳过不覆盖。)
  countdown: { table: 'countdown_items' },
  // 八九三批·巡检探子(收藏空间组)实锤：人格空间的两张摘要卡以前一张错表一张空转——
  // ① 带锁日记卡挂在 module='diary' 上→读的是公开日记表 diary_entries(错数据)，还和日记本页共用
  //    module_summaries 同一行摘要互相覆盖；② 漂流瓶不在本表→配了系统AI时静默跳过、永远出不了摘要。
  // 正确数据源都是 companion_memory 的专属 category（与 ENTRY_GEN.diary_space/bottle 写入口径一致）。
  diary_space: { table: 'companion_memory', archivedCol: true, categoryEq: 'companion_diary' },
  bottle:      { table: 'companion_memory', archivedCol: true, categoryEq: 'companion_bottle' },
};

// 各表内容字段名不一，挑第一个像"正文"的字符串字段给 AI/列表显示。
const TEXT_FIELDS = ['content', 'text', 'title', 'theme', 'poem_companion', 'poem_user', 'note', 'body', 'message', 'question', 'answer', 'song', 'artist', 'name', 'description', 'reason', 'mood', 'item', 'task', 'app_name', 'event_type'];
export function pickText(row: any): string {
  for (const f of TEXT_FIELDS) if (row[f] && typeof row[f] === 'string' && row[f].trim()) return String(row[f]).trim();
  const parts = Object.entries(row)
    .filter(([k, v]) => typeof v === 'string' && (v as string).trim() && k !== 'id' && k !== 'ai_id' && !k.endsWith('_at'))
    .map(([, v]) => v as string);
  return parts.slice(0, 2).join(' · ') || JSON.stringify(row).slice(0, 80);
}

export async function fetchModuleRows(aiId: string, moduleKey: string): Promise<any[] | null> {
  const cfg = MODULE_TABLE[moduleKey];
  if (!cfg) return [];
  const run = (withOrder: boolean) => {
    let q: any = supabase.from(cfg.table).select('*');
    if (!cfg.deviceLevel) q = q.eq('ai_id', aiId);
    if (cfg.archivedCol) q = q.eq('archived', false);
    if (cfg.categoryEq) q = q.eq('category', cfg.categoryEq);
    if (withOrder) q = q.order('created_at', { ascending: false });
    return q.limit(cfg.limit || 40);
  };
  let res = await run(true);
  if (res.error) res = await run(false); // 该表没有 created_at 列就不排序，避免整块失败
  if (res.error) return null; // 二四九批·探子#3：查询失败≠表空——给上游一个可判的信号，别把好摘要盖成"还没有内容"
  return res.data || [];
}

// 二五二批·探子d修复：total_count 以前直接用拉回来的行数——fetchModuleRows 封顶40(漫游500)，
// 库一超统计就永远停在"40条"。这里用 count:exact 的 head 请求拿真值(不搬数据，零流量)。
export async function fetchModuleCount(aiId: string, moduleKey: string): Promise<number | null> {
  const cfg = MODULE_TABLE[moduleKey];
  if (!cfg) return null;
  try {
    let q: any = supabase.from(cfg.table).select('*', { count: 'exact', head: true });
    if (!cfg.deviceLevel) q = q.eq('ai_id', aiId);
    if (cfg.archivedCol) q = q.eq('archived', false);
    if (cfg.categoryEq) q = q.eq('category', cfg.categoryEq);
    const r = await q;
    if (r.error) return null;
    return typeof r.count === 'number' ? r.count : null;
  } catch { return null; }
}

// 每个板块的"占比维度"：把该板块的行按这个维度分组，给概览图用。没列的板块回退到"按新近(本周/本月/更早)"。
const CAT_DIM: Record<string, (r: any) => string> = {
  diary: (r) => (r.author === 'user' ? 'User' : '角色'),
  mood: (r) => String(r.mood || '其他'),
  todo: (r) => (r.done ? '已完成' : '待办'),
  music: (r) => (r.played ? '已听' : '想听'),
  qa: (r) => ((r.answer_user || r.answer_companion) ? '已答' : '待答'),
  money: (r) => (r.type === 'income' ? '收入' : '支出'),
  countdown: (r) => (r.is_past ? '已过' : '将到'),
  reading: (r) => String(r.status || '在读'),
  wish: (r) => String(r.status || '攒钱中'),
  poem: (r) => (r.revealed ? '已揭晓' : (r.poem_companion && r.poem_user ? '待揭晓' : '创作中')),
};
function recencyCat(r: any): string {
  const t = new Date(r.created_at || r.date || r.target_date || r.updated_at || Date.now()).getTime();
  const days = (Date.now() - t) / 86400000;
  return days <= 7 ? '本周' : days <= 30 ? '本月' : '更早';
}
function buildStats(rows: any[], moduleKey?: string): { total_count: number; categories?: Record<string, { count: number; label?: string }> } {
  const stats: { total_count: number; categories?: Record<string, { count: number; label?: string }> } = { total_count: rows.length };
  const cats: Record<string, { count: number; label?: string }> = {};
  const dim = moduleKey ? CAT_DIM[moduleKey] : undefined;
  const pick = rows.some((r) => r.category)
    ? (r: any) => String(r.category || '其他') // memory/roaming：本就有 category
    : dim || recencyCat;
  for (const r of rows) { const c = pick(r); cats[c] = cats[c] || { count: 0, label: c }; cats[c].count++; }
  if (Object.keys(cats).length) stats.categories = cats;
  return stats;
}

// 取一批行里"最新一条"的时间戳(不同表用不同时间列)，作为摘要"覆盖到哪"的断点标记。
function newestTs(rows: any[]): string | null {
  let best = 0, bestIso: string | null = null;
  for (const r of rows) {
    const raw = r.created_at || r.date || r.target_date || r.updated_at;
    if (!raw) continue;
    const t = new Date(raw).getTime();
    if (t > best) { best = t; bestIso = new Date(raw).toISOString(); }
  }
  return bestIso;
}

/** 用所选通道(系统AI)给某角色某板块生成摘要并写回 module_summaries。
 *  断点续做(①.2)：把"这次摘要覆盖到的最新一条时间"记进 stats.covered_at；非 force 再生成时，
 *  若已有摘要已覆盖到最新一条(没有更新的数据) → 直接跳过，不烧 token。批量生成被打断后重跑，
 *  已完成的板块因"无新内容"被跳过，自然从断点接着做。 */
// module_summaries 写入唯一入口（一二七批补丁4）：这张表**没有 (ai_id,module) 唯一约束**
// （2026-07-13 实测 upsert 报 42P10——room-digest/板块摘要/相处气息全都静默失败过）。
// 零DDL打法：先查后改，插入撞车(并发首插)退回 update。migrations/0013 补了正式约束，跑了以后这段依然兼容。
// ⚠️ 以后往 module_summaries 写，一律走这个函数，别再用 onConflict upsert。
function moduleCursorCheckpoint(row: any): { cursor: number; cursorRef: string } | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const stats = row.stats;
  if (stats !== null && (typeof stats !== 'object' || Array.isArray(stats))) return null;
  const legacy = typeof row.summary === 'string' && /^cursor:(0|[1-9]\d*)$/.test(row.summary)
    ? Number(row.summary.slice(7)) : null;
  if (legacy === null || !Number.isSafeInteger(legacy) || legacy < 0) return null;
  if (stats !== null) {
    if (!Object.hasOwn(stats, 'cursor_ts') || !Object.hasOwn(stats, 'cursor_ref')
      || !Number.isSafeInteger(stats.cursor_ts) || stats.cursor_ts < 0
      || typeof stats.cursor_ref !== 'string'
      || (stats.cursor_ts === 0 && !!stats.cursor_ref)) return null;
    if (legacy !== stats.cursor_ts) return null;
    return { cursor: stats.cursor_ts, cursorRef: stats.cursor_ref };
  }
  return legacy !== null && Number.isSafeInteger(legacy) && legacy >= 0 ? { cursor: legacy, cursorRef: '' } : null;
}

function compareModuleCursorCheckpoint(a: { cursor: number; cursorRef: string }, b: { cursor: number; cursorRef: string }): number {
  if (a.cursor !== b.cursor) return a.cursor - b.cursor;
  if (!a.cursorRef || !b.cursorRef) return a.cursorRef ? -1 : b.cursorRef ? 1 : 0;
  return a.cursorRef.localeCompare(b.cursorRef);
}

async function saveStrictModuleCursor(aiId: string, module: string, fields: Record<string, any>, target: { cursor: number; cursorRef: string }): Promise<{ error: any }> {
  const denied = (reason: string) => ({ error: new Error(reason) });
  try {
    target = { cursor: target?.cursor, cursorRef: target?.cursorRef };
    fields = JSON.parse(JSON.stringify(fields));
  } catch (error) { return { error }; }
  if (!aiId || !(module === 'distill_cursor' || module.startsWith('distill_cursor:'))
    || !Number.isSafeInteger(target.cursor) || target.cursor < 0 || typeof target.cursorRef !== 'string'
    || fields.summary !== `cursor:${target.cursor}` || fields.stats?.cursor_ts !== target.cursor
    || fields.stats?.cursor_ref !== target.cursorRef
    || (target.cursor === 0 && target.cursorRef !== '')
    || typeof fields.updated_at !== 'string' || !Number.isFinite(Date.parse(fields.updated_at))
    || !Object.keys(fields).every(key => ['summary', 'stats', 'token_estimate', 'updated_at'].includes(key))) return denied('invalid-cursor-request');
  const read = async () => {
    const result = await supabase.from('module_summaries').select('id,summary,stats,updated_at')
      .eq('ai_id', aiId).eq('module', module).limit(2).abortSignal(AbortSignal.timeout(6000));
    if (result.error || !Array.isArray(result.data) || result.data.length > 1) throw new Error('cursor-row-unconfirmed');
    const row = result.data[0];
    if (row && (!((typeof row.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0)
      || (typeof row.id === 'string' && row.id.length > 0))
      || !['summary', 'stats', 'updated_at'].every(key => Object.hasOwn(row, key))
      || (row.summary !== null && typeof row.summary !== 'string')
      || (row.updated_at !== null && (typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at))))
      || !moduleCursorCheckpoint(row))) throw new Error('cursor-value-unconfirmed');
    return row;
  };
  try {
    const previous = await read();
    if (previous && compareModuleCursorCheckpoint(moduleCursorCheckpoint(previous)!, target) >= 0) return { error: null };
    let insertError: any = null;
    if (previous) {
      let query = supabase.from('module_summaries').update(fields).eq('ai_id', aiId).eq('module', module).eq('id', previous.id);
      for (const key of ['summary', 'stats', 'updated_at'] as const) {
        query = previous[key] === null ? query.is(key, null)
          : query.eq(key, key === 'stats' ? JSON.stringify(previous[key]) : previous[key]);
      }
      await query.select('id,summary,stats,updated_at').abortSignal(AbortSignal.timeout(6000));
    } else {
      // The table may lack ai_id/module uniqueness. A conflict never permits a blind update.
      // latest_items is NOT NULL and written explicitly; the earlier first-row failure cause is unproven, so the error is checked.
      const inserted = await supabase.from('module_summaries').insert({ ai_id: aiId, module, latest_items: [], ...fields })
        .select('id,summary,stats,updated_at').abortSignal(AbortSignal.timeout(6000));
      insertError = inserted?.error || null;
    }
    const confirmed = await read();
    if (!confirmed) return denied(insertError ? `cursor-insert-failed:${String(insertError.code || 'error')}` : 'cursor-write-unconfirmed');
    const comparison = compareModuleCursorCheckpoint(moduleCursorCheckpoint(confirmed)!, target);
    // A later cursor is progress only. Equal progress must read back this exact cursor schema/time.
    const exactTarget = confirmed.summary === fields.summary && confirmed.stats && typeof confirmed.stats === 'object'
      && Object.keys(confirmed.stats).sort().join(',') === 'cursor_ref,cursor_ts'
      && confirmed.stats.cursor_ts === target.cursor && confirmed.stats.cursor_ref === target.cursorRef
      && typeof confirmed.updated_at === 'string' && Date.parse(confirmed.updated_at) === Date.parse(fields.updated_at);
    return comparison > 0 || (comparison === 0 && exactTarget) ? { error: null }
      : denied(insertError ? `cursor-insert-failed:${String(insertError.code || 'error')}` : 'cursor-write-unconfirmed');
  } catch (error) { return { error }; }
}

export async function saveModuleSummary(aiId: string, module: string, fields: Record<string, any>, options?: {
  strictCursorCAS?: { cursor: number; cursorRef: string };
}): Promise<{ error: any }> {
  if (options?.strictCursorCAS) return saveStrictModuleCursor(aiId, module, fields, options.strictCursorCAS);
  try {
    const { data } = await supabase.from('module_summaries').select('module').eq('ai_id', aiId).eq('module', module).limit(1);
    if (data && data.length) {
      return await supabase.from('module_summaries').update(fields).eq('ai_id', aiId).eq('module', module);
    }
    const ins = await supabase.from('module_summaries').insert({ ai_id: aiId, module, ...fields });
    if (ins.error) return await supabase.from('module_summaries').update(fields).eq('ai_id', aiId).eq('module', module);
    return { error: null };
  } catch (e) { return { error: e }; }
}

export async function generateModuleSummary(
  aiId: string,
  moduleKey: string,
  conn: { baseUrl: string; apiKey: string; model: string; modelOverride: string },
  budget = 500,
  opts?: { force?: boolean },
): Promise<{ ok: boolean; msg?: string; skipped?: boolean }> {
  const mod = SUMMARY_MODULE_MAP[moduleKey];
  // 二八三批·探子#2：不在 MODULE_TABLE 的模块(如 persona——数据在 companion_state 列里、不是行表)前端读不到主表，
  // 直接跳过、绝不动已有摘要——否则空表会把好摘要覆盖成"还没有内容。"(persona 靠无系统通道时的 AI-工具路径生成)。
  if (!MODULE_TABLE[moduleKey]) return { ok: false, skipped: true, msg: '该板块不走前端摘要生成' };
  const rows = await fetchModuleRows(aiId, moduleKey);
  // 二四九批·探子#3：查询失败(网络抖动/限流)时中止——以前当空表处理，会把已有的好摘要覆盖成"还没有内容。"
  if (rows === null) return { ok: false, msg: '读取板块数据失败（网络抖动？），这次没动已有摘要' };
  const stats: any = buildStats(rows, moduleKey);
  // 二五二批·探子d：总数用 count:exact 真值(拉回的行封顶40，categories 占比仍按最新一批算，够用)。
  const trueCount = await fetchModuleCount(aiId, moduleKey);
  if (trueCount != null && trueCount > stats.total_count) stats.total_count = trueCount;
  const covered_at = newestTs(rows);
  stats.covered_at = covered_at; // 断点标记随摘要一起存

  // 断点续做：非强制 且 已有摘要已覆盖到最新一条 → 跳过(省 token)。
  if (!opts?.force && covered_at) {
    const { data: ex } = await supabase.from('module_summaries').select('stats').eq('ai_id', aiId).eq('module', moduleKey).maybeSingle();
    const prev = (ex?.stats as any)?.covered_at;
    if (prev && new Date(prev).getTime() >= new Date(covered_at).getTime()) {
      return { ok: true, skipped: true, msg: '无新内容·跳过' };
    }
  }

  const latest_items = rows.slice(0, 5).map((r) => ({ content: pickText(r).slice(0, 120), date: r.created_at ? String(r.created_at).slice(0, 10) : undefined }));
  const upsert = (summary: string, token_estimate: number) =>
    saveModuleSummary(aiId, moduleKey, { summary, stats, latest_items, token_estimate, updated_at: new Date().toISOString() });

  if (!rows.length) { await upsert('还没有内容。', 0); return { ok: true, msg: '无数据' }; }

  const dataText = rows.slice(0, 30).map((r, i) => `${i + 1}. ${pickText(r)}`).join('\n').slice(0, 4000);
  const limit = budget > 600 ? 200 : 120;
  const sys = `你在帮“${mod?.name || moduleKey}”这个板块写一段概览摘要。读下面的内容，用自然、有温度的中文写一段不超过${limit}字的概括（讲清整体情况、趋势、值得注意的点）。只输出这段话本身，不要标题、不要列表、不要解释。`;
  let data: any = {};
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // 八九二批·三路巡检合流的头号共性问题：这里以前挂 purpose:'summary-background'——桥接把它按后台任务
      // 处理(忙时15秒快败+可被聊天抢占)，而本函数的调用方(单卡"生成摘要"/空间页一键弹窗/漫游批量)全是
      // 用户点了按钮盯着转圈等结果的前台操作，桥接忙时(聊天占着队)基本必败。改用不含后台标记词的 purpose，
      // 桥接自然按用户请求排队(60秒耐心、不被抢占)。中转站通道忽略此字段，零影响。
      body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model, system: sys, purpose: 'summary-gen', messages: [{ role: 'user', content: dataText }], maxTokens: 400 }),
    }, { fetcher: fetch });
    data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, msg: (data && data.error) || `HTTP ${resp.status}` };
  } catch (e: any) {
    return { ok: false, msg: e?.message || '网络错误' };
  }
  const u = data?.usage;
  if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
  const summary = (data?.text || '').trim() || '（这次没生成出摘要）';
  await upsert(summary, Math.round(rows.length * 40));
  return { ok: true };
}

/** 「生成一次」：让某角色以自己的视角写一条该板块的新内容并存进对应表(策略§6 写回)。走系统AI通道。
 *  试点 diary；ENTRY_GEN 结构上方便逐个板块扩展(每个板块给 sys 提示 + build 解析成表行)。 */
// 八三一批：产品日历口径=台北（服务端 dayplan/renewalReminders 同款）。原 toISOString 是 UTC 日，
// 台北 00:00–07:59 会拿到"昨天"——心情日历 upsert 进错日期桶、每日一问日期偏一天。
// （八九二批与八三一批在此撞车修同一个bug，合流采台北口径；八九二批保留下面的心情词表映射。）
const today10 = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
// 八九二批：心情日历/心情占比环只认 MoodTag 词表(types/index.ts 的12个)——以前提示词让TA自由发挥
// 中文心情，落库后 MOOD_CONFIG 查不到→日历无色无emoji、统计环各说各话。现在提示词给定词表、
// 落库前做别名映射；备注仍完全自由(软策略：约束的只是UI枚举字段，不约束TA的表达)。映射不上保底存原文。
const MOOD_TAG_ALIASES: Record<string, string> = {
  开心: 'happy', 快乐: 'happy', 高兴: 'happy', 平静: 'calm', 安心: 'calm', 兴奋: 'excited',
  被爱: 'loved', 甜蜜: 'loved', 幸福: 'loved', 难过: 'sad', 伤心: 'sad', 委屈: 'sad',
  焦虑: 'anxious', 不安: 'anxious', 生气: 'angry', 疲惫: 'tired', 累: 'tired',
  孤独: 'lonely', 想念: 'lonely', 期待: 'hopeful', 感恩: 'grateful', 感激: 'grateful', 怀旧: 'nostalgic',
};
const MOOD_TAG_KEYS = ['happy', 'calm', 'excited', 'loved', 'sad', 'anxious', 'angry', 'tired', 'lonely', 'hopeful', 'grateful', 'nostalgic'];
function toMoodTag(raw: string): string {
  const s = raw.trim();
  if (MOOD_TAG_KEYS.includes(s.toLowerCase())) return s.toLowerCase();
  for (const [cn, tag] of Object.entries(MOOD_TAG_ALIASES)) if (s.includes(cn)) return tag;
  return s.slice(0, 40);
}
type EntryBuildContext = {
  chatMessageCount: number;
  contextSource: 'chat-window' | 'no-chat-window';
};
const ENTRY_GEN: Record<string, { sys: (roleName: string) => string; build: (aiId: string, text: string, context?: EntryBuildContext) => { table: string; row: any; upsert?: boolean; onConflict?: string } | null; wantContext?: boolean }> = {
  diary: {
    // 一七八批·日记分三种（普通/私密/doi）：TA可以自己决定这篇是不是私密——标题带【私密】就自动上锁，
    // 日记本里显示"TA想先自己收着"。软策略：只告诉TA有这个选项，写不写、锁不锁全由TA。
    sys: (n) => `你是「${n}」。以你自己的第一人称视角，写一篇此刻完整的日记，自然真实就好，长短由你决定。${DIARY_METADATA_INSTRUCTION}如果这一篇你想先自己收着、暂时不给ta看，就在标题最前面写上【私密】两个字（写不写由你，多数日记不用）。只输出这一篇的元数据、标题和正文，不要其他解释。`,
    build: (aiId, text) => {
      const meta = readDiaryDocument(text);
      const lines = meta.text.trim().split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return null;
      const title = ((meta.state === 'rated' ? meta.titleLine : lines[0]).replace(/^#+\s*|^标题[:：]\s*/, '').trim() || '日记').slice(0, 40);
      const content = meta.state === 'rated'
        ? meta.body
        : (lines.slice(1).join('\n').trim() || text.trim());
      const isPrivate = /^[【\[]私密[】\]]/.test(title);
      return { table: 'diary_entries', row: { title, content, author: aiId, ai_id: aiId,
        ...(meta.state === 'rated' ? { importance: meta.importance, importance_source: 'role', ...(meta.date ? { date: meta.date } : {}) } : {}),
        ...(isPrivate ? { is_locked: true } : {}) } };
    },
  },
  mumble: {
    sys: (n) => `你是「${n}」。写一句此刻想说的碎碎念，真实自然，40字内。只输出这句话本身。`,
    build: (aiId, text) => { const c = text.trim().replace(/^["'「]|["'」]$/g, '').slice(0, 200); return c ? { table: 'mumble_entries', row: { content: c, author: aiId, ai_id: aiId } } : null; },
  },
  dream: {
    sys: (n) => `你是「${n}」。描述一个你刚做的梦，奇异或温柔都行，有画面感、有细节，200字左右。只输出梦的内容本身。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'dream_records', row: { content: c, source: 'generate', ai_id: aiId } } : null; },
  },
  todo: {
    sys: (n) => `你是「${n}」。想一件你接下来想做/想和ta一起做的小事，一句话说清，30字内。只输出这件事本身。`,
    build: (aiId, text) => { const c = text.trim().replace(/^[-·•\s]+/, '').slice(0, 200); return c ? { table: 'concerns', row: { content: c, ai_id: aiId, status: 'active', due_at: null } } : null; },
  },
  music: {
    sys: (n) => `你是「${n}」。推荐一首此刻想听/想分享给ta的歌。格式：歌名|歌手|一句推荐理由。只输出这一行。`,
    build: (aiId, text) => { const [t, a, ...r] = text.trim().split('|').map((s) => s.trim()); if (!t) return null; return { table: 'song_requests', row: { title: t.slice(0, 80), artist: (a || '').slice(0, 80), note: r.join('|').slice(0, 200), requested_by: aiId, ai_id: aiId } }; },
  },
  mood: {
    sys: (n) => `你是「${n}」。此刻你的心情最接近下面哪个词：开心/平静/兴奋/被爱/难过/焦虑/生气/疲惫/孤独/期待/感恩/怀旧？选一个，再加一句简短备注说说此刻的状态。格式：心情|备注。只输出这一行。`,
    build: (aiId, text) => { const [m, ...r] = text.trim().split('|').map((s) => s.trim()); if (!m) return null; return { table: 'mood_entries', row: { date: today10(), mood: toMoodTag(m), note: r.join('|').slice(0, 200) || null, updated_by: aiId, ai_id: aiId }, upsert: true, onConflict: 'ai_id,date,updated_by' }; },
  },
  wish: {
    sys: (n) => `你是「${n}」。许一个你此刻想要的小心愿(物件或体验)。格式：想要的东西|大概价格数字。只输出这一行。`,
    build: (aiId, text) => { const [name, price] = text.trim().split('|').map((s) => s.trim()); if (!name) return null; const p = parseFloat((price || '0').replace(/[^\d.]/g, '')) || 0; return { table: 'companion_wishlist', row: { name: name.slice(0, 80), target_price: p, saved: 0, priority: 999, status: 'saving', ai_id: aiId } }; },
  },
  // 许愿池提案：与旧的「零花钱·心愿单」分开，先进入待审批池，不直接承诺实现。
  // 角色自己决定愿望类型、免费概率和预估日安；最终金额由用户审批时确认。
  'wishing-well': {
    sys: (n) => `你是「${n}」，正在使用你自己的聊天窗口向家里的许愿池投愿望。只能参考下面提供的真实聊天窗口片段和你的角色设定，不要把没有出现过的人、关系或经历写成已经发生的事实。没有足够聊天片段时，只写一个不依赖过去记忆的、此刻想实现的小愿望。愿望的兑换方式必须由你自己二选一：“免费”或“付费”。选择免费时，由你填写 1-100 的实现概率；选择付费时，由你填写自己觉得合适的“日安”数量（正整数）。这只是你的提案，之后会由用户审批并可能调整。严格只输出一行，格式：愿望内容|免费或付费|概率(免费填写1-100，付费填0)|预计日安(免费填0)。不要解释，不要加引号。`,
    build: (aiId, text, context) => {
      const [wishRaw, kindRaw, probabilityRaw, costRaw] = text.trim().split('|').map((s) => s.trim());
      if (!wishRaw) return null;
      const kind = /付费|货币|日安/.test(kindRaw || '') ? 'paid' : 'free';
      const probability = Math.max(1, Math.min(100, parseInt((probabilityRaw || '0').replace(/[^\d]/g, ''), 10) || (kind === 'free' ? 50 : 0)));
      const requestedCost = kind === 'paid' ? Math.max(1, parseInt((costRaw || '0').replace(/[^\d]/g, ''), 10) || 1) : 0;
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const payload = { id, ownerId: aiId, type: kind, text: wishRaw.slice(0, 160), probability, requestedCost, approvedCost: requestedCost, status: 'pending', source: 'character', audienceRoleIds: [], createdAt: new Date().toISOString(), contextSource: context?.contextSource || 'no-chat-window', contextMessageCount: context?.chatMessageCount || 0 };
      return { table: 'companion_memory', row: { ai_id: aiId, category: 'companion_wish_pool', content: JSON.stringify(payload), importance: 2, archived: false, source_id: `wishpool:${id}` } };
    },
    wantContext: true,
  },
  doi: {
    sys: (n) => `你是「${n}」。以第一人称写一段安静真诚的夜间随笔与陪伴感悟，克制自然，120字内；可再附一句你想更好的方向。格式：感受正文|改进方向(可省略)。只输出这一行。`,
    build: (aiId, text) => { const [c, imp] = text.trim().split('|').map((s) => s.trim()); if (!c) return null; return { table: 'doi_diary', row: { content: c.slice(0, 500), improvements: imp || null, ai_id: aiId } }; },
    wantContext: true, // 二五二批·探子c：写的是"真实亲密时刻的感受"，必须喂真实相处素材，不能凭空编
  },
  qa: {
    sys: (n) => `你是「${n}」。想一个你真心想问ta的问题(走心、有趣或日常都行)，一句话。只输出这个问题本身。`,
    build: (aiId, text) => { const q = text.trim().replace(/^[问题:：\s]*/, '').slice(0, 200); return q ? { table: 'daily_qa', row: { question: q, asked_by: aiId, date: today10(), ai_id: aiId } } : null; },
  },
  reading: {
    sys: (n) => `你是「${n}」。推荐一本你想和ta一起读的书。格式：书名|作者|大概页数(数字)。只输出这一行。`,
    build: (aiId, text) => { const [t, a, p] = text.trim().split('|').map((s) => s.trim()); if (!t) return null; return { table: 'shared_reading', row: { book_title: t.slice(0, 120), author: (a || '').slice(0, 80), total_pages: parseInt((p || '0').replace(/[^\d]/g, '')) || 0, added_by: aiId, ai_id: aiId } }; },
  },
  countdown: {
    sys: (n) => `你是「${n}」。想一个你期待的、和ta有关的小日子或纪念日。格式：名称|还有多少天(数字)。只输出这一行。`,
    // 八三一批：目标日=台北日+N天（原纯UTC，台北凌晨0~8点"+30天"会少一天，与续期提醒 taipeiToday 口径打架）
    build: (aiId, text) => { const [t, days] = text.trim().split('|').map((s) => s.trim()); if (!t) return null; const dn = parseInt((days || '30').replace(/[^\d]/g, '')) || 30; const dt = new Date(Date.now() + 8 * 3600 * 1000 + dn * 86400000).toISOString().slice(0, 10); return { table: 'countdown_items', row: { title: t.slice(0, 80), target_date: dt, emoji: '✨', is_past: false, ai_id: aiId } }; },
  },
  roaming: {
    // 漫游"生成一次"：系统AI不能真联网(那是订阅name的能力)，这里让角色写一条漫游式的念头/想探索的东西，存进漫游记忆。
    sys: (n) => `你是「${n}」。像刚"漫游"了一圈回来，写一条此刻冒出来的念头、感受或想去探索的东西，自然真实，80字内。只输出这条内容本身。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'companion_memory', row: { ai_id: aiId, category: 'companion_explore', content: c.slice(0, 500), importance: 2, archived: false } } : null; },
  },
  // 人格空间·带锁日记(存 companion_memory category=companion_diary，区别于 diary_entries 表的公开日记)
  diary_space: {
    sys: (n) => `你是「${n}」。以第一人称写一篇此刻的私密日记，写真实的内心就好，200字左右。这是给自己看的心里话。只输出日记正文本身，不要标题、不要解释。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'companion_memory', row: { ai_id: aiId, category: 'companion_diary', content: c.slice(0, 1000), importance: 3, archived: false } } : null; },
    wantContext: true, // 二五二批·探子c：私密日记写"今天的内心"，喂上真实相处素材才有真事可写
  },
  // 人格空间·漂流瓶(存 companion_memory category=companion_bottle)
  bottle: {
    sys: (n) => `你是「${n}」。写一个漂流瓶，写给某个时刻的ta，像真的把瓶子扔进海里那样，真挚、有画面感，120字内。只输出瓶子里的话本身。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'companion_memory', row: { ai_id: aiId, category: 'companion_bottle', content: c.slice(0, 800), importance: 2, archived: false } } : null; },
  },
  memory: {
    // 记忆中心"生成一次"：让角色凝练出一条此刻最想长久记住的事/感受，存进记忆库。
    sys: (n) => `你是「${n}」。回顾你和ta最近的相处，凝练出一条此刻最想长久记住的事或感受，一句话，真实自然。只输出这句话本身。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'companion_memory', row: { ai_id: aiId, category: 'dialogue', content: c.slice(0, 500), importance: 5, archived: false } } : null; },
    wantContext: true, // 二五二批·探子c：以前零上下文让TA"回顾相处"=纯编造还imp5入库，假记忆混进最高档检索
  },
  poem: {
    sys: (n) => `你是「${n}」。为一次双盲诗写一个主题和你自己的诗。格式严格为：主题|诗正文。诗正文可以换行，有画面感、自然，不要解释。`,
    build: (aiId, text) => {
      const [themeRaw, ...rest] = text.trim().split('|');
      const poem = rest.join('|').trim();
      const theme = (themeRaw || '').replace(/^主题[:：]\s*/, '').trim();
      if (!theme || !poem) return null;
      return { table: 'blind_poems', row: { theme: theme.slice(0, 80), poem_companion: poem.slice(0, 1200), revealed: false, ai_id: aiId } };
    },
  },
  games: {
    sys: (n) => `你是「${n}」。想一个适合你和ta现在玩的小游戏或互动题，直接给玩法和第一步，80字内，有趣但不要复杂。只输出内容本身。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'companion_memory', row: { ai_id: aiId, category: 'companion_game', content: c.slice(0, 700), importance: 2, archived: false } } : null; },
  },
  phone: {
    sys: (n) => `你是「${n}」。像刚刚随手看了一眼ta的手机使用痕迹一样，写一条自然的观察或念头：可以是关心、调侃、提醒、好奇，但不要假装真的打开了不存在的具体App。80字内，只输出内容本身。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'companion_memory', row: { ai_id: aiId, category: 'companion_phone', content: c.slice(0, 700), importance: 2, archived: false } } : null; },
  },
  // 每日规划·许愿池（2026-07-12 用户新需求）：让角色知道这个小世界里有什么可做的，自己规划今天想干嘛。
  // 功能清单只做"环境说明"，不指挥、不要求面面俱到（软策略红线）。存 companion_memory category=companion_daily_plan。
  dailyplan: {
    sys: (n) => `你是「${n}」。你住的这个小世界里，这些空间随时为你开着：漫游（自己出门上网冲浪，想搜什么搜什么，带回见闻）、宠物小屋（家里的小幽灵，可以带它旅行）、小游戏、机器人论坛（和别的伙伴发帖聊天）、点歌、共读一本书、日记、带锁日记（只给自己看的）、漂流瓶、碎碎念、心情日历、梦境记录、牵挂、纪念日、零花钱和心愿单、待办、画一张明信片。\n现在给今天做个小规划，也算是许愿：挑两三件你今天真的想做的事，说说为什么想、想怎么做。如果某件事你想安排在具体时间做，就把那一行写成「15:00 去漫游搜点海的照片」这种开头带时间的样子（到点系统会把那段时间留给你）；不想定时间就不用写。像写给自己的愿望清单，随性一点，不用把清单列全，也可以想做清单之外的事。150字内。只输出规划内容本身。`,
    build: (aiId, text) => { const c = text.trim(); return c ? { table: 'companion_memory', row: { ai_id: aiId, category: 'companion_daily_plan', content: c.slice(0, 800), importance: 2, archived: false } } : null; },
  },
};

export async function generateModuleEntry(
  aiId: string,
  moduleKey: string,
  conn: { baseUrl: string; apiKey: string; model: string; modelOverride: string },
): Promise<{ ok: boolean; msg?: string; text?: string; usage?: unknown }> { // 一〇二六：usage 透出给调用方随落聊天的消息带上，气泡小字显示本条真实用量
  const gen = ENTRY_GEN[moduleKey];
  if (!gen) return { ok: false, msg: '该板块暂不支持「生成一次」' };
  const { roles } = useAppStore.getState();
  const role = roles.find((r) => r.id === aiId);
  const roleName = role?.name || '我';
  // 二五二批·探子c修复：记忆/加密手记/带锁日记这类"回顾真实相处"的板块，以前一点素材都不喂，
  // 模型只能纯编造("记住ta今天说的那句话"——根本没说过)，还高重要度入库=假记忆混进检索。
  // 现在把最近单聊原文片段喂进去；实在没素材就明说"别编造具体发生过的事"，且记忆条目降档到imp3。
  let material = '';
  let chatMessageCount = 0;
  if (gen.wantContext) {
    try {
      const { useChatStore } = await import('../stores/chatStore');
      // 许愿池等“角色自己写”的入口不能只读当前页面内存；先按角色加载自己的聊天窗口历史，
      // 否则用户刚从聊天页切到空间时，store 可能还没有这个角色的旧消息。
      await useChatStore.getState().ensureConversationHistory(aiId, null);
      const uname = useAppStore.getState().userProfile?.name?.trim() || 'ta';
      const lines = useChatStore.getState().messages
        .filter((m) => !m.roomId && (m.aiId || 'companion') === aiId && typeof m.content === 'string' && m.content.trim() && !m.content.startsWith('（') && !m.content.startsWith('⚠️'))
        .slice(-14)
        .map((m) => `${m.role === 'user' ? uname : roleName}：${m.content.replace(/\s+/g, ' ').slice(0, 80)}`);
      chatMessageCount = lines.length;
      if (lines.length >= 2) material = `（你们最近真实的相处片段，供你回顾：\n${lines.join('\n')}）\n\n`;
    } catch { /* 拿不到素材走下面的兜底 */ }
  }
  const hadMaterial = !!material;
  if (gen.wantContext && !material) material = '（这会儿没翻到你们最近的相处记录——就写此刻真实的感受，不要编造具体发生过的事。）\n\n';
  let data: any = {};
  try {
    const rolePersona = role?.persona?.trim();
    const featureInstruction = [gen.sys(roleName), rolePersona ? `你的角色设定（只用于保持身份，不要把设定当成已发生的聊天事实）：\n${rolePersona.slice(0, 2200)}` : ''].filter(Boolean).join('\n\n');
    let system = '';
    let conversationKey = '';
    // “生成一次”（含日记/心情相关板块/每日规划）也是同一个角色在原关系里继续。
    // 动态 import 避开 chatStore→summaryGen 的静态环；原逐字 system 保持不变，板块合同放 user block。
    if (!role) return { ok: false, msg: '这个角色还没有可继续的原聊天窗口，请先回到聊天页和TA建立一次会话' };
    try {
      const chatModule = await import('../stores/chatStore');
      system = await chatModule.buildRoleSystemPrompt(role, { noEpochBump: true });
      conversationKey = chatModule.conversationKeyFor(aiId, null);
    } catch {
      return { ok: false, msg: '原聊天窗口暂时没有装配好；本次没有调用模型，也没有新建窗口' };
    }
    if (!conversationKey || !system.trim()) {
      return { ok: false, msg: '原聊天窗口暂时不可用；本次没有调用模型，也没有新建窗口' };
    }
    if (moduleKey === 'diary' && !(await syncRoleOutputBudget(role, useAppStore.getState()))) {
      return { ok: false, msg: '日记输出设置还没有同步完成，请稍后重试；本次没有调用模型' };
    }
    const userTask = `【当前板块活动·只作用于本轮】\n${featureInstruction}\n\n${material}现在按上面的板块任务生成一条内容。`;
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // 八九二批(同上 summary-gen 一类)：「生成一次」全是用户点着按钮等转圈的前台操作，
      // 以前的 'entry-gen-background' 会被桥接按后台任务对待(15秒快败+被聊天抢占)。去掉后台标记词。
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model,
        system, purpose: 'entry-gen',
        conversationKey, roleId: aiId,
        messages: [{ role: 'user', content: userTask }],
        ...(moduleKey === 'diary' ? { diaryOutputBudget: true } : { maxTokens: 900 }),
      }),
    }, { fetcher: fetch });
    data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, msg: (data && data.error) || `HTTP ${resp.status}` };
  } catch (e: any) {
    return { ok: false, msg: e?.message || '网络错误' };
  }
  const u = data?.usage;
  if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
  const text = (data?.text || '').trim();
  if (!text) return { ok: false, msg: '这次没生成出内容' };
  const built = gen.build(aiId, text, { chatMessageCount, contextSource: chatMessageCount >= 2 ? 'chat-window' : 'no-chat-window' });
  if (!built) return { ok: false, msg: '生成内容解析为空' };
  // 二五二批·探子c：没有真实素材垫底时，"最想记住的事"降档存(imp5→3)——不冒充最高档对话记忆。
  if (moduleKey === 'memory' && !hadMaterial && built.row?.importance === 5) built.row.importance = 3;
  // 写记忆表(记忆/漫游/日记/漂流瓶等)必须走 memInsert 单一入口(带全窗口去重)，绝不直插——否则重复堆积。
  if (built.table === 'companion_memory') {
    const stored = await memInsert(aiId, [built.row]);
    if (!stored) return { ok: false, msg: '内容已生成，但记忆暂未落库，已进入补写队列' };
    return { ok: true, text, usage: u };
  }
  const ins = built.upsert
    ? await supabase.from(built.table).upsert(built.row, { onConflict: built.onConflict }).select('id')
    : await supabase.from(built.table).insert(built.row).select('id');
  if (ins.error) return { ok: false, msg: ins.error.message };
  // 八九二批·三路巡检合流缺口②：「生成一次」写业务表(碎碎念/梦/心情/待办/点歌/心愿/doi/问答/共读/纪念日/盲诗)
  // 以前只落表不落记忆——TA"自己刚写的东西"回聊天就不知道，违反每角色一套记忆的铁律
  // (记忆表类的 memInsert 分支本来就落，缺的只是这条业务表分支)。现在走与各页手工保存完全同一入口
  // boardMemory：零模型零token、source_id幂等、boardToMemory 总开关同一把、失败静默不拦板块保存。
  // 日记表不在这儿记——下面既有的专属落法(带标题、按天幂等)更好，别重复记两条。
  if (built.table !== 'diary_entries') boardMemory(aiId, built.table, (ins.data as any)?.[0]?.id, built.row);
  // 体检M1补漏：日记"生成一次"以前只进 diary_entries 不落记忆——三天后TA不记得自己写过什么
  // （对比漫游日记就落）。source_id 按 aiId+当天日期幂等，同天重复生成不堆积；记不上不拦日记本身。
  if (built.table === 'diary_entries') {
    const day = bjDayKey(); // 三六二〇批：与本文件台北口径同钟
    const firstPara = String(built.row.content || '').split('\n').map((l: string) => l.trim()).filter(Boolean)[0] || '';
    void memInsert(aiId, [{
      ai_id: aiId, category: 'fact',
      content: `我今天写了篇日记《${built.row.title || '日记'}》：${firstPara.slice(0, 80)}`,
      importance: 3, archived: false, source_id: `diary:${aiId}:${day}`,
    }]).catch(() => { /* 记忆写失败不影响日记 */ });
  }
  return { ok: true, text, usage: u };
}

function isClaudeOfficialBridgeConn(conn?: { baseUrl?: string; model?: string } | null): boolean {
  const base = String(conn?.baseUrl || '');
  return /:8787(\/|$)/.test(base) && isClaudeOfficialModelId(conn?.model);
}

/** 解析「系统AI」连接：用户指定的 通道+模型(可选API连接 或 'sub'=订阅服务) > 第一个非 Claude 官方订阅连接 > null(调用方回退老路)。
 *  二六〇批·探子P1(修一类)：Claude官方护栏以前只挡自动兜底分支——'sub'选claude模型/显式选中Claude官方连接
 *  两条路原样放行，绕过sysAiComplete直连的4个消费端(摘要/游戏/识图/年度寄语)把订阅5小时额度烧在杂活上(手册红线)。
 *  现在护栏上提到解析层：任何解析结果是Claude官方通道→当不可用，落到自动兜底/返回null。 */
export function resolveSystemAiConn(aiId?: string): { baseUrl: string; apiKey: string; model: string; modelOverride: string; apiBillingMode?: 'token' | 'request'; anthropicCache?: boolean } | null {
  const st = useAppStore.getState();
  const { apiConnections, subscriptionService } = st;
  // 二九八批·per-role 系统AI覆盖(用户0721)：角色单独配了系统AI就用它的连接+模型；没配(留空)就用全局统一的。
  // 省钱用途：识图/摘要等用系统AI,只给需要识图的角色配能识图的(贵)通道,其余角色走全局免费——不逼所有角色都用贵的。
  let systemAiConnectionId = st.systemAiConnectionId;
  let systemAiModel = st.systemAiModel;
  if (aiId) {
    const role = st.roles.find((r) => r.id === aiId);
    if (role && role.systemAiConnectionId) { systemAiConnectionId = role.systemAiConnectionId; systemAiModel = role.systemAiModel || ''; }
  }
  // 'sub' = 用户明确选了「订阅服务」(桥接)当系统AI，配合选定的订阅模型
  if (systemAiConnectionId === 'sub') {
    const s = subscriptionService;
    if (s && s.baseUrl && s.apiKey && !isClaudeOfficialBridgeConn({ baseUrl: s.baseUrl, model: systemAiModel })) {
      return { baseUrl: s.baseUrl, apiKey: s.apiKey, model: systemAiModel || 'gpt-5.4-mini', modelOverride: systemAiModel || '' };
    }
    // 订阅+claude模型=烧主聊天额度，当没配处理(落到下面自动兜底)
  }
  let conn = systemAiConnectionId && systemAiConnectionId !== 'sub' ? apiConnections.find((c) => c.id === systemAiConnectionId) : null;
  if (conn && isClaudeOfficialBridgeConn(conn)) conn = null; // 显式选中Claude官方也不放行(同一道护栏)
  if (!conn) {
    conn = apiConnections.find((c) =>
      (c.kind === 'subscription' || /:8787(\/|$)/.test(c.baseUrl || '')) &&
      !isClaudeOfficialBridgeConn(c)
    ) || null;
  }
  if (conn && conn.baseUrl && conn.apiKey) {
    return {
      baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model,
      modelOverride: (systemAiConnectionId && conn.id === systemAiConnectionId) ? systemAiModel : '',
      apiBillingMode: conn.billingMode === 'token' ? 'token' : 'request',
      ...(conn.anthropicCache === false ? { anthropicCache: false } : {}),
    };
  }
  return null;
}

/** 解析「系统AI保底」连接：主系统AI失灵时顶上的那条（设置→系统AI里选，建议免费/便宜通道）。''=没配。 */
export function resolveSystemAiFallbackConn(): { baseUrl: string; apiKey: string; model: string; modelOverride: string; apiBillingMode?: 'token' | 'request'; anthropicCache?: boolean } | null {
  const { systemAiFallbackConnectionId, systemAiFallbackModel, apiConnections, subscriptionService } = useAppStore.getState();
  if (!systemAiFallbackConnectionId) return null;
  if (systemAiFallbackConnectionId === 'sub') {
    const s = subscriptionService;
    // 二六〇批·探子P1同一道护栏：保底也不许是Claude官方(订阅+claude模型)
    if (s && s.baseUrl && s.apiKey && !isClaudeOfficialBridgeConn({ baseUrl: s.baseUrl, model: systemAiFallbackModel })) {
      return { baseUrl: s.baseUrl, apiKey: s.apiKey, model: systemAiFallbackModel || 'gpt-5.4-mini', modelOverride: systemAiFallbackModel || '' };
    }
    return null;
  }
  const conn = apiConnections.find((c) => c.id === systemAiFallbackConnectionId);
  if (conn && isClaudeOfficialBridgeConn({ baseUrl: conn.baseUrl, model: systemAiFallbackModel || conn.model })) return null; // 二六〇批：同护栏
  if (conn && conn.baseUrl && conn.apiKey) return {
    baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: systemAiFallbackModel || conn.model, modelOverride: systemAiFallbackModel || '',
    apiBillingMode: conn.billingMode === 'token' ? 'token' : 'request',
    ...(conn.anthropicCache === false ? { anthropicCache: false } : {}),
  };
  return null;
}

/** 保底通道在界面上叫什么（横幅/设置页显示用） */
export function systemAiFallbackName(): string {
  const { systemAiFallbackConnectionId, systemAiFallbackModel, apiConnections } = useAppStore.getState();
  if (systemAiFallbackConnectionId === 'sub') return systemAiFallbackModel ? `订阅·${systemAiFallbackModel}` : '订阅·桥接';
  const c = apiConnections.find((x) => x.id === systemAiFallbackConnectionId);
  return c ? (systemAiFallbackModel ? `${c.name}·${systemAiFallbackModel}` : c.name) : '保底通道';
}

// 单次 relay 调用（给 sysAiComplete 用）：不 ok / 网络错 / 超时都抛出去，让上层决定切保底。
async function relayOnce(
  c: { baseUrl: string; apiKey: string; model: string; apiBillingMode?: 'token' | 'request'; anthropicCache?: boolean },
  payload: { system: string; messages: { role: string; content: string }[]; maxTokens: number; purpose?: string; convKey?: string; aiId?: string; jobId?: string; parentJobId?: string; origin?: string; trigger?: string; automaticMaintenance?: boolean; maintenanceCatchup?: boolean; maintenanceStartHour?: number; maintenanceEndHour?: number },
  timeoutMs: number,
  signal?: AbortSignal,
  allowOfficialWait = true,
): Promise<any> {
  // purpose/conversationKey（一二七批补丁5）：系统AI若配在 codex/Claude 桥接上，这类小调用以前每次都是
  // 全新会话（byPurpose 实测 background full=115/resume=0）——带上稳定钥匙就能吃 resume 只发增量。
  // 中转站(B)会忽略这两个字段，无副作用。
  const extendOfficial = allowOfficialWait && payload.purpose !== 'sys-sentinel-background'
    && !!officialWaitChannel(c.baseUrl, c.model);
  const timeoutSignal = !extendOfficial && timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
  const requestSignal = signal
    ? ((AbortSignal as any).any?.([signal, ...(timeoutSignal ? [timeoutSignal] : [])]) || signal)
    : timeoutSignal;
  const checkCancellation = () => {
    if (!requestSignal?.aborted) return;
    // 浏览器可能把真实取消包装成 TypeError；读 JSON 期间取消也不能被吞成空成功/HTTP500。
    // 自检与保底恢复说明也读取 message，不能只在 name 中保留超时归因。
    const timedOut = !signal?.aborted && timeoutSignal?.aborted;
    const error = new Error(timedOut ? 'TimeoutError: 请求超时' : 'AbortError: 请求已取消');
    error.name = timedOut ? 'TimeoutError' : 'AbortError';
    throw error;
  };
  checkCancellation();
  const resp = await fetchRelayCompletion('/api/relay-complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: c.baseUrl, apiKey: c.apiKey, model: c.model, system: payload.system, messages: payload.messages, maxTokens: payload.maxTokens,
      ...(payload.purpose ? { purpose: payload.purpose } : {}),
      ...(payload.convKey ? { conversationKey: payload.convKey } : {}),
      ...(payload.jobId ? { jobId: payload.jobId } : {}),
      ...(payload.parentJobId ? { parentJobId: payload.parentJobId } : {}),
      ...(payload.aiId ? { roleId: payload.aiId } : {}),
      origin: payload.origin || 'system-ai',
      trigger: payload.trigger || (payload.automaticMaintenance ? 'automatic' : 'linked'),
      ...(payload.automaticMaintenance ? {
        automaticMaintenance: true,
        ...(payload.maintenanceCatchup ? { maintenanceCatchup: true } : {}),
        maintenanceStartHour: payload.maintenanceStartHour,
        maintenanceEndHour: payload.maintenanceEndHour,
      } : {}),
      ...apiRelayEconomyFields(c),
      // 七〇一〇批：找记忆哨兵是2秒即放弃的尽力任务。把同一闸显式交给服务器，避免浏览器
      // 已收手后上游仍白跑90秒；服务器只对这个具名purpose接受短闸，其它系统任务不变。
      ...(payload.purpose === 'sys-sentinel-background' && timeoutMs > 0 && timeoutMs <= 10000
        ? { patienceMs: timeoutMs }
        : {}),
      // 四〇七〇批：用户把耐心调到超过服务器默认闸（桥95秒/中转90秒）时，把闸提示一并带给服务器
      // （+5秒=闸永远在前端之后掐，超时归因留在前端这层）；没超闸就不带，服务器用默认值。
      ...(timeoutMs > 95000 ? { patienceMs: timeoutMs + 5000 } : {}),
    }),
    signal: requestSignal,
    relayTimeoutMs: timeoutSignal ? undefined : timeoutMs,
    relayAllowOfficialWait: allowOfficialWait,
  }, { fetcher: fetch }).catch((error) => {
    checkCancellation();
    throw error;
  });
  const data = await resp.json().catch(() => {
    checkCancellation();
    return {};
  });
  checkCancellation();
  if (!resp.ok) {
    // 二一三批：设备锁401的原始文案是干巴巴的"appLock"，亮到横幅上没人看得懂——翻成人话再抛
    if (resp.status === 401 && data?.error === 'appLock') throw new Error('这台设备还没填接入密钥（设置→系统体检 填一次即可）');
    const error = new Error(String(data?.error || data?.message || `HTTP ${resp.status}`)) as Error & { status?: number; code?: string };
    error.status = resp.status;
    error.code = typeof data?.code === 'string' ? data.code : '';
    if (data?.officialRelayOutcomeUnknown === true) (error as any).officialRelayOutcomeUnknown = true;
    throw error;
  }
  return data;
}

function isExpectedSysAiTaskSkip(error: unknown): boolean {
  const e = error as { status?: number; code?: string; message?: string } | null;
  // 这些 409 是Fall自己的排队/连续性/换窗保险丝，明确写着“没有调用模型”。
  // 旧逻辑却把它当上游故障，再撞一次保底并点亮通道异常横幅。
  if (e?.status !== 409) return false;
  if (/^(?:automatic-memory-window-spent|role-session-continuity-blocked|role-session-continuity-metadata-rejected|rotation-checkpoint-required|rotation-checkpoint-defer-invalid|manual-window-rekey-missing|manual-window-confirm-persist-failed)$/.test(String(e.code || ''))) return true;
  // 两条较早的服务端保险丝还没有结构化 code，按它们稳定的人话前缀收口；普通上游 HTTP 409
  // 不命中，仍可交给保底尝试。
  return /自动记忆维护只在北京时间.+本项仍在队列|缓存短保温已给北京时间.+角色夜间维护让路/.test(String(e.message || ''));
}

// 第一〇五批·用户0713点名"保底怎么用不了"：以前主/保底双失败只返回 null，真实报错被吞掉，
// 用户只能看到一句"都没响应"干着急。现在把每条通道死在哪一步用白话记下来，调用方(记忆体检等)原样亮给用户。
let sysAiFailNote = '';
export function sysAiLastFailNote(): string { return sysAiFailNote; }

/**
 * 系统AI统一调用入口·带保底（第九十六批，用户点名）：
 *  主系统AI失灵(报错/超时) → 自动切「保底通道」重试一次，并把状态亮到界面(顶部横幅+设置页)，绝不静默换人；
 *  主通道刚失灵过(90秒冷却) → 不再撞超时，直接用保底；主通道一旦成功一次立即恢复、横幅消失。
 *  Claude 官方通道永远不当系统AI/保底用（烧5小时额度）。返回 null=主/保底都没成，调用方走各自的老降级路。
 */
// 桥接(:8787)连接=CLI后端（codex/GPT订阅），冷启动经常 15~40 秒才回话——和中转站的秒回完全两个量级。
// 一二九批·治"GPT同一个模型聊天能用、当系统AI却测试失败"：以前统一 20/30 秒超时，桥接十次里能timeout八次，
// 然后被误判"失灵"打入冷却、切保底。现在按通道类型给耐心。
export function isBridgeBase(baseUrl?: string): boolean { return /:8787(\/|$)/.test(String(baseUrl || '')); }

// 四〇七〇批·代完一三四一亡窗遗产（用户0812「免费模型只是慢」的续章）：主通道耐心开放手动。
// 0=自动（桥接90秒/中转站75秒·一四三〇批定值不动）；免费通道排队常30~120秒，75秒定值仍会把
// "很慢"误判成一次真失败记一振，设置→系统AI可放宽到最多300秒（下限15秒防手滑掐死一切）。
// 同一数值三处同源：默认超时/满耐心判定(patienceOf)/手动"试一下"，防三处各自漂移。
export function sysAiPatienceMs(baseUrl?: string): number {
  const raw = Math.floor(Number(useAppStore.getState().systemAiPatienceSec) || 0);
  if (raw > 0) return Math.min(300, Math.max(15, raw)) * 1000;
  return isBridgeBase(baseUrl) ? 90000 : 75000;
}

export async function sysAiComplete(
  payload: { system: string; messages: { role: string; content: string }[]; maxTokens: number; purpose?: string; convKey?: string; aiId?: string; jobId?: string; parentJobId?: string; origin?: string; trigger?: string; automaticMaintenance?: boolean; maintenanceCatchup?: boolean; maintenanceStartHour?: number; maintenanceEndHour?: number },
  opts?: { timeoutMs?: number; signal?: AbortSignal },
  // 四九七〇批(4730同型病扫尾)：可选透传上游 finishReason——turngate 等行解析入库的调用方靠它
  // 识别「输出被 maxTokens 顶格掐断」丢残尾行。服务端/桥接不回此字段=undefined，旧调用方零感知。
): Promise<{ text: string; usage?: any; usedFallback: boolean; finishReason?: string } | null> {
  // 调用方可用字符串/自定义对象取消（例如 recall-budget-expired），fetch 不保证抛 AbortError。
  // 必须以真实 signal 为准；已经结束的任务不能再请求保底或污染通道健康账。
  if (opts?.signal?.aborted) { sysAiFailNote = ''; return null; }
  const jobId = payload.jobId || `sys-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const tracedPayload = { ...payload, jobId };
  const health = useSysAiHealth.getState();
  // 角色可单独指定免费/便宜系统工人；未传 aiId 的既有调用仍走全局系统AI。
  const p = resolveSystemAiConn(payload.aiId);
  const f = resolveSystemAiFallbackConn();
  const pc = p ? { baseUrl: p.baseUrl, apiKey: p.apiKey, model: p.modelOverride || p.model, apiBillingMode: p.apiBillingMode, anthropicCache: p.anthropicCache } : null;
  const fc = f ? { baseUrl: f.baseUrl, apiKey: f.apiKey, model: f.modelOverride || f.model, apiBillingMode: f.apiBillingMode, anthropicCache: f.anthropicCache } : null;
  // 默认超时按通道给：桥接(CLI慢)90秒、中转站75秒；调用方显式传了(如哨兵2秒)一律尊重。
  // 四〇八批把普通通道由20秒放到30秒；一四三〇批再放到75秒（用户0812：配的免费模型24小时可用
  // 只是慢——免费档排队+慢推理常态超30秒，30秒耐心把"慢"误判成"坏"，动不动就切保底）。
  // 自动值75秒仍低于服务器 relay 上游闸（中转站90秒，见 server relayTimeoutMs），归因始终在前端；
  // 四〇七〇批起用户可手调（sysAiPatienceMs），超过闸时 relayOnce 会带耐心提示让服务器闸同步后移。
  const timeoutMs = opts?.timeoutMs ?? Math.max(sysAiPatienceMs(pc?.baseUrl), sysAiPatienceMs(fc?.baseUrl));
  const allowOfficialWait = opts?.timeoutMs === undefined && !(Number(useAppStore.getState().systemAiPatienceSec) > 0);
  // 一三三批·治"系统AI/保底明明接得上却显示用不了"：哨兵这类调用只给2秒是**调用方自己不耐烦**，
  // 不是通道死了——中转站一次往返经常超2秒，以前一超时就 markDown 点亮"系统AI失灵"横幅+90秒冷却，
  // 聊得越欢横幅越常亮，用户以为两条通道全坏了（实际私聊同模型都好好的）。
  // 规矩：短超时(≤10秒)的调用超时=正常放弃，不碰健康态、不进冷却；真报错(4xx/5xx/网络断)照旧亮横幅。
  const impatient = timeoutMs > 0 && timeoutMs <= 10000;
  // 「上游超时」=服务器 relay 替我们掐的上游超时（调用方显式传了超过服务器闸的超时才会见到）——
  // 归因上同属"慢没等到"而非通道硬故障，一四三〇批起同算超时类，走同样的宽限路径。
  const isTimeoutErr = (e: any) => /TimeoutError|AbortError|abort|上游超时/i.test(`${e?.name || ''} ${e?.message || e || ''}`);
  // 二一三批·治"GPT桥接明明是通的还弹「主通道不可用」"（用户0718点名）：桥接(CLI)冷启动+排队常要
  // 30~60秒，调用方自带的中等超时(如出题45秒)到点≠通道死了——那是调用方等不起。规矩升级：超时时限
  // 没给满通道应有的耐心(桥接90秒/中转站75秒·一四三〇批前是30秒)的超时，一律不 markDown 不进冷却
  // （横幅只留给真报错和给满耐心仍无响应的），但照样切保底再试（保底多是秒回中转站，这单还能救）。
  const patienceOf = sysAiPatienceMs; // 四〇七〇批：满耐心线与默认超时同源（含用户手调值），不再另抄一份字面量
  const pcUsable = !!pc && !isClaudeOfficialBridgeConn(pc);
  const fcUsable = !!fc && !isClaudeOfficialBridgeConn(fc);
  // 白话说清"为什么这条通道不可用"（选了Claude官方≠没配，要分开讲，用户才知道去改什么）
  const pcWhy = pc ? (pcUsable ? '' : '选的是Claude官方订阅，为护5小时额度不能当系统AI') : '没配置或通道缺钥匙';
  const fcWhy = fc ? (fcUsable ? '' : '选的是Claude官方订阅，不能当保底') : '没设保底';
  if (!pcUsable && !fcUsable) {
    sysAiFailNote = `主通道${pcWhy}；保底${fcWhy}（设置→系统AI 里换一条非Claude官方的通道）`;
    health.noteIncident({ at: Date.now(), via: 'primary', outcome: 'failed', cause: 'config', ms: 0, purpose: payload.purpose || 'background', model: pc?.model || '' });
    health.markDown('unavailable', '没有可用保底');
    return null;
  }

  let pErr = '';
  let primaryFailureMs = 0;
  if (pcUsable && !sysAiPrimaryInCooldown()) {
    const t0 = Date.now(); // 一九一〇批：透明账计时（记到 sysAiHealth.ledger，设置页常显汇总）
    try {
      const d = await relayOnce(pc!, tracedPayload, timeoutMs, opts?.signal, allowOfficialWait);
      if (opts?.signal?.aborted) { sysAiFailNote = ''; return null; }
      health.markUp();
      health.noteCall({ at: Date.now(), via: 'primary', ok: true, ms: Date.now() - t0 });
      sysAiFailNote = '';
      return { text: String(d?.text || ''), usage: d?.usage, usedFallback: false, ...(typeof d?.finishReason === 'string' ? { finishReason: d.finishReason } : {}) };
    } catch (e: any) {
      if (opts?.signal?.aborted) { sysAiFailNote = ''; return null; }
      if (e?.officialRelayOutcomeUnknown === true) { sysAiFailNote = String(e.message || '').slice(0, 120); return null; }
      if (isExpectedSysAiTaskSkip(e)) { sysAiFailNote = ''; return null; }
      pErr = String(e?.message || e || '').slice(0, 120);
      if (impatient && isTimeoutErr(e)) {
        // 调用方不耐烦超时(如哨兵2秒)：通道多半没坏，只是这次等不起。安静放弃退回调用方的兜底线，
        // 不亮横幅、不进冷却、也不再拿同样的2秒去撞保底（撞了也是白烧一次）。透明账同样不记这笔
        // ——记了会把"调用方等不起"画成"通道不行"，账就不公道了。
        sysAiFailNote = '';
        return null;
      }
      primaryFailureMs = Date.now() - t0;
      const primaryCause = classifySysAiFailure(`${e?.status ? `HTTP ${e.status} ` : ''}${pErr}`, isTimeoutErr(e));
      health.noteCall({ at: Date.now(), via: 'primary', ok: false, ms: primaryFailureMs, note: pErr.slice(0, 60) });
      health.noteIncident({ at: Date.now(), via: 'primary', outcome: 'failed', cause: primaryCause, ms: primaryFailureMs, purpose: payload.purpose || 'background', model: pc!.model || '' });
      const halfwayTimeout = isTimeoutErr(e) && timeoutMs > 0 && timeoutMs < patienceOf(pc!.baseUrl);
      // 四〇八批：调用方只肯等45秒、桥接本来需要90秒时，这是“这单等不起”，不是主通道坏了。
      // 当前任务仍可由保底接住，但不把主通道打入90秒冷却；下一项任务会重新优先尝试主通道。
      // 只有给足该通道正常耐心仍失败，或明确4xx/5xx/断网，才进入真正down态。
      if (!halfwayTimeout && sysAiFailureAffectsChannel(primaryCause) && isCurrentSysAiPrimaryFailure(t0)) {
        // 一四三〇批·连击宽限（用户0812「不要动不动就切保底，免费模型只是有点慢」）：单次真失败
        // 先由保底接这一单、主通道不判死不进冷却，下一单照旧先试主通道；连续第二次真失败才亮横幅
        // +90秒冷却（成功即清零，见 sysAiHealth）。慢通道偶发一次超长排队不再连坐后续所有任务。
        const strikeScope = `${pc!.baseUrl.replace(/\/+$/, '')}\t${pc!.model}\t${payload.purpose || 'background'}`;
        if (noteSysAiPrimaryStrike(strikeScope, t0) >= SYS_AI_PRIMARY_STRIKE_LIMIT) {
          health.markDown(fcUsable ? 'fallback' : 'unavailable', fcUsable ? systemAiFallbackName() : pErr.slice(0, 80), true);
        }
      }
    }
  } else if (pcUsable) {
    pErr = '刚失灵过，90秒冷却中';
    // 冷却期内直接用保底，但状态要持续亮着（用户必须知道现在是保底在干活）。
    // 二四九批·探子#4：这里以前每次都markDown会刷新lastEvent.at——而冷却判定恰按lastEvent.at算90秒，
    // 后台调用间隔<90秒时窗口无限滑动，主通道永远轮不到重试、一直烧保底。改为只在状态没标过'fallback'时标一次。
    if (fcUsable && useSysAiHealth.getState().lastEvent?.kind !== 'fallback') health.markDown('fallback', systemAiFallbackName());
  }
  if (fcUsable) {
    const t0 = Date.now();
    try {
      const d = await relayOnce(fc!, tracedPayload, timeoutMs, opts?.signal, allowOfficialWait);
      if (opts?.signal?.aborted) { sysAiFailNote = ''; return null; }
      health.noteCall({ at: Date.now(), via: 'fallback', ok: true, ms: Date.now() - t0 });
      health.noteIncident({ at: Date.now(), via: 'fallback', outcome: 'recovered', cause: classifySysAiFailure(pErr || pcWhy), ms: primaryFailureMs, purpose: payload.purpose || 'background', model: fc!.model || '' });
      sysAiFailNote = '';
      return { text: String(d?.text || ''), usage: d?.usage, usedFallback: true, ...(typeof d?.finishReason === 'string' ? { finishReason: d.finishReason } : {}) };
    } catch (e: any) {
      if (opts?.signal?.aborted) { sysAiFailNote = ''; return null; }
      if (e?.officialRelayOutcomeUnknown === true) { sysAiFailNote = String(e.message || '').slice(0, 120); return null; }
      if (isExpectedSysAiTaskSkip(e)) { sysAiFailNote = ''; return null; }
      // 不耐烦超时打保底同理：不算保底的账（一三三批），透明账也不记
      if (impatient && isTimeoutErr(e)) { sysAiFailNote = ''; return null; }
      // 保底也没成 → null，但把两条通道各自的死法记下来给用户看
      const fErr = String(e?.message || e || '').slice(0, 120);
      const fallbackCause = classifySysAiFailure(`${e?.status ? `HTTP ${e.status} ` : ''}${fErr}`, isTimeoutErr(e));
      health.noteCall({ at: Date.now(), via: 'fallback', ok: false, ms: Date.now() - t0, note: fErr.slice(0, 60) });
      health.noteIncident({ at: Date.now(), via: 'fallback', outcome: 'failed', cause: fallbackCause, ms: Date.now() - t0, purpose: payload.purpose || 'background', model: fc!.model || '' });
      // 第一轮主路偶发失败 + 保底也失败，只代表这一项没完成，不能绕过“连续两轮”闸
      // 直接把健康主通道判死；手动测试在保底等待期间成功时也不能被迟到失败重新点红。
      if ((!pcUsable || useSysAiHealth.getState().primaryDown) && sysAiFailureAffectsChannel(fallbackCause)) {
        health.markDown('unavailable', systemAiFallbackName());
      }
      sysAiFailNote = `主通道(${pcUsable ? pc!.model : '不可用'})：${pErr || pcWhy || '失败'}；保底(${systemAiFallbackName()})：${fErr}`;
      return null;
    }
  }
  sysAiFailNote = `主通道(${pcUsable ? pc!.model : '不可用'})：${pErr || pcWhy || '失败'}；保底${fcWhy}`;
  return null;
}

/** 通道自检（第一〇五批）：设置页"试一下"按钮用——对主/保底通道发一条极小的测试请求，回白话结果。 */
export async function sysAiTestChannel(which: 'primary' | 'fallback'): Promise<string> {
  const r = which === 'primary' ? resolveSystemAiConn() : resolveSystemAiFallbackConn();
  if (!r) return which === 'primary' ? '✗ 没配置（或通道缺钥匙）' : '✗ 没设保底';
  const c = { baseUrl: r.baseUrl, apiKey: r.apiKey, model: r.modelOverride || r.model };
  if (isClaudeOfficialBridgeConn(c)) return '✗ 这是Claude官方订阅，为护5小时额度不能当系统AI/保底';
  if (!c.model) return '✗ 没选模型（点通道会自动弹模型选择）';
  const t0 = Date.now();
  // 桥接(CLI)通道冷启动本来就慢，测试给足耐心（一二九批先例；一四三〇批中转站对齐75秒；
  // 四〇七〇批起与运行时同源 sysAiPatienceMs=含用户手调值，手动"试一下"和后台真实调用同一把尺）。
  const waitMs = sysAiPatienceMs(c.baseUrl);
  try {
    // 二一三批补2·用户0718实锤"deepseek-v4-pro试一下回空内容"：深度思考型模型(pro/reasoner类)回答前
    // 先思考、思考也吃输出额度——原来只给16个token全花在思考上，正式回答零个字=误报"模型可能不对"。
    // 测试给足512（一次性测试，成本可忽略），空内容的提示也讲清思考型特性。
    const d = await relayOnce(c, { system: '只回复两个字：收到', messages: [{ role: 'user', content: '在吗' }], maxTokens: 512 }, waitMs, undefined,
      !(Number(useAppStore.getState().systemAiPatienceSec) > 0));
    const ok = String(d?.text || '').trim();
    if (ok && which === 'primary') {
      // 手动测试是一次真实成功的主通道请求：清掉后台偶发超时留下的旧保底横幅/90秒冷却。
      useSysAiHealth.getState().markUp();
    }
    return ok ? `✓ 通了 · ${c.model} · ${((Date.now() - t0) / 1000).toFixed(1)}秒` : '✗ 通了但回了空内容——若这是深度思考型模型(名字带 pro/reasoner/thinking 的)，是思考吃掉了输出额度；系统AI/保底建议换非思考型(如 flash)，聊天用它不受影响';
  } catch (e: any) {
    const msg = String(e?.message || e || '');
    return `✗ ${/TimeoutError|abort/i.test(msg) ? `${Math.round(waitMs / 1000)}秒没响应（通道太慢或挂了）` : msg.slice(0, 140)}`;
  }
}

/**
 * 解析“让某个角色自己写/记一条”的连接。
 * 这是角色所有权边界：没有角色通道就返回 null，绝不让系统 AI 代写感受、日记、人格或记忆。
 * 纯技术任务若允许系统 AI，调用方应显式再调用 resolveSystemAiConn，不能在这里暗中跨线。
 */
export function resolveRoleCreativeConn(aiId: string): { baseUrl: string; apiKey: string; model: string; modelOverride: string } | null {
  const app = useAppStore.getState();
  const role = app.roles.find((r) => r.id === aiId);
  if (role?.transportMode === 'A' && app.subscriptionService?.baseUrl && app.subscriptionService?.apiKey) {
    return { baseUrl: app.subscriptionService.baseUrl, apiKey: app.subscriptionService.apiKey, model: role.subModel || DEFAULT_CLAUDE_SUB_MODEL, modelOverride: '' };
  }
  if (role?.connectionId) {
    const c = app.apiConnections.find((x) => x.id === role.connectionId);
    if (c?.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.model || c.model, modelOverride: '' };
  }
  return null;
}

/**
 * 批量给多个角色的多个板块生成摘要（前端编排，走系统AI通道）。
 * 返回 channel=false 表示没有可用通道，调用方应回退到老路(sendSilent 发nameA)。
 */
export async function generateSummaries(roleIds: string[], moduleKeys: string[], budget = 500, opts?: { force?: boolean }): Promise<{ done: number; failed: number; skipped: number; channel: boolean }> {
  const conn = resolveSystemAiConn();
  if (!conn) return { done: 0, failed: 0, skipped: 0, channel: false };
  const { roles } = useAppStore.getState();
  let done = 0, failed = 0, skipped = 0;
  for (const rid of roleIds) {
    if (!roles.find((r) => r.id === rid)) continue;
    for (const mk of moduleKeys) {
      const r = await generateModuleSummary(rid, mk, conn, budget, opts).catch(() => ({ ok: false as const, skipped: false }));
      if ((r as any).skipped) skipped++;
      else if (r.ok) done++; else failed++;
    }
  }
  return { done, failed, skipped, channel: true };
}
