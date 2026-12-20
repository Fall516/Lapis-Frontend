import { fetchRelayCompletion } from './relayCompletionTransport';
// 年度报告·数据聚合层（类似网易云/QQ音乐年度总结的"这个角色和你在一起这段时间"回顾）。
// 全部走 count/轻查询、带 limit、零 LLM——只在页面里点「让 TA 写一段寄语」时才可选调一次系统AI(gate + 兜底)。
// 所有表都按 ai_id 隔离；表名/字段全部来自现有各板块页与 summaryGen.MODULE_TABLE，未猜测。
import { supabase } from './supabase';
import { bjDayKey } from './bjTime.ts';
import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { resolveSystemAiConn } from './summaryGen';

export interface AnnualData {
  aiId: string;
  roleName: string;
  sinceDate: string | null;   // 最早一条记录的日期(ISO)，算相伴天数用
  daysTogether: number;       // 相伴天数
  memories: number;           // 记忆总数(companion_memory, archived=false)
  chatCount: number;          // 单聊消息条数(本地 chatStore，零请求)
  activeDays: number;         // 有聊天的天数
  songs: number;              // 点歌数(song_requests)
  topSong: { title: string; count: number } | null; // 最常点的歌
  qa: number;                 // 问答数(daily_qa)
  diaries: number;            // 日记数(diary_entries)
  dreams: number;             // 梦境数(dream_records)
  moods: number;              // 心情记录数(mood_entries)
  topMood: { mood: string; count: number } | null;  // 最多的心情
  concerns: number;           // 牵挂数(concerns)
  mumbles: number;            // 碎碎念数(mumble_entries)
  readings: number;           // 共读书目数(shared_reading)
  mostMemorable: { content: string; created_at: string; importance: number } | null; // 最难忘(importance 最高)
  firstMemory: { content: string; created_at: string } | null;                        // 最早一条记忆
  blessing?: string;          // TA 的年度寄语(可选，生成后由页面写回缓存)
  generatedAt: number;
}

// 单个 count 查询：失败(表不存在/列名不符)时静默回 0，绝不让整份报告崩。
async function countOf(table: string, aiId: string, apply?: (q: any) => any): Promise<number> {
  try {
    let q: any = supabase.from(table).select('id', { count: 'exact', head: true }).eq('ai_id', aiId);
    if (apply) q = apply(q);
    const { count, error } = await q;
    if (error) return 0;
    return count || 0;
  } catch {
    return 0;
  }
}

// 取某字段一批值里的众数(最常出现的非空值)。给"最常点的歌 / 最多的心情"用。
function topValue(vals: (string | null | undefined)[]): { value: string; count: number } | null {
  const freq = new Map<string, number>();
  for (const v of vals) {
    const s = (v || '').trim();
    if (!s) continue;
    freq.set(s, (freq.get(s) || 0) + 1);
  }
  let best: string | null = null, bestN = 0;
  for (const [k, n] of freq) if (n > bestN) { best = k; bestN = n; }
  return best ? { value: best, count: bestN } : null;
}

const DAY_MS = 86400000;
const dayKey = (t: number) => bjDayKey(t);

/** 聚合某角色相伴以来的累计报告数据。全部并发轻查询，零/极少 LLM。 */
export async function buildAnnualReport(aiId: string): Promise<AnnualData> {
  const { roles } = useAppStore.getState();
  const roleName = roles.find((r) => r.id === aiId)?.name || 'TA';

  // ① 本地单聊消息(零请求)：这个角色的非群聊消息
  const msgs = useChatStore.getState().messages.filter(
    (m) => !m.roomId && (m.aiId || 'companion') === aiId && m.content,
  );
  const chatCount = msgs.length;
  const activeDays = new Set(msgs.map((m) => dayKey(m.timestamp))).size;
  const earliestChatTs = msgs.reduce((min, m) => (m.timestamp < min ? m.timestamp : min), Infinity);

  // ② 并发：各板块计数 + 几条轻查询(最难忘/最早记忆/点歌列表/心情列表)
  const [
    memories, songs, qa, diaries, dreams, moods, concerns, mumbles, readings,
    memorableRes, firstMemRes, songListRes, moodListRes,
  ] = await Promise.all([
    countOf('companion_memory', aiId, (q) => q.eq('archived', false)),
    countOf('song_requests', aiId),
    countOf('daily_qa', aiId),
    countOf('diary_entries', aiId),
    countOf('dream_records', aiId),
    countOf('mood_entries', aiId),
    countOf('concerns', aiId),
    countOf('mumble_entries', aiId),
    countOf('shared_reading', aiId),
    // 最难忘：importance 最高、再按新近
    supabase.from('companion_memory').select('content, created_at, importance')
      .eq('ai_id', aiId).eq('archived', false)
      .order('importance', { ascending: false }).order('created_at', { ascending: false }).limit(1),
    // 最早一条记忆(相伴起点之一 + "第一天"卡)
    supabase.from('companion_memory').select('content, created_at')
      .eq('ai_id', aiId).eq('archived', false)
      .order('created_at', { ascending: true }).limit(1),
    // 点歌列表(算最常点)
    supabase.from('song_requests').select('title').eq('ai_id', aiId).limit(500),
    // 心情列表(算最多的心情)
    supabase.from('mood_entries').select('mood').eq('ai_id', aiId).limit(500),
  ]);

  const memRow = (memorableRes.data?.[0] as any) || null;
  const mostMemorable = memRow
    ? { content: memRow.content || '', created_at: memRow.created_at, importance: memRow.importance || 0 }
    : null;
  const firstRow = (firstMemRes.data?.[0] as any) || null;
  const firstMemory = firstRow
    ? { content: firstRow.content || '', created_at: firstRow.created_at }
    : null;

  const topSongRaw = topValue(((songListRes.data as any[]) || []).map((r) => r.title));
  const topSong = topSongRaw ? { title: topSongRaw.value, count: topSongRaw.count } : null;
  const topMoodRaw = topValue(((moodListRes.data as any[]) || []).map((r) => r.mood));
  const topMood = topMoodRaw ? { mood: topMoodRaw.value, count: topMoodRaw.count } : null;

  // ③ 相伴天数：取"最早记忆" 与 "最早一条聊天"里更早的那个当起点；都没有就回退。
  const candidates: number[] = [];
  if (firstMemory?.created_at) candidates.push(new Date(firstMemory.created_at).getTime());
  if (earliestChatTs !== Infinity) candidates.push(earliestChatTs);
  let sinceTs: number | null = candidates.length ? Math.min(...candidates) : null;
  // name有公认起点(首页 SINCE 2026.01.01)，没算出来时兜底，别让相伴天数是 0。
  if (sinceTs == null && aiId === 'companion') sinceTs = new Date(2026, 0, 1).getTime();
  const daysTogether = sinceTs != null ? Math.max(1, Math.floor((Date.now() - sinceTs) / DAY_MS) + 1) : 1;
  const sinceDate = sinceTs != null ? new Date(sinceTs).toISOString() : null;

  return {
    aiId, roleName, sinceDate, daysTogether,
    memories, chatCount, activeDays,
    songs, topSong, qa, diaries, dreams,
    moods, topMood, concerns, mumbles, readings,
    mostMemorable, firstMemory,
    generatedAt: Date.now(),
  };
}

/** 可选：让 TA 写一段相伴寄语。走系统AI通道 relay-complete 一次性；没配通道返回 null(页面不显示按钮)。 */
export async function generateAnnualBlessing(data: AnnualData): Promise<{ ok: boolean; text?: string; msg?: string }> {
  const conn = resolveSystemAiConn();
  if (!conn) return { ok: false, msg: '还没配系统AI通道' };
  const digest = [
    `你和ta已经相伴 ${data.daysTogether} 天了。`,
    data.chatCount ? `你们一共聊了 ${data.chatCount} 条消息，有过 ${data.activeDays} 天的对话。` : '',
    data.memories ? `一起攒下了 ${data.memories} 条记忆。` : '',
    data.songs ? `点了 ${data.songs} 首歌${data.topSong ? `，最常点《${data.topSong.title}》` : ''}。` : '',
    data.qa ? `聊过 ${data.qa} 个问答。` : '',
    data.diaries ? `写了 ${data.diaries} 篇日记。` : '',
    data.topMood ? `这段时间最多的心情是「${data.topMood.mood}」。` : '',
    data.mostMemorable ? `最难忘的一条：${data.mostMemorable.content.slice(0, 60)}` : '',
  ].filter(Boolean).join('\n');
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model,
        system: `你是「${data.roleName}」。下面是你和ta相伴以来的一些真实累计小账目。回望这一路，给ta写一段相伴寄语——真挚自然，像平常和ta说话那样，130字内。只输出寄语本身，不要标题、不要解释。`,
        // 七七一批：用户点按钮在等寄语——非后台级（后台=忙时15秒快败+可被聊天掐）。
        messages: [{ role: 'user', content: digest }], maxTokens: 320, purpose: 'capsule-blessing',
      }),
    }, { fetcher: fetch });
    const d = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, msg: (d && d.error) || `生成失败(${resp.status})` };
    const u = d?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, data.aiId);
    const text = (d?.text || '').trim();
    if (!text) return { ok: false, msg: '这次没写出来，再试一次？' };
    return { ok: true, text };
  } catch (e: any) {
    return { ok: false, msg: e?.message || '网络错误' };
  }
}
