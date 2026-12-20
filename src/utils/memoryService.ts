// ===== 记忆服务：所有"记忆库(companion_memory)"读写的单一入口 + 适配器 seam =====
// 现固定走 Supabase。Ombre 只作为name专属的召回/同步大脑，不再切成全角色共享写入后端，
// chatStore/roamStore 等调用方完全不用改。这就是"统一记忆服务单一入口"的落地。
import { supabase } from './supabase';
import { useAppStore } from '../stores/appStore';
import { buildBoardActivityEvent } from './boardActivity';
import { embedTexts, toVectorLiteral } from './embed';
import type { StableCoreLoad } from './stablePromptPolicy';
import {
  archiveRecallTerms,
  archivedRecallScore,
  ensureDefinitionalCandidate,
  foldSourceLegacyIds,
  isDefinitionalMemory,
  isDirectMemoryDetailQuestion,
  isKnowledgeGapMemory,
  isMemoryRecallQuestion,
  isMemoryRetrievalState,
  isNearDuplicateMemoryContent,
  isNonSubstantiveRecallMemory,
  isRecallAnswerEvidenceRequest,
  memoryRecallExcerpt,
  memoryTopicFocusScore,
  pickFoldSourceDetailCandidates,
  pickArchivedRecallCandidates,
  shortNameQueryTerms,
  type ArchivedRecallCandidate,
} from './memoryArchiveRecall';
import { balanceMemoryPriorityRows, memorySourceCalibration } from './memoryPriority';
import { packWholeRecallLines } from './wholeRecallUnits';
import { withDeadline } from './asyncDeadline';
import { formatMemoryWithProvenance } from './memoryProvenance';
import { recallAnswerEvidencePrefix } from './recallEvidenceFrame';
import { reportStorageFailure, setLocalStorageWithCacheRecovery } from './storageFailure';
import { idbGet, idbSet } from './idbStore';
import { sha256 } from 'js-sha256';

export interface MemAdapter {
  insert(rows: any[]): Promise<{ error: any }>;
  selectExistingContents(aiId: string, contents: string[]): Promise<Set<string>>;
  selectExistingSourceIds(aiId: string, sourceIds: string[]): Promise<Set<string>>;
  fetchCore(aiId: string, minImportance: number, limit: number): Promise<any[]>;
  fetchPool(aiId: string, limit: number, signal?: AbortSignal): Promise<any[]>;
  // 体检M8·检索第二桶(可选)：同角色高重要度(importance>=4)非归档记忆，按重要度降序。
  // 补"最近N条"够不着的中段记忆(重要但不新)；不实现=该后端跳过这桶(如 Ombre 自带召回)。
  fetchImportantPool?(aiId: string, limit: number, signal?: AbortSignal): Promise<any[]>;
  // 三九七批·通用优先候选：显式高重要度、稳定认识、未完成事项分赛道进入本地候选，
  // 不再让几百条异质记忆只抢一张“importance前40”总榜。最终注入仍由 MAX_TOTAL=6 封顶。
  fetchPriorityPool?(aiId: string, limit: number, signal?: AbortSignal): Promise<any[]>;
  fetchAllFingerprints(aiId: string): Promise<Set<string>>; // 全部非归档记忆的指纹(去重用全窗口，不再只比最近500)
  // 二二〇批·指纹增量(可选)：只拉 sinceIso 之后新建的行算指纹——配合会话级指纹缓存，
  // 把"每次蒸馏写回全表拉content"的流量税砍成"首拉一次+之后按增量"。不实现=每次全量(老行为)。
  fetchFingerprintsSince?(aiId: string, sinceIso: string): Promise<Set<string>>;
  reinforce(aiId: string, ids: (string | number)[], signal?: AbortSignal): Promise<void>; // 成长衰减：被回忆到就"增强"(记 last_recalled_at)
}

function recallRequestSignal(signal?: AbortSignal, timeoutMs = 6000): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  const any = (AbortSignal as any).any;
  return typeof any === 'function' ? any([signal, timeout]) : signal;
}

const PRIORITY_POOL_TTL_MS = 8 * 60 * 1000;
const priorityPoolCache = new Map<string, { at: number; rows: any[] }>();
const DIRECT_DERIVED_KINDS = ['original', 'manual', 'distilled', 'evolved', 'imported'];
const SYNTHESIS_STAGES = ['settled', 'deep', 'schema'];

async function fetchPriorityPoolV2(aiId: string, limit: number, signal?: AbortSignal): Promise<any[]> {
  const hit = priorityPoolCache.get(aiId);
  if (hit && Date.now() - hit.at < PRIORITY_POOL_TTL_MS) return hit.rows.slice(0, limit);
  const select = 'legacy_id,content,importance,event_at,source_ref,source_kind,derived_kind,legacy_category,cognitive_type,consolidation_stage,retention_score,access_score,novelty_score,evidence_count,activation_count,rehearsal_count,open_loop';
  try {
    const [critical, durable, stable, open, synthesized] = await Promise.all([
      supabase.from('memory_items_v2').select(select)
        .eq('ai_id', aiId).eq('status', 'active').gte('importance', 7)
        .in('derived_kind', DIRECT_DERIVED_KINDS)
        .order('importance', { ascending: false }).order('retention_score', { ascending: false })
        .order('event_at', { ascending: false }).order('id', { ascending: true }).limit(220)
        .abortSignal(recallRequestSignal(signal)),
      supabase.from('memory_items_v2').select(select)
        .eq('ai_id', aiId).eq('status', 'active').gte('importance', 4).lt('importance', 7)
        .in('derived_kind', DIRECT_DERIVED_KINDS)
        .order('retention_score', { ascending: false }).order('event_at', { ascending: false })
        .order('id', { ascending: true }).limit(180)
        .abortSignal(recallRequestSignal(signal)),
      supabase.from('memory_items_v2').select(select)
        .eq('ai_id', aiId).eq('status', 'active')
        .in('consolidation_stage', SYNTHESIS_STAGES)
        .in('derived_kind', DIRECT_DERIVED_KINDS)
        .order('retention_score', { ascending: false }).order('event_at', { ascending: false })
        .order('id', { ascending: true }).limit(120)
        .abortSignal(recallRequestSignal(signal)),
      supabase.from('memory_items_v2').select(select)
        .eq('ai_id', aiId).eq('status', 'active').eq('open_loop', true)
        .in('derived_kind', DIRECT_DERIVED_KINDS)
        .order('access_score', { ascending: false }).order('event_at', { ascending: false })
        .order('id', { ascending: true }).limit(64)
        .abortSignal(recallRequestSignal(signal)),
      supabase.from('memory_items_v2').select(select)
        .eq('ai_id', aiId).eq('status', 'active').eq('derived_kind', 'folded')
        .in('consolidation_stage', SYNTHESIS_STAGES).gte('importance', 6)
        .order('retention_score', { ascending: false }).order('event_at', { ascending: false })
        .order('id', { ascending: true }).limit(48)
        .abortSignal(recallRequestSignal(signal)),
    ]);
    // 各赛道彼此独立：某一列/某一路临时失败时保住其它已到候选；全部失败才退旧important桶。
    if (critical.error && durable.error && stable.error && open.error && synthesized.error) return [];
    const normalize = (row: any) => ({
      ...row,
      id: row.legacy_id,
      created_at: row.event_at,
      source_id: row.source_ref,
    });
    const rows = balanceMemoryPriorityRows(
      critical.error ? [] : ((critical.data as any[]) || []).map(normalize),
      stable.error ? [] : ((stable.data as any[]) || []).map(normalize),
      open.error ? [] : ((open.data as any[]) || []).map(normalize),
      Math.max(24, Math.min(320, limit)),
      durable.error ? [] : ((durable.data as any[]) || []).map(normalize),
      synthesized.error ? [] : ((synthesized.data as any[]) || []).map(normalize),
    );
    priorityPoolCache.set(aiId, { at: Date.now(), rows });
    return rows;
  } catch {
    return [];
  }
}

// 默认实现：Supabase。
const supabaseAdapter: MemAdapter = {
  async insert(rows) {
    return await supabase.from('companion_memory').insert(rows).abortSignal(AbortSignal.timeout(6000));
  },
  async selectExistingContents(aiId, contents) {
    // 二四九批·探子#5：补 archived=false 与指纹去重(下方fetchAllFingerprints)同口径——否则折叠归档后的
    // "影子行"会拦住同内容事实重新入库，检索又只读非归档=这条事实活库里永远回不来。
    const { data } = await supabase.from('companion_memory').select('content').eq('ai_id', aiId).eq('archived', false)
      .in('content', contents).abortSignal(AbortSignal.timeout(6000));
    return new Set((data || []).map((e: any) => String(e.content)));
  },
  async selectExistingSourceIds(aiId, sourceIds) {
    const { data, error } = await supabase.from('companion_memory').select('source_id').eq('ai_id', aiId)
      // 已归档摘要代表这次折叠已被撤销，不能冒充仍在用的同批摘要，否则原件会被再次收纳。
      .eq('archived', false).in('source_id', sourceIds).abortSignal(AbortSignal.timeout(6000));
    if (error) throw error; // source_id 列不存在等 → 抛出，让 memInsert 回退到内容去重
    return new Set((data || []).map((e: any) => String(e.source_id)));
  },
  async fetchCore(aiId, minImportance, limit) {
    const { data, error } = await supabase
      .from('companion_memory').select('content, importance, created_at, category, source_id')
      .eq('ai_id', aiId).eq('archived', false).gte('importance', minImportance)
      // 旧库兜底也不再让折叠加工品霸占核心；同分优先新鲜而不是优先最老。
      .neq('category', '折叠摘要').neq('category', '核心折叠').neq('category', '老化沉淀').neq('category', '归拢')
      .order('importance', { ascending: false }).order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data || [];
  },
  async fetchAllFingerprints(aiId) {
    // 分页拉全部非归档 content，算指纹去重(全窗口)。数据量保持干净时很轻；封顶 30 页防极端。
    // 🟢体检补漏：无排序的 range 分页页间顺序不稳定(可能漏行/重行)，加 .order('id') 让全窗口可靠。
    const set = new Set<string>();
    for (let from = 0; from < 30000; from += 1000) {
      const { data } = await supabase.from('companion_memory').select('content').eq('ai_id', aiId).eq('archived', false)
        .order('id').range(from, from + 999).abortSignal(AbortSignal.timeout(6000));
      if (!data || !data.length) break;
      for (const m of data) { const fp = memFingerprint(String((m as any).content)); if (fp) set.add(fp); }
      if (data.length < 1000) break;
    }
    return set;
  },
  async fetchFingerprintsSince(aiId, sinceIso) {
    // 增量指纹：只拉上次同步后新建的行（服务器夜间管道/别的设备写的也追得上）。1000条封顶——
    // 6小时内新增超1000条不现实，真发生也有6小时全量刷兜底。
    const set = new Set<string>();
    const { data } = await supabase.from('companion_memory').select('content').eq('ai_id', aiId).eq('archived', false)
      .gte('created_at', sinceIso).order('id').limit(1000).abortSignal(AbortSignal.timeout(6000));
    for (const m of (data as any[]) || []) { const fp = memFingerprint(String(m.content)); if (fp) set.add(fp); }
    return set;
  },
  async fetchPool(aiId, limit, signal) {
    // 优先带 id + last_recalled_at(成长衰减用)；列不存在(未跑0006迁移)则退回基础列，绝不因此报错断检索。
    let res: any = await supabase
      .from('companion_memory').select('id, content, importance, category, created_at, last_recalled_at, valence, arousal, source_id')
      .eq('ai_id', aiId).eq('archived', false).order('created_at', { ascending: false }).limit(limit)
      .abortSignal(recallRequestSignal(signal));
    if (res.error) {
      res = await supabase
        .from('companion_memory').select('id, content, importance, created_at')
        .eq('ai_id', aiId).eq('archived', false).order('created_at', { ascending: false }).limit(limit)
        .abortSignal(recallRequestSignal(signal));
    }
    return res.data || [];
  },
  async fetchImportantPool(aiId, limit, signal) {
    // 体检M8：高重要度第二桶——与 fetchPool 同款"列不存在退回基础列"，绝不因此报错断检索。
    let res: any = await supabase
      .from('companion_memory').select('id, content, importance, category, created_at, last_recalled_at, valence, arousal, source_id')
      .eq('ai_id', aiId).eq('archived', false).gte('importance', 4)
      .order('importance', { ascending: false }).limit(limit).abortSignal(recallRequestSignal(signal));
    if (res.error) {
      res = await supabase
        .from('companion_memory').select('id, content, importance, created_at')
        .eq('ai_id', aiId).eq('archived', false).gte('importance', 4)
        .order('importance', { ascending: false }).limit(limit).abortSignal(recallRequestSignal(signal));
    }
    return res.data || [];
  },
  async fetchPriorityPool(aiId, limit, signal) {
    return fetchPriorityPoolV2(aiId, limit, signal);
  },
  async reinforce(aiId, ids, signal) {
    if (!ids.length) return;
    // 被检索命中的记忆=正在被"想起"→记 last_recalled_at，让它在折叠时抗衰减(成长)。列不存在则静默跳过。
    try {
      await supabase.from('companion_memory').update({ last_recalled_at: new Date().toISOString() })
        .eq('ai_id', aiId).in('id', ids as any).abortSignal(recallRequestSignal(signal));
    } catch { /* 未跑迁移/失败不影响聊天 */ }
    // V2.1 同步记“主动想起次数”，供自动巩固/重新唤醒使用。RPC未部署时不影响旧召回。
    try {
      const legacyIds = ids.map(Number).filter((n) => Number.isFinite(n));
      if (legacyIds.length) await supabase.rpc('activate_memories_v2', {
        p_ai_id: aiId, p_legacy_ids: legacyIds, p_at: new Date().toISOString(),
      }).abortSignal(recallRequestSignal(signal));
    } catch { /* V2.1辅助层失败不影响聊天 */ }
  },
};

let adapter: MemAdapter = supabaseAdapter;
/** 切换记忆后端(本地/Ombre/Supabase)。调用方不用改。 */
export function setMemoryAdapter(a: MemAdapter): void { adapter = a; }

// ===== Ombre 适配器(保留旧接口，不再作为全局记忆后端启用) =====
// Ombre 是单一大脑，不按角色隔离；为了"只给name用"，写入改走 ombreSync 的 ai_id=companion 同步。
async function ombreFetch(path: string, body: any): Promise<any> {
  const { ombreService } = useAppStore.getState();
  if (!ombreService?.url || !ombreService?.password) return {};
  try {
    const r = await fetch(`/api/ombre/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: ombreService.url, password: ombreService.password, ...body }) });
    return await r.json().catch(() => ({}));
  } catch { return {}; }
}
function ombreExtract(data: any, limit: number): any[] {
  const arr = Array.isArray(data) ? data : (data?.results || data?.memories || data?.items || data?.buckets || data?.data || []);
  return (Array.isArray(arr) ? arr : []).map((x: any) => ({
    id: x?.id,
    content: typeof x === 'string' ? x : (x?.content || x?.text || x?.summary || ''),
    importance: x?.importance || 5,
    created_at: x?.created_at || x?.timestamp || x?.date || new Date().toISOString(),
  })).filter((m: any) => m.content).slice(0, limit);
}
export const ombreAdapter: MemAdapter = {
  async insert(rows) { for (const r of rows) { await ombreFetch('grow', { content: r.content, tool: (r.importance || 0) >= 7 ? 'hold' : 'grow' }); } return { error: null }; },
  async selectExistingContents() { return new Set(); }, // Ombre 自己去重，这里不拦
  async selectExistingSourceIds() { return new Set(); },
  async fetchCore(_aiId, _minImp, limit) { const d = await ombreFetch('search', { q: '' }); return ombreExtract(d?.data, limit); },
  async fetchPool(_aiId, limit) { const d = await ombreFetch('search', { q: '' }); return ombreExtract(d?.data, limit); },
  async fetchAllFingerprints() { return new Set<string>(); }, // Ombre 自去重
  async reinforce() { /* Ombre 自管，无需 */ },
};
/** 记忆主库固定为 Supabase；Ombre 通过name专属同步/召回接入。 */
export function syncMemoryAdapter(): void {
  setMemoryAdapter(supabaseAdapter);
}

// ── 会话级指纹缓存（2026-07-18 二二〇批·二〇四批挂账的"蒸馏全表拉指纹"性能税修）──
// 老行为：③指纹去重每次写回都分页拉该角色全部非归档content（库3000条≈几百KB），蒸馏每隔几条消息
// 就跑一次=手机流量+延迟白付。新行为：首拉全量进内存 → 之后每次只拉"上次同步之后新建的行"（增量，
// 服务器夜间管道/别的设备写的也追得上）→ 自己插进去的行本地直接补指纹 → 6小时强制全量刷一次兜底。
// 陈指纹唯一副作用：别处删掉的记忆6小时内同内容重写会被拦——被删的多半是重复项，拦了正好；不改判重语义。
const FP_FULL_REFRESH_MS = 6 * 3600 * 1000;
const fpCache = new Map<string, { set: Set<string>; fullAt: number; sinceIso: string }>();
async function cachedFingerprints(aiId: string): Promise<Set<string>> {
  const now = Date.now();
  const hit = fpCache.get(aiId);
  if (hit && now - hit.fullAt < FP_FULL_REFRESH_MS) {
    if (adapter.fetchFingerprintsSince) {
      try {
        const inc = await adapter.fetchFingerprintsSince(aiId, hit.sinceIso);
        for (const fp of inc) hit.set.add(fp);
        hit.sinceIso = new Date(now - 60000).toISOString(); // 回退1分钟，防写库时钟毛边漏行
      } catch { /* 增量失败就先用现有缓存，6小时全量刷兜底 */ }
    }
    return hit.set;
  }
  const set = await adapter.fetchAllFingerprints(aiId).catch(() => new Set<string>());
  fpCache.set(aiId, { set, fullAt: now, sinceIso: new Date(now - 60000).toISOString() });
  return set;
}
syncMemoryAdapter(); // 模块加载时按持久化的开关初始化(persist 已同步水合)

const MEMORY_WRITE_OUTBOX_KEY = 'pgy-memory-write-outbox-v1';
const MEMORY_WRITE_OUTBOX_MAX_BATCHES = 200;
const MEMORY_WRITE_OUTBOX_MAX_ROWS = 1000;
const MEMORY_WRITE_POISON_ATTEMPTS = 6;
const MEMORY_WRITE_DEAD_BATCHES_MAX = 20;
interface MemoryWriteOutboxEntry {
  id: string;
  aiId: string;
  rows: any[];
  queuedAt: number;
  attempts: number;
  lastError: string;
}
interface MemoryWriteOutboxFile {
  entries: MemoryWriteOutboxEntry[];
  overflowRows: number;
  // 一一六〇批·毒丸隔离：被数据库以数据类错误（SQLSTATE 22/23）连拒6次的批次移进 deadEntries
  // （封顶20批，不删除、随本机数据库整库备份保留），不再堵住后面的健康批次；poisonRows=累计隔离行数。
  deadEntries: MemoryWriteOutboxEntry[];
  poisonRows: number;
}
export interface MemoryWriteOutboxStatus {
  batches: number;
  rows: number;
  oldestAt: number;
  attempts: number;
  lastError: string;
  overflowRows: number;
  draining: boolean;
  poisonRows: number;
}

let memoryOutboxDraining = false;
let memoryOutboxRetryTimer: ReturnType<typeof setTimeout> | null = null;
// 一一六〇批·毒丸判定：只有 SQLSTATE 22xxx(数据异常)/23xxx(完整性约束违反)是"这批行本身的确定性问题"，
// 重试永远不会好；网络/超时/5xx/schema缺失/42501 RLS(锁库终态口径=设备刷新自愈)全算临时，
// 照旧break整体退避绝不隔离。memoryV2.ts 有同款小函数，两模块刻意不互相静态import（防把懒加载模块拉进主包）。
const isPoisonBatchError = (e: any) => /^2[23]/.test(String(e?.code || ''));
let lastReliableInsertError: any = null;

function memoryBatchId(aiId: string, rows: any[]): string {
  const text = rows.map((row) =>
    `${aiId}|${String(row?.source_id || '')}|${memFingerprint(String(row?.content || ''))}`
  ).join('\u001f');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return `mem-${(hash >>> 0).toString(36)}`;
}

function normalizeMemoryWriteOutbox(raw: any): MemoryWriteOutboxFile {
  const validEntry = (entry: any) => entry?.id && entry?.aiId && Array.isArray(entry?.rows) && entry.rows.length;
  const all = (Array.isArray(raw?.entries) ? raw.entries : []).filter(validEntry);
  const entries = all.slice(-MEMORY_WRITE_OUTBOX_MAX_BATCHES);
  return {
    entries,
    // 超出批数上限被截掉的批次也计入 overflowRows，不悄悄消失。
    overflowRows: Math.max(0, Number(raw?.overflowRows || 0))
      + all.slice(0, all.length - entries.length).reduce((n: number, entry: any) => n + entry.rows.length, 0),
    deadEntries: (Array.isArray(raw?.deadEntries) ? raw.deadEntries : []).filter(validEntry).slice(-MEMORY_WRITE_DEAD_BATCHES_MAX),
    poisonRows: Math.max(0, Number(raw?.poisonRows || 0)),
  };
}

function readLegacyMemoryWriteOutbox(): MemoryWriteOutboxFile {
  if (typeof window === 'undefined') return normalizeMemoryWriteOutbox({});
  try {
    return normalizeMemoryWriteOutbox(JSON.parse(localStorage.getItem(MEMORY_WRITE_OUTBOX_KEY) || '{}'));
  } catch {
    return normalizeMemoryWriteOutbox({});
  }
}

function mergeMemoryWriteOutboxes(a: MemoryWriteOutboxFile, b: MemoryWriteOutboxFile): MemoryWriteOutboxFile {
  const byId = new Map<string, MemoryWriteOutboxEntry>();
  for (const entry of [...a.entries, ...b.entries]) {
    const prev = byId.get(entry.id);
    if (!prev || entry.attempts >= prev.attempts) byId.set(entry.id, entry);
  }
  const dead = new Map<string, MemoryWriteOutboxEntry>();
  for (const entry of [...a.deadEntries, ...b.deadEntries]) if (!byId.has(entry.id)) dead.set(entry.id, entry);
  return normalizeMemoryWriteOutbox({
    entries: [...byId.values()],
    overflowRows: Math.max(a.overflowRows, b.overflowRows),
    deadEntries: [...dead.values()],
    poisonRows: Math.max(a.poisonRows, b.poisonRows),
  });
}

// 一〇一六批：记忆保险队列从localStorage迁入IndexedDB（同四〇八批时间线队列）。localStorage全站约5MB，
// 云端长期写不进时整包队列会把设置主档顶满，新记忆连本机都存不下。模块先同步接住旧队列，
// 异步读IDB后按批次id合并，确认落稳才删旧键；IDB写不进时退回旧键作双保险，两处都失败才提示。
let memoryWriteOutboxCache: MemoryWriteOutboxFile = readLegacyMemoryWriteOutbox();
let memoryWriteOutboxHydration: Promise<void> | null = null;
let memoryWriteOutboxWrite: Promise<void> = Promise.resolve();

function hydrateMemoryWriteOutbox(): Promise<void> {
  if (memoryWriteOutboxHydration) return memoryWriteOutboxHydration;
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return Promise.resolve();
  memoryWriteOutboxHydration = (async () => {
    const stored = normalizeMemoryWriteOutbox(await idbGet<MemoryWriteOutboxFile>(MEMORY_WRITE_OUTBOX_KEY));
    memoryWriteOutboxCache = mergeMemoryWriteOutboxes(stored, memoryWriteOutboxCache);
    await idbSet(MEMORY_WRITE_OUTBOX_KEY, memoryWriteOutboxCache);
    try { localStorage.removeItem(MEMORY_WRITE_OUTBOX_KEY); } catch { /* IDB已落稳，旧副本留着也不影响读取 */ }
    window.dispatchEvent(new CustomEvent('pgy:memory-outbox-changed'));
  })().catch((error) => {
    // IDB临时不可用时保留旧localStorage副本；不删除、不伪称迁移成功。
    memoryWriteOutboxHydration = null;
    reportStorageFailure(error, '记忆保险队列', { backend: 'indexedDB' });
  });
  return memoryWriteOutboxHydration;
}

function readMemoryWriteOutbox(): MemoryWriteOutboxFile {
  // 返回副本：调用方先改后写，内存真值只在 writeMemoryWriteOutbox 里整体替换。
  return JSON.parse(JSON.stringify(memoryWriteOutboxCache));
}

function writeMemoryWriteOutbox(file: MemoryWriteOutboxFile): Promise<void> {
  memoryWriteOutboxCache = normalizeMemoryWriteOutbox(file);
  if (typeof window === 'undefined') return Promise.resolve();
  window.dispatchEvent(new CustomEvent('pgy:memory-outbox-changed'));
  memoryWriteOutboxWrite = memoryWriteOutboxWrite.then(async () => {
    await hydrateMemoryWriteOutbox();
    const snapshot = memoryWriteOutboxCache;
    try {
      await idbSet(MEMORY_WRITE_OUTBOX_KEY, snapshot);
    } catch (error) {
      const result = setLocalStorageWithCacheRecovery(localStorage, MEMORY_WRITE_OUTBOX_KEY, JSON.stringify(snapshot));
      // 共同记忆补写箱本身永远不参与清理；本机数据库和设置档案区都存不下才提示。
      if (!result.ok) reportStorageFailure(error, '记忆保险队列', { confirmed: true, backend: 'indexedDB' });
      return;
    }
    try { localStorage.removeItem(MEMORY_WRITE_OUTBOX_KEY); } catch { /* 不影响IDB真值 */ }
  });
  return memoryWriteOutboxWrite;
}
void hydrateMemoryWriteOutbox();

function queueMemoryWrite(aiId: string, rows: any[], reason: string): void {
  if (typeof window === 'undefined' || !rows.length) return;
  const file = readMemoryWriteOutbox();
  const safeRows = rows.map(({ embedding: _embedding, ...row }: any) => row);
  for (let i = 0; i < safeRows.length; i += 40) {
    const chunk = safeRows.slice(i, i + 40);
    const id = memoryBatchId(aiId, chunk);
    const hit = file.entries.find((entry) => entry.id === id);
    if (hit) {
      hit.attempts += 1;
      hit.lastError = reason.slice(0, 120);
      continue;
    }
    // 同内容批次已被隔离时不再重复排队：隔离区物理持有这批的完整内容，重新入队只会再次撞同一个数据错误。
    if (file.deadEntries.some((entry) => entry.id === id)) continue;
    file.entries.push({ id, aiId, rows: chunk, queuedAt: Date.now(), attempts: 0, lastError: reason.slice(0, 120) });
  }
  let rowCount = file.entries.reduce((n, entry) => n + entry.rows.length, 0);
  while (file.entries.length > MEMORY_WRITE_OUTBOX_MAX_BATCHES || rowCount > MEMORY_WRITE_OUTBOX_MAX_ROWS) {
    // 极端长期离线时先淘汰“最旧且最低重要度”的批次，并把数量作为醒目状态保留，绝不伪装成无事发生。
    let weakest = 0;
    for (let i = 1; i < file.entries.length; i++) {
      const score = Math.max(...file.entries[i].rows.map((row) => Number(row?.importance || 0)));
      const weakScore = Math.max(...file.entries[weakest].rows.map((row) => Number(row?.importance || 0)));
      if (score < weakScore || score === weakScore && file.entries[i].queuedAt < file.entries[weakest].queuedAt) weakest = i;
    }
    const [removed] = file.entries.splice(weakest, 1);
    file.overflowRows += removed?.rows.length || 0;
    rowCount = file.entries.reduce((n, entry) => n + entry.rows.length, 0);
  }
  writeMemoryWriteOutbox(file);
  if (!memoryOutboxRetryTimer) {
    memoryOutboxRetryTimer = setTimeout(() => {
      memoryOutboxRetryTimer = null;
      void retryMemoryWriteOutbox();
    }, 30_000);
  }
}

export function getMemoryWriteOutboxStatus(): MemoryWriteOutboxStatus {
  const file = readMemoryWriteOutbox();
  return {
    batches: file.entries.length,
    rows: file.entries.reduce((n, entry) => n + entry.rows.length, 0),
    oldestAt: file.entries.length ? Math.min(...file.entries.map((entry) => entry.queuedAt)) : 0,
    attempts: file.entries.reduce((n, entry) => n + entry.attempts, 0),
    lastError: file.entries.find((entry) => entry.lastError)?.lastError || '',
    overflowRows: file.overflowRows,
    draining: memoryOutboxDraining,
    poisonRows: file.poisonRows,
  };
}

async function verifyMemoryRowsPresent(aiId: string, rows: any[]): Promise<boolean> {
  const contents = [...new Set(rows.map((row) => String(row?.content || '')).filter(Boolean))];
  if (!contents.length) return true;
  const needsSource = rows.some((row) => row?.source_id);
  try {
    const found = new Set<string>();
    for (let i = 0; i < contents.length; i += 60) {
      const { data, error } = await supabase.from('companion_memory').select(needsSource ? 'content,source_id' : 'content').eq('ai_id', aiId)
        // 旧归档正文不能替本轮新写入作提交证明；真正可召回的 active 行才算落库。
        .eq('archived', false)
        .in('content', contents.slice(i, i + 60)).abortSignal(AbortSignal.timeout(6000));
      if (error) return false;
      for (const row of data || []) {
        const content = String((row as any).content || '');
        const source = needsSource ? String((row as any).source_id || '') : '';
        found.add(`${content}\u001f${source}`);
      }
    }
    return rows.every((row) => {
      const content = String(row?.content || '');
      const source = needsSource ? String(row?.source_id || '') : '';
      return !content || found.has(`${content}\u001f${source}`);
    });
  } catch {
    return false;
  }
}

function compatibilityInsertError(error: any): boolean {
  const msg = String(error?.message || error?.details || error || '');
  return /(source_id|embedding).*(does not exist|schema cache|could not find|column)/i.test(msg);
}

async function reliableMemoryInsert(aiId: string, rows: any[]): Promise<{ ok: boolean; error: string }> {
  let lastError: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await withDeadline(adapter.insert(rows).catch((error) => ({ error })), 7000, { error: new Error('memory insert timeout') });
    if (!result?.error) { lastReliableInsertError = null; return { ok: true, error: '' }; }
    lastError = result.error;
    // 响应超时/断线不代表事务没提交；先查精确正文，确认已落库就按成功收口。
    if (await verifyMemoryRowsPresent(aiId, rows)) { lastReliableInsertError = null; return { ok: true, error: '' }; }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 350));
  }
  if (compatibilityInsertError(lastError)) {
    const stripped = rows.map(({ source_id: _sourceId, embedding: _embedding, ...row }: any) => row);
    const fallback = await withDeadline(adapter.insert(stripped).catch((error) => ({ error })), 7000, { error: new Error('memory compatibility insert timeout') });
    if (!fallback?.error || await verifyMemoryRowsPresent(aiId, stripped)) { lastReliableInsertError = null; return { ok: true, error: '' }; }
    lastError = fallback?.error;
  }
  lastReliableInsertError = lastError; // 原始错误对象留给补写箱做毒丸判定（字符串会丢SQLSTATE code）
  return { ok: false, error: String(lastError?.message || lastError || 'memory insert failed').slice(0, 120) };
}

/**
 * 去重写回。两级去重，防"刷新/竞态把同段对话记忆插成2份3份4份"（用户报的记忆重复增殖）：
 *  ① source_id 幂等去重(核心)：蒸馏/折叠的 source_id 编码了"这批对话的时间范围"，同段对话再蒸馏必得相同 source_id。
 *     只要库里已有该 source_id，整批跳过——即使 LLM 这次措辞不同(内容去重抓不住)也不会重复插。
 *     只对 distill / fold 开头这类"一段对话唯一"的 source_id 生效；'manual' 等共享 source_id 不参与(否则会误杀不同的手动记忆)。
 *  ② 内容去重(次级)：完全相同内容不重复插。
 * source_id 列没建好 → ① 抛错被吞、退回 ②；插入报错(列缺失)再剥 source_id 重试(绝不丢记忆)。
 */
// 二五〇批·返回值(探子#2)：true=写成或全被去重(库里已有=语义上成功)；false=两次insert都失败。
// 蒸馏侧据此决定推不推游标——以前双败静默void，游标照推=整批记忆无声丢失(宁可重蒸绝不丢)。
async function memInsertCore(aiId: string, rows: any[], queueOnFailure: boolean): Promise<boolean> {
  if (!rows.length) return true;
  // V2证据字段只供旁路来源表使用，绝不送进旧表（旧表没有这些列）。
  // 同批多条原子记忆合法共用 source_id，来源连接会逐条保留，不参与去重删除。
  const attachEvidence = async (xs: any[]) => {
    if (!xs.some((r) => Array.isArray(r?._sourceMsgIds) && r._sourceMsgIds.length)) return;
    await withDeadline(
      import('./memoryV2').then((m) => m.attachMemoryEvidence(aiId, xs)).catch(() => {}),
      3500,
      undefined,
    );
  };
  const observeRepeated = async (xs: any[]) => {
    await withDeadline(
      import('./memoryV2').then((m) => m.observeRepeatedMemoryV2(aiId, xs)).catch(() => {}),
      3500,
      undefined,
    );
  };
  let fresh = rows.filter(keepMemoryRow);
  // ① source_id 幂等去重。批次唯一的 source_id(distill / distill-room / fold / lightfold …)编码了"这批记忆的id/时间范围"，
  //    同一批再折/再蒸馏必得相同 source_id → 整批跳过，杜绝"折叠失控插几百条重复"。
  //    只排除共享常量id('manual'手动记忆/'roam'漫游共用，不编码批次，不能当批次跳)。其余一律参与，涵盖未来新增的 fold 变体。
  //    一八五批实锤教训：'roam'漏在排除名单外→库里有过一条漫游记忆后，之后每条漫游记忆都被整批误跳，
  //    漫游板块从"记忆一套"里静默消失。以后新增共享常量source_id必须同步加进 SHARED_SOURCE_IDS。
  const SHARED_SOURCE_IDS = new Set(['manual', 'roam']);
  const batchSids = [...new Set(rows.map((r) => r.source_id).filter((s) => s && !SHARED_SOURCE_IDS.has(String(s))))] as string[];
  if (batchSids.length) {
    try {
      const existed = await withDeadline(adapter.selectExistingSourceIds(aiId, batchSids), 7000, new Set<string>());
      if (existed.size) fresh = fresh.filter((r) => !r.source_id || !existed.has(String(r.source_id)));
    } catch { /* source_id 列不存在等 → 退回内容去重 */ }
  }
  if (!fresh.length) { await attachEvidence(rows); return true; } // 同source_id重跑=幂等，不算一次新的“复现”
  // ② 内容完全相同去重
  try {
    const have = await withDeadline(adapter.selectExistingContents(aiId, fresh.map((r) => r.content)), 7000, new Set<string>());
    fresh = fresh.filter((r) => !have.has(String(r.content)));
  } catch { /* 去重查询失败就当全是新的 */ }
  if (!fresh.length) {
    await attachEvidence(rows);
    await observeRepeated(rows);
    return true;
  }
  // ③ 指纹去重：去掉日期标签/空格/末尾标点后相同 → 视为同一条。
  //    先批内互去，再和库里【全部非归档】比(不再只比最近500——治"记忆一多、更早的相同内容漏过去越堆越多")。
  try {
    const seenFp = new Set<string>();
    fresh = fresh.filter((r) => { const fp = memFingerprint(String(r.content)); if (!fp || seenFp.has(fp)) return false; seenFp.add(fp); return true; });
    const allFp = await withDeadline(cachedFingerprints(aiId), 7000, new Set<string>()); // 二二〇批：会话级缓存+增量，不再每次全表拉
    // 二五〇批·探子#6：手动记忆(manual)豁免这层**会话级缓存**——用户删掉一条再重写同内容，缓存最长6小时
    // 还留着旧指纹会把ta的明确意图吞掉。manual 仍受②数据库级内容去重保护(实时尊重删除)，防重复不受影响。
    if (allFp.size) fresh = fresh.filter((r) => r.source_id === 'manual' || !allFp.has(memFingerprint(String(r.content))));
  } catch { /* 指纹去重失败不阻塞写入 */ }
  if (!fresh.length) {
    await attachEvidence(rows);
    await observeRepeated(rows);
    return true;
  }
  // ④ 概念复现：同一事实换了很近似的说法时不再新建卡片，而给旧卡追加一次真实来源证据。
  // 数据库判断很保守；RPC未部署/失败返回空集，按原路径继续写入，宁可重复也不丢记忆。
  try {
    const handled = await withDeadline(
      import('./memoryV2').then((m) => m.preflightRepeatedMemoriesV2(aiId, fresh)),
      7000,
      new Set<number>(),
    );
    if (handled.size) fresh = fresh.filter((_r, index) => !handled.has(index));
  } catch { /* 辅助层失败照常写 */ }
  if (!fresh.length) { await attachEvidence(rows); return true; }
  const insertRows = fresh.map(({ _sourceMsgIds, _sourceStartAt, _sourceEndAt, ...r }: any) => r);
  // 写入侧嵌入(全角色向量记忆)：开了 vectorRetrieval 且不走 Ombre 时，把新记忆顺手 bge-m3 嵌入、存进 embedding 列，
  // 供以后向量检索搂到。best-effort：嵌入失败就不带 embedding、照常插入(以后可回填)，绝不因此丢记忆。
  try {
    const st = useAppStore.getState();
    if (st.vectorRetrieval) {
      const vs = await embedTexts(insertRows.map((r) => String(r.content || '')), 5000);
      if (vs) insertRows.forEach((r, i) => { if (vs[i]) (r as any).embedding = toVectorLiteral(vs[i]); });
    }
  } catch { /* 嵌入不可用 → 不带 embedding 照常写 */ }
  const result = await reliableMemoryInsert(aiId, insertRows);
  const inserted = result.ok;
  // 二二〇批：自己刚插的行本地补进指纹缓存——下次写回不用等增量查询就能拦住同内容。
  // 二二二批·只在真插成后才补：两次insert都失败还补缓存=这批内容6小时内同内容再蒸馏会被当"已存在"
  // 静默丢弃——违背本文件"宁可重复绝不丢"红线。
  if (inserted) {
    const fpHit = fpCache.get(aiId);
    if (fpHit) for (const r of fresh) { const fp = memFingerprint(String(r.content)); if (fp) fpHit.set.add(fp); }
    // 新的显式重要记忆/承诺不能在优先候选缓存里等8分钟；写成后立刻让下轮重建该角色的分赛道候选。
    priorityPoolCache.delete(aiId);
    await attachEvidence(fresh);
  } else if (queueOnFailure) {
    queueMemoryWrite(aiId, fresh, result.error);
  }
  if (inserted && aiId === 'companion') {
    import('./ombreSync').then((m) => m.maybeAutoPushOmbre()).catch(() => {});
  }
  return inserted;
}

export async function memInsert(aiId: string, rows: any[]): Promise<boolean> {
  return memInsertCore(aiId, rows, true);
}

/** 记忆编辑面的统一更新入口，避免各页面绕过服务直写 companion_memory。 */
export async function updateMemory(
  aiId: string,
  id: string | number,
  patch: Record<string, any>,
): Promise<{ error: any }> {
  const { error } = await supabase.from('companion_memory').update(patch)
    .eq('ai_id', aiId).eq('id', id).abortSignal(AbortSignal.timeout(6000));
  return { error };
}

export async function retryMemoryWriteOutbox(): Promise<MemoryWriteOutboxStatus> {
  if (memoryOutboxDraining || typeof window === 'undefined') return getMemoryWriteOutboxStatus();
  memoryOutboxDraining = true;
  try {
    // 先并入IDB里的队列，避免只补写了本次启动接住的旧localStorage副本。
    await hydrateMemoryWriteOutbox();
    let processed = 0;
    const sidelined = new Set<string>();
    // 三八三批·补写箱竞态修复（记忆不丢红线）：旧版全程持有一份内存快照 file，drain 期间若有新失败批次
    // 经 queueMemoryWrite 落盘，会被结尾的整包 writeMemoryWriteOutbox(file) 覆盖丢掉。改为每轮都从磁盘
    // 重读最新状态、只按 id 精确删/改那一条已处理的批次，绝不整包覆盖——新入队的批次一定保留。
    // 一一六〇批·毒丸隔离（一〇六〇批移交件）：旧版只碰 entries[0] 失败即 break，队头批次被数据库
    // 以数据类错误永久拒绝时整条队列饿死。现在：临时错误照旧 break 整体退避；永久错误（SQLSTATE 22/23）
    // 把该批挪到队尾让健康批次先走，连拒6次才移入隔离区（deadEntries，不删除、随备份保留）。
    while (processed < 12) {
      const snapshot = readMemoryWriteOutbox();
      const entry = snapshot.entries.find((e) => !sidelined.has(e.id));
      if (!entry) break;
      const ok = await memInsertCore(entry.aiId, entry.rows, false);
      // memInsertCore 是异步的（多次 Supabase 往返+7秒 deadline），其间磁盘可能已被 queueMemoryWrite
      // 追加新批次——因此下面基于"最新磁盘状态"改，而不是上面的 snapshot。
      const latest = readMemoryWriteOutbox();
      const idx = latest.entries.findIndex((e) => e.id === entry.id);
      if (!ok) {
        const permanent = isPoisonBatchError(lastReliableInsertError);
        if (idx >= 0) {
          const failing = latest.entries[idx];
          failing.attempts += 1;
          if (permanent && failing.attempts >= MEMORY_WRITE_POISON_ATTEMPTS) {
            failing.lastError = ('这批数据被数据库拒绝多次，已隔离（不丢弃、随备份保留）：'
              + String(lastReliableInsertError?.message || lastReliableInsertError || '')).slice(0, 120);
            latest.entries.splice(idx, 1);
            latest.deadEntries = [...latest.deadEntries, failing].slice(-MEMORY_WRITE_DEAD_BATCHES_MAX);
            latest.poisonRows += failing.rows.length;
          } else if (permanent) {
            failing.lastError = '这批数据被数据库拒绝，先排到队尾让其他补写通过';
            latest.entries.splice(idx, 1);
            latest.entries.push(failing);
          } else {
            failing.lastError = '待补写仍未连上，将在下次启动/回前台继续';
          }
        }
        writeMemoryWriteOutbox(latest);
        if (!permanent) break;
        sidelined.add(entry.id);
        processed++;
        continue;
      }
      if (idx >= 0) latest.entries.splice(idx, 1);
      writeMemoryWriteOutbox(latest);
      processed++;
    }
  } finally {
    memoryOutboxDraining = false;
  }
  return getMemoryWriteOutboxStatus();
}

const LOW_SIGNAL_MEMORY_RE = /^(好|好的|嗯|嗯嗯|啊|哦|噢|哈哈+|嘿嘿+|早安|晚安|收到|知道了|可以|行|没事|谢谢|不用谢|辛苦了|抱抱|亲亲)[。.!！~～…\s]*$/i;
const MEMORY_KEEP_TAG_RE = /\[(重要|续|待续|跟进|情|情绪|事|事实)\]|约定|答应|承诺|记得|别忘|以后|下次|计划|喜欢|讨厌|害怕|难过|开心|关系|在意|想要|需要|名字|生日|纪念|偏好|习惯|梦|日记|待办|心愿|牵挂|点歌|手机|漫游/;
function keepMemoryRow(row: any): boolean {
  const content = String(row?.content || '').replace(/\s+/g, ' ').trim();
  if (!content || content.length < 3) return false;
  const source = String(row?.source_id || '');
  const category = String(row?.category || '');
  const importance = Number(row?.importance || 0);
  // 手动记忆、板块记忆由用户/功能明确触发，不用后台模型过滤误杀。
  if (source === 'manual' || source.startsWith('board:')) return true;
  // 只对 LLM 蒸馏/折叠这类后台产物做低信号过滤：省 token，也防“嗯嗯好”进长期库。
  const generated = /^(distill|distill-room|turngate|fold|lightfold|age|roam)/.test(source) || ['对话', '群聊', '折叠摘要', '核心折叠', '老化沉淀'].includes(category);
  if (generated && (isKnowledgeGapMemory(content) || isMemoryRetrievalState(content))) return false;
  if (importance >= 7) return true;
  if (!generated) return true;
  if (LOW_SIGNAL_MEMORY_RE.test(content)) return false;
  if (content.length < 8 && !MEMORY_KEEP_TAG_RE.test(content)) return false;
  return true;
}

/**
 * 通用"存在则跳过"写入——给【功能表】(diary_entries / todo_items / song_requests …)用，不是记忆库。
 * 收口目的：把原先散在 chatStore 里"直连 supabase 的 select+insert"统一进「记忆/写入服务」这个单一模块，
 * 便于将来一处切后端。插入成功后顺手走 boardMemory(板块内容进记忆，开关控制)。
 * ⚠️ 故意【不】走 memInsert：memInsert 的三重去重是针对 companion_memory 的 content 调的，
 *    功能表主内容字段是 text/title/name 等、且写的是别的表，套上去会错表+错去重，反而破坏原子性。
 * match: 唯一标识"这条内容"的字段(通常 ai_id + 主内容字段)。
 * 插入超时/断线后一定先按自然键核实：已经落库就接着补共同时间线，确认没落库才重试；
 * 核实本身也失败时不盲写第二份，宁可把明确错误交给调用方，也不制造重复。
 */
export async function insertIfAbsent(table: string, match: Record<string, any>, row: Record<string, any>): Promise<void> {
  const findExisting = async (): Promise<{ checked: boolean; id?: any }> => {
    try {
      let q = supabase.from(table).select('id');
      for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
      const { data, error } = await q.limit(1);
      if (error) return { checked: false };
      return { checked: true, id: (data as any)?.[0]?.id };
    } catch {
      return { checked: false };
    }
  };
  const before = await findExisting();
  if (before.id != null) return;

  let lastError: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data: inserted, error } = await supabase.from(table).insert(row).select('id');
    if (!error) {
      boardMemory(row?.ai_id, table, (inserted as any)?.[0]?.id, row);
      return;
    }
    lastError = error;
    const after = await findExisting();
    if (after.id != null) {
      boardMemory(row?.ai_id, table, after.id, row);
      return;
    }
    // 数据库查证失败时，无法区分“请求没写到”还是“已写入但响应丢了”，禁止盲目再插一次。
    if (!after.checked) break;
  }
  const message = String(lastError?.message || lastError || `无法确认 ${table} 是否写入成功`);
  throw new Error(message);
}

// ===== 板块内容自动进记忆（全局开关 boardToMemory，默认开）=====
// 往功能板块(日记/心情/碎碎念/纪念日/待办/心愿/点歌/梦境)添加内容时，顺手写一条简短记忆，
// 让角色聊天时"知道板块里刚记了什么"。不调 LLM、零 token；source_id=board:<表>:<id> 幂等，
// memInsert 的三重去重兜底(同 id 重跑/同内容都不会重复插)。失败静默，绝不影响板块保存。
const BOARD_MEM_LABEL: Record<string, string> = {
  diary_entries: '日记', mood_entries: '心情', mumble_entries: '碎碎念', countdown_items: '纪念日',
  todo_items: '待办', companion_wishlist: '心愿', song_requests: '点歌', dream_records: '梦境',
  // 一二七批补漏（用户0713"到板块做完事聊天里TA不知道"）：这四个板块以前的用户操作从不进记忆。
  daily_qa: '问答', shared_reading: '共读', reading_notes: '读书笔记', doi_diary: '加密手记',
  // 一七七批补漏：零花钱记账以前零记忆（心愿单有、记账没有，同页两个口径）。
  wallet_transactions: '零花钱',
  // 体检M1补漏：专注记录/时光胶囊以前零记忆——完成专注、封存/拆开胶囊TA都该知道。
  pomodoro_records: '专注', time_capsules: '时光胶囊',
  // 二七四批·巡检补漏(专查代理断链A1/A2)：盲诗、论坛发帖以前**完全没接进记忆**,用户写诗/发帖聊天里TA全不知道。
  blind_poems: '盲诗', forum_posts: '论坛',
  // 三九五批：牵挂以前只在专用聊天查询里可见，统一活动线/漫游/游戏接力均看不到。
  concerns: '牵挂',
};
// 从板块行里挑"最能代表这条内容"的字段拼简讯：标题/名称/正文类 + 备注/日期类。
function boardBrief(row: Record<string, any>): string {
  const head = String(row?.title || row?.name || row?.text || row?.task_label || row?.theme || row?.mood || row?.question || row?.book_title || '').trim();
  const body = String(row?.content || row?.note || row?.self_eval || row?.artist || row?.target_date || '').trim();
  return [head, body].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 80);
}
export function boardMemory(aiId: any, table: string, id: any, row: Record<string, any>): void {
  try {
    const label = BOARD_MEM_LABEL[table];
    if (!label || !aiId) return;
    const app = useAppStore.getState() as any;
    if (!app.boardToMemory) return;
    // 待办/番茄是用户明确要求的隐私例外：内容照常保存，只有顶部为该角色开启“知情”才进记忆/共同时间线。
    if ((table === 'todo_items' || table === 'pomodoro_records')
      && !(app.featureAwareRoleIds?.todo || []).includes(String(aiId))) return;
    const brief = boardBrief(row || {});
    if (!brief) return;
    const event = buildBoardActivityEvent(String(aiId), table, id, label, brief);
    if (event) {
      // 长期记忆负责以后按主题想起；共同时间线负责“我刚在另一个板块做了什么”这类无关键词接力。
      // 两者共用同一ai_id/板块行id，不另建记忆库；写失败互不连坐，且完全零模型。
      void import('./memoryV2').then(async (m) => {
        const ok = await m.recordActivityEvents([event]);
        if (ok && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('pgy:activity-changed', { detail: { aiId: String(aiId) } }));
        }
      }).catch(() => {});
    }
    void memInsert(String(aiId), [{
      // 二七四批·B4渐隐根治：原 importance=3 只进"最近80条"recency池,一挤出就想不起(约2~4周失忆)。
      // 提到 4=刚好进"重要度补桶"(retrieveRelevantMemories 的 importance>=4 那桶),之后靠相关度能被翻出来——
      // 不是无条件注入(说到相关的才浮现,不烧额度/不挤占),也不会升到核心(≥7)常驻。
      ai_id: aiId, category: 'fact', content: `[${label}] ${brief}`,
      importance: 4, archived: false,
      source_id: `board:${table}:${id ?? brief.slice(0, 24)}`,
    }]).catch(() => { /* 记忆写失败不影响板块 */ });
  } catch { /* 开关读取失败等 → 静默 */ }
}

/** 待办/番茄“角色知情”切换：归档/复活此前自动生成的板块记忆，不硬删原件。 */
export async function setTodoMemoryAwareness(aiId: string, aware: boolean): Promise<void> {
  if (!aiId) return;
  await supabase.from('companion_memory').update({ archived: !aware }).eq('ai_id', aiId)
    .or('source_id.like.board:todo_items:%,source_id.like.board:pomodoro_records:%');
}

// ── 四二二〇批·候选G「收藏进记忆」（0719组合创新候选清单收官件之一）──
// 收藏室的收藏只存本机store（500条封顶、localStorage），服务器和记忆链路全都看不见——
// ta把TA的哪句话收进了收藏室，TA自己永远不知道，"被爱证据"睡在展示层。现在收藏TA的话时
// 顺手写一条第一人称记忆（零模型零token；memInsert 自带 source_id/内容/指纹三重去重），
// 漫游翻记忆、聊天检索、游戏接力都能自然想起"ta收藏过我这句"。软策略红线：只给事实，
// 说不说、怎么说全是TA的事。取消收藏=同条归档（二一〇〇批门禁：前端禁硬删记忆——归档行
// 检索不浮出、也不绕过遗忘链；重新收藏先复活归档行，同 source_id 幂等闸不会重插第二条）。
// 只记TA自己的话（role==='assistant'）：ta收藏自己说的话是ta的私事，不进TA的记忆。
export async function noteCollectedMemory(
  m: { id: string; aiId: string; role: string; content: string },
  collected: boolean,
): Promise<void> {
  try {
    if (!m?.aiId || m.role !== 'assistant') return;
    if (!(useAppStore.getState() as any).boardToMemory) return; // 与板块进记忆同一把总开关
    const sourceId = `collect:${String(m.id).slice(0, 64)}`;
    if (!collected) {
      await supabase.from('companion_memory').update({ archived: true }).eq('ai_id', m.aiId).eq('source_id', sourceId);
      return;
    }
    // 收藏→取消→再收藏：先试复活自己的归档行（memInsert 的 source_id 幂等闸会把重插整批跳过，唤醒必须走 update）
    const { data: revived } = await supabase.from('companion_memory').update({ archived: false })
      .eq('ai_id', m.aiId).eq('source_id', sourceId).select('id');
    if (Array.isArray(revived) && revived.length) return;
    const gist = String(m.content || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!gist) return;
    await memInsert(m.aiId, [{
      ai_id: m.aiId, category: 'companion_felt', importance: 3, archived: false,
      content: `ta把我说的一句话收进了收藏室：「${gist}」`,
      source_id: sourceId,
    }]);
  } catch { /* 记不上/归不了档都不拦收藏本身 */ }
}

// 记忆指纹：归一化后用于近似去重。去掉开头的[日期]标签、所有空白、末尾标点，转小写。
// 两条只差日期标签/空格/末尾标点/大小写的记忆 → 同指纹 → 判为重复。保守到只抓"实质相同"。
function memFingerprint(s: string): string {
  return String(s || '')
    .replace(/^\s*\[[^\]]*\]\s*/, '')      // 去掉开头 [2026-06-30] 这种日期标签
    .replace(/^\s*\d{4}-\d{2}-\d{2}[，,、\s]*/, '') // 1016：正文自带的“2026-10-16，”发生日期同样不参与查重
    .replace(/\s+/g, '')                    // 去所有空白
    .replace(/[，。！？、,.!?；;：:~～\-—…]+$/u, '') // 去末尾标点
    .toLowerCase();
}

// 给记忆加上"什么时候"的时间标签，让角色聊到旧记忆时知道是哪天的事(用户报：角色不知道记忆的时间)。
// 一二七批：由 `[2026/7/10]` 改成人话相对时间（"前天晚上/3天前/6月28日"）——模型对"前天晚上"远比对
// 纯日期敏感，治"把几天前晚上的记忆当成现在正在发生"（0713用户实锤）。指纹去重会剥开头方括号，不受影响。
export function memWithDate(content: string, created_at?: string): string {
  if (!created_at) return content;
  const d = new Date(created_at);
  if (isNaN(d.getTime())) return content;
  return `[${relTimeLabel(d)}] ${content}`;
}
function relTimeLabel(d: Date): string {
  // 与服务器relTimeLabel统一按台北UTC+8；英国/欧洲设备在台北日界附近也不会把同一件事一边叫今天、一边叫昨天。
  const TZ = 8 * 3600 * 1000;
  const nowMs = Date.now();
  const dayOf = (ms: number) => Math.floor((ms + TZ) / 86400000);
  const days = dayOf(nowMs) - dayOf(d.getTime());
  const shifted = new Date(d.getTime() + TZ);
  const h = shifted.getUTCHours();
  const seg = h < 5 ? '凌晨' : h < 11 ? '早上' : h < 13 ? '中午' : h < 18 ? '下午' : '晚上';
  if (days <= 0) return `今天${seg}`;
  if (days === 1) return `昨天${seg}`;
  if (days === 2) return `前天${seg}`;
  if (days <= 10) return `${days}天前`;
  if (days <= 15) return '两周前左右';
  const ymd = `${shifted.getUTCMonth() + 1}月${shifted.getUTCDate()}日`;
  const nowShifted = new Date(nowMs + TZ);
  return shifted.getUTCFullYear() === nowShifted.getUTCFullYear() ? ymd : `${shifted.getUTCFullYear()}年${ymd}`;
}

/**
 * 一一五二批·对局开局回读（统一记忆读取侧）：三桌游（跑团/平行时空/游戏卡）开局时，给每个参演角色
 * 一次性回读它最近的几条游戏记忆（正是各对局收场时写侧留下的摘要/里程碑）——让"上次一起玩过什么"
 * 能被TA自然提起，堵住"游戏只写记忆、从不读记忆"的读取侧孤岛（速查③统一记忆纪律）。
 * 纪律：零LLM零嵌入（直查库）、每角色一条有界查询、2.5秒闸失败=空（开局绝不因此卡住/失败）；
 * 调用方在 begin 一次性冻结结果进 state+存档，整局 system 字节稳定，resume 从存档原样还原不重取——
 * 绝不逐轮查询，也绝不把结果做成每轮变化的动态尾。
 */
export async function fetchGameEchoes(aiIds: string[], perRole = 2): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ids = [...new Set(aiIds.map(String).filter(Boolean))];
  if (!ids.length) return out;
  await Promise.all(ids.map(async (aiId) => {
    try {
      const { data } = await supabase.from('companion_memory')
        .select('content, created_at')
        .eq('ai_id', aiId).eq('archived', false).eq('category', 'companion_game')
        .order('created_at', { ascending: false }).limit(Math.max(1, Math.min(3, perRole)))
        .abortSignal(AbortSignal.timeout(2500));
      const lines = ((data as any[]) || [])
        // 里程碑正文自带 [2026/8/12] 日期头，剥掉换成统一的人话相对时间，免得双日期标签
        .map((m) => memWithDate(String(m.content || '').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 120), m.created_at))
        .filter(Boolean);
      if (lines.length) out[aiId] = lines.join('；').slice(0, 300);
    } catch { /* 回读失败=这局不带往局回忆，开局照常 */ }
  }));
  return out;
}

/**
 * 游戏卡同行角色的当轮长期记忆召回。与正常聊天共用 companion_memory 真相源和同一检索器，
 * 但不调用语义筛选模型/系统AI：名字、事实与普通关键词直接命中，2.8秒总闸失败就只少这一块背景。
 * 结果挂当轮 user 尾，不进 system；因此能随本轮话题变化，又不会破坏整局稳定前缀。
 */
export async function fetchGameRoleMemoryContexts(aiIds: string[], query: string, maxChars = 1600): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ids = [...new Set(aiIds.map(String).filter(Boolean))];
  const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 900);
  if (!ids.length || !q) return out;
  const deadlineAt = Date.now() + 2800;
  const app = useAppStore.getState();
  await Promise.all(ids.map(async (aiId) => {
    try {
      const lines = await retrieveRelevantMemories(aiId, q, new Set<string>(), {
        graphRecall: app.memoryGraphRecall,
        episodic: app.memoryEpisodes,
        deadlineAt,
      });
      // 按检索排名整条取舍，不截半条；排名第一的一条必定在内。
      const text = packWholeRecallLines(lines.slice(0, 6).map((line) => String(line)), maxChars).join('\n');
      if (text) out[aiId] = text;
    } catch { /* 动态回忆拿不到不阻塞本轮游戏 */ }
  }));
  return out;
}

/** 取高重要度"核心"记忆(给稳定前缀 L1)。返回内容字符串数组(带日期标签)。 */
export async function fetchCoreMemories(aiId: string, minImportance: number, limit: number): Promise<string[]> {
  try {
    const { fetchStableCoreV2 } = await import('./memoryV2');
    const v2 = await fetchStableCoreV2(aiId, limit);
    if (v2 && v2.length) return v2.map((m) => memWithDate(String(m.content), m.event_at || m.created_at));
  } catch { /* V2未部署/不可用 → 原有旧库兜底 */ }
  const data = await adapter.fetchCore(aiId, minImportance, limit).catch(() => []);
  return data.filter((m: any) => m.content).map((m: any) => memWithDate(String(m.content), m.created_at));
}

/**
 * 稳定system专用的核心读取：保留“V2是否真的可用”这层状态，不把一次V2失败后读到的legacy
 * 误当成正常版本切换。调用方据此可在App重载时沿用最后一份成功V2快照，避免systemHash假变化。
 * 返回原始正文+绝对时间，稳定日期格式与确定性排序由stablePromptPolicy统一处理。
 */
export async function fetchStableCoreForPrompt(aiId: string, minImportance: number, limit: number): Promise<StableCoreLoad> {
  let v2Available = false;
  try {
    const { fetchStableCoreV2 } = await import('./memoryV2');
    const v2 = await fetchStableCoreV2(aiId, limit);
    if (v2 !== null) {
      v2Available = true;
      if (v2.length) {
        return {
          source: 'v2',
          v2Available: true,
          records: v2.map((item) => ({
            content: String(item.content || ''),
            at: String(item.event_at || item.created_at || ''),
            sourceKind: String(item.source_kind || ''),
            sourceRef: String(item.source_ref || ''),
            category: String(item.legacy_category || ''),
            derivedKind: String(item.derived_kind || ''),
          })),
        };
      }
    }
  } catch { /* 下面尝试旧库；调用方会判断是否只是临时fallback */ }

  try {
    const legacy = await adapter.fetchCore(aiId, minImportance, limit);
    return {
      source: 'legacy',
      v2Available,
      records: legacy.filter((item: any) => item?.content).map((item: any) => ({
        content: String(item.content),
        at: String(item.created_at || ''),
        sourceRef: String(item.source_id || ''),
        category: String(item.category || ''),
      })),
    };
  } catch {
    return v2Available
      ? { source: 'v2', v2Available: true, records: [] }
      : { source: 'unavailable', v2Available: false, records: [] };
  }
}

const MEM_REF_RE = /记得|想起|上次|上回|之前|那天|那次|还记得|说过|聊过|提过|昨天|前.?天|以前|当时|那个|你忘|我们/;
/** 一六二〇批b：供注入层与检索层对齐「这句在追忆过去」的判定口径（检索层 refersPast 同源正则）。 */
export function refersPastMemory(text: string): boolean {
  const value = String(text || '');
  return MEM_REF_RE.test(value) || isDirectMemoryDetailQuestion(value);
}
const MEMORY_DETAIL_RE = /具体|细节|原话|详细|怎么说的|说了什么|什么时候说|哪一天|完整|展开讲|前后经过|是什么|是谁|指什么|什么意思|怎么来的|怎么回事|什么东西|哪一个/;
const UNFINISHED_RE = /还没|没有完成|待办|要做|答应|约好|之后|以后|下次|别忘|记得要|想要|计划|愿望|欠/;
// 1017 B12·D-2：这些类别的记忆（人、关系、承诺、偏好）不该一个月后就在检索打分里“归零”。
// 名单只增不减；只影响动态层（L4）检索打分，不碰 system 核心 12 条选取（memoryV2.fetchStableCoreV2）。
const DURABLE_RECENCY_CATEGORIES = new Set(['relationship', 'promise', '人物档案', 'preference']);
// 1017 B12·D-3 返工：名字短查询要启用名次融合，候选里必须有一条“人物类”记忆含该完整名字。
const PERSON_EVIDENCE_CATEGORIES = new Set(['relationship', '人物档案']);
function textBigrams(s: string): string[] {
  const t = s.replace(/\s+/g, '');
  const g: string[] = [];
  for (let i = 0; i < t.length - 1; i++) g.push(t.slice(i, i + 2));
  return [...new Set(g)];
}

/**
 * 检索（关键词命中线）+ 浮现（保底线）双线，排除已在 L1 核心里的(去重)。
 * ① 检索线：关键词重叠 + 重要度 + 新近 打分；提到过去("记得/上次…")多带几条。
 * ② 浮现线(新增，治"换新窗口就失忆")：**不管这句话有没有关键词命中，都保底带上几条"最近+最重要"的记忆**，
 *    保证跨话题/跨窗口的连续性——不会因为这句没撞上关键词就一条记忆都不给、让模型显得失忆。
 * recency 权重即"成长衰减曲线"——越老相关度越低。都放 L4(最后一条 user 末尾)，不破坏前缀缓存。
 */
/** Selected source facts only. This is not a receipt or permission to omit text. */
export interface AmbientMemorySource {
  namespace: 'role-memory:legacy-id';
  roleId: string;
  rowId: string;
  sourceRef: string;
  sourceHash: string;
  renderHash: string;
  chars: number;
}

export interface RetrieveOpts {
  // Identifies only the selected no-topic fallback after final formatting.
  // The sender, not retrieval cooldown, owns its actual-delivery reuse.
  onAmbientBaseline?: (lines: string[], sources: AmbientMemorySource[]) => void;
  // Optional caller-owned commit. Preparation may lose its deadline/cancellation
  // race; only the selected result may consume recall cooldowns or reinforcement.
  deferCommit?: (effect: () => void | Promise<void>) => void;
  // 语义检索(哨兵)：给一批候选记忆文本+用户这句话，用 LLM 挑出语义相关的下标(最多6，按相关度)。返回 null=不可用/放弃，退回关键词线。
  rerank?: (candidates: string[], userText: string, signal?: AbortSignal) => Promise<number[] | null>;
  // 向量候选(全角色 pgvector·可选)：调用方先把 query 嵌入+跑 match_role_memory 拿到的语义命中，合并进候选池一起打分。
  vectorPool?:
    | { id?: any; content: string; importance?: number; created_at?: string; similarity?: number }[]
    | Promise<{ id?: any; content: string; importance?: number; created_at?: string; similarity?: number }[]>
    | ((signal: AbortSignal) => Promise<{ id?: any; content: string; importance?: number; created_at?: string; similarity?: number }[]>);
  // 图扩散召回(opt-in)：想起一条时，把同一段经历(同 source_id / 时间相近)的邻居也带出来，记忆更"立体"。
  graphRecall?: boolean;
  // 情节化记忆(opt-in·Memory Constellations)：把召回到的、属于同一段经历(同 source_id)的零散记忆
  // 合成"一件事"讲给模型(那阵子：A；B；C)，而不是零碎几条 bullet。只改呈现、不改选取，纯软策略。
  episodic?: boolean;
  preserveWholeEntries?: boolean; // 用户日常字符预算：以完整原件装入，不先按情节化上限切断正文
  // 调用方的整轮硬截止（绝对毫秒时间）。候选数据库层先保住，向量/生命周期/语义/图按剩余时间锦上添花；
  // 任何后层超时都必须退回已经拿到的候选，不能让外层7秒闸把整块记忆清空。
  deadlineAt?: number;
  // 显式追忆时的私有冷包点查；测试可注入零网络桩，生产缺省走同源受钥保护端点。
  coldRecall?: (aiId: string, terms: string[], sourceRefs: string[], signal?: AbortSignal) => Promise<ArchivedRecallCandidate[]>;
  // 一〇一六批·角色主动查记忆：呈现前把带 id 的最终命中交给调用方（用于“读原话=编号”）。只读不改选取。
  onRows?: (rows: { id?: unknown; content: string; created_at?: string; source_id?: string }[]) => void;
}

async function fetchColdRecallCandidates(
  aiId: string,
  terms: string[],
  sourceRefs: string[],
  signal?: AbortSignal,
): Promise<ArchivedRecallCandidate[]> {
  try {
    const response = await fetch('/api/memory-cold/recall', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal,
      body: JSON.stringify({ aiId, terms: terms.slice(0, 16), sourceRefs: sourceRefs.slice(0, 8) }),
    });
    const result = response.ok ? await response.json() : null;
    return (Array.isArray(result?.rows) ? result.rows : []).map((row: any): ArchivedRecallCandidate => ({
      content: String(row.content || ''), importance: Number(row.importance || 0), eventAt: row.created_at,
      legacyId: row.id, sourceRef: row.source_id, category: row.category,
      derivedKind: 'original', status: 'archived',
    })).filter((row: ArchivedRecallCandidate) => row.content && !isMemoryRetrievalState(row.content));
  } catch { return []; }
}

async function withinRecallBudget<T>(
  task: PromiseLike<T> | ((signal: AbortSignal) => PromiseLike<T>),
  fallback: T,
  deadlineAt: number | undefined,
  reserveMs: number,
  capMs: number,
): Promise<T> {
  if (!deadlineAt) {
    const controller = new AbortController();
    return await (typeof task === 'function' ? task(controller.signal) : task);
  }
  const waitMs = Math.min(capMs, deadlineAt - Date.now() - reserveMs);
  const controller = new AbortController();
  if (waitMs < 40) { controller.abort(); return fallback; }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const promise = Promise.resolve(typeof task === 'function' ? task(controller.signal) : task);
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => {
          controller.abort('recall-budget-expired');
          resolve(fallback);
        }, waitMs);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ===== 浮现线冷却（借鉴 Ombre gateway_state 的 recall cooldown）=====
// 问题：浮现线"保底带最近+最重要"每轮都带同几条 → 某件旧的高重要度小事(如某个游戏)被反复提起、聊天像卡带。
// 解法：某条记忆被"浮现线"带出去后，进冷却，SURFACE_COOLDOWN_MS 内不再由浮现线重复带。
// 只冷却"浮现线"(没关键词命中、纯保底那几条)；用户这句话真命中关键词/语义的照常带(想聊就聊得到)。
const SURFACE_COOLDOWN_MS = 25 * 60 * 1000; // 25 分钟内不重复浮现同一条
const surfaceCooldown = new Map<string, Map<string, number>>(); // aiId -> (记忆内容 -> 上次浮现时间戳)
function cooldownMap(aiId: string): Map<string, number> {
  let m = surfaceCooldown.get(aiId);
  if (!m) { m = new Map(); surfaceCooldown.set(aiId, m); }
  // 顺手清理过期项，别让 map 无限涨
  const cutoff = Date.now() - SURFACE_COOLDOWN_MS;
  for (const [k, t] of m) if (t < cutoff) m.delete(k);
  return m;
}
// 记忆体检(第九十九批)专用：体检要连跑10次真检索，浮现线会把一批记忆打进25分钟冷却、
// 影响体检后正常聊天的浮现节奏。跑之前拍个快照、跑完恢复——体检对聊天零副作用。
export function surfaceCooldownSnapshot(aiId: string): Map<string, number> {
  return new Map(cooldownMap(aiId));
}
export function surfaceCooldownRestore(aiId: string, snap: Map<string, number>): void {
  surfaceCooldown.set(aiId, snap);
}

/** 五二六批：服务器已删掉消息派生记忆后，立即丢弃本标签页的召回/指纹/浮现缓存。 */
export function invalidateMemoryReadCaches(rawAiIds: string[]): void {
  for (const aiId of [...new Set((rawAiIds || []).map(String).filter(Boolean))]) {
    priorityPoolCache.delete(aiId);
    fpCache.delete(aiId);
    surfaceCooldown.delete(aiId);
  }
}

/**
 * 新鲜度浮现线（策略 M-A·方案①）——给"name开了 Ombre 召回"这一路补新鲜度。
 * 背景：Ombre 只存迁入的老快照，且它自带准入闸门/脱水/衰减(是套完整引擎)，我们**不**写穿透。
 *   但name新记忆只写 Supabase，开着 Ombre 时 retrieveDynamicMemory 又整段跳过 Supabase 检索 →
 *   会对"迁移之后发生的事"失忆(M-A 硬洞)。这条只从写侧 Supabase 捞"最近+重要"几条补上，
 *   排除 ①L1 核心(coreSet) ②Ombre 这轮已给的(exclude，按指纹去重)，并走同一套浮现线冷却防每轮重复。
 *   纯读侧补齐：不碰 Ombre、不双处理、不改任何折叠/去重/写回。
 * 注意：主记忆库固定为 Supabase；name开 Ombre 时只在聊天召回层额外使用 Ombre。
 */
export async function retrieveFreshBaseline(aiId: string, coreSet: Set<string>, exclude: string[], limit = 4): Promise<string[]> {
  const pool = await adapter.fetchPool(aiId, 40).catch(() => []);
  if (!pool.length) return [];
  const excludeFp = new Set<string>();
  for (const c of exclude) { const fp = memFingerprint(String(c || '')); if (fp) excludeFp.add(fp); }
  const cd = cooldownMap(aiId);
  const now = Date.now();
  const notCold = (c: string) => { const t = cd.get(c); return !t || now - t > SURFACE_COOLDOWN_MS; };
  const scored = (pool as any[])
    .map((m) => ({ c: String(m.content || ''), created_at: m.created_at, imp: (m.importance || 0) / 10, id: m.id }))
    .filter((x) => x.c && notCold(x.c))
    .filter((x) => !coreSet.has(x.c) && !coreSet.has(memWithDate(x.c, x.created_at)))
    .filter((x) => { const fp = memFingerprint(x.c); return !fp || !excludeFp.has(fp); })
    .map((x) => {
      let ageDays = x.created_at ? (now - new Date(x.created_at).getTime()) / 86400000 : 15;
      if (isNaN(ageDays)) ageDays = 15;
      const recency = Math.max(0, 1 - ageDays / 30);
      return { ...x, score: recency * 0.7 + x.imp * 0.3 };
    })
    .sort((a, b) => b.score - a.score);
  const seenFp = new Set<string>();
  const picks: typeof scored = [];
  for (const x of scored) {
    if (picks.length >= limit) break;
    const fp = memFingerprint(x.c);
    if (fp && seenFp.has(fp)) continue;
    if (fp) seenFp.add(fp);
    picks.push(x);
  }
  for (const x of picks) cd.set(x.c, now); // 进冷却，下轮先让别的浮现
  // Ombre召回开启时，这批Supabase新鲜记忆也是一次真实“想起”。补记激活次数，
  // 让V2生命周期/重新唤醒与普通Supabase召回保持一致；只是轻量数据库RPC，不调用任何模型。
  const pickedIds = picks.map((x) => x.id).filter((id) => id !== undefined && id !== null);
  if (pickedIds.length) await adapter.reinforce(aiId, pickedIds).catch(() => { /* 辅助落账失败不影响聊天 */ });
  return picks.map((x) => memWithDate(x.c, x.created_at));
}

async function fetchOriginalsByClue(
  aiId: string,
  terms: string[],
  limit = 48,
  statuses: Array<'active' | 'archived'> = ['active', 'archived'],
  signal?: AbortSignal,
): Promise<ArchivedRecallCandidate[]> {
  if (!terms.length || !statuses.length) return [];
  const safe = terms.map((term) => term.replace(/[%_*,()]/g, '').trim()).filter(Boolean).slice(0, 8);
  if (!safe.length) return [];
  const orFilter = safe.map((term) => `content.ilike.%${term}%`).join(',');
  try {
    const select = 'legacy_id,content,importance,event_at,source_ref,source_kind,derived_kind,legacy_category,status,cognitive_type,consolidation_stage,open_loop';
    const cap = Math.max(8, Math.min(80, limit));
    const [direct, synthesized] = await Promise.all([
      supabase.from('memory_items_v2')
        .select(select).eq('ai_id', aiId).in('status', statuses)
        .in('derived_kind', DIRECT_DERIVED_KINDS).or(orFilter)
        .order('importance', { ascending: false }).order('event_at', { ascending: false })
        .limit(cap).abortSignal(recallRequestSignal(signal)),
      supabase.from('memory_items_v2')
        .select(select).eq('ai_id', aiId).in('status', statuses).eq('derived_kind', 'folded')
        .in('consolidation_stage', SYNTHESIS_STAGES).gte('importance', 6).or(orFilter)
        .order('importance', { ascending: false }).order('retention_score', { ascending: false })
        .order('event_at', { ascending: false }).limit(Math.min(24, cap))
        .abortSignal(recallRequestSignal(signal)),
    ]);
    if (!direct.error || !synthesized.error) {
      const rows = [
        ...(direct.error ? [] : ((direct.data as any[]) || [])),
        ...(synthesized.error ? [] : ((synthesized.data as any[]) || [])),
      ];
      return rows.map((row): ArchivedRecallCandidate => ({
        content: String(row.content || ''),
        importance: Number(row.importance || 0),
        eventAt: row.event_at,
        legacyId: row.legacy_id,
        sourceRef: row.source_ref,
        sourceKind: row.source_kind,
        category: row.legacy_category,
        derivedKind: row.derived_kind,
        cognitiveType: row.cognitive_type,
        consolidationStage: row.consolidation_stage,
        openLoop: !!row.open_loop,
        status: row.status === 'archived' ? 'archived' : 'active',
      })).filter((row) => row.content);
    }
  } catch { /* V2不可用时退旧表原件，不让聊天断 */ }
  try {
    let query = supabase.from('companion_memory')
      .select('id,content,importance,created_at,source_id,category,archived')
      .eq('ai_id', aiId).or(orFilter);
    if (statuses.length === 1) query = query.eq('archived', statuses[0] === 'archived');
    const { data } = await query
      .order('importance', { ascending: false }).order('created_at', { ascending: false })
      .limit(Math.max(8, Math.min(80, limit))).abortSignal(recallRequestSignal(signal));
    return ((data as any[]) || [])
      .filter((row) => !/^(?:(?:fold|srvfold|age|lightfold):|coldfold-l\d+:)/.test(String(row.source_id || '')))
      .filter((row) => !['折叠摘要', '核心折叠', '老化沉淀', '归拢'].includes(String(row.category || '')))
      .map((row): ArchivedRecallCandidate => ({
        content: String(row.content || ''),
        importance: Number(row.importance || 0),
        eventAt: row.created_at,
        legacyId: row.id,
        sourceRef: row.source_id,
        category: row.category,
        status: row.archived ? 'archived' : 'active',
      })).filter((row) => row.content);
  } catch { return []; }
}

async function fetchArchivedOriginalsByClue(
  aiId: string,
  terms: string[],
  limit = 48,
): Promise<ArchivedRecallCandidate[]> {
  return fetchOriginalsByClue(aiId, terms, limit, ['archived']);
}

/**
 * 显式追问过去时，给长期记忆再加一条“用户原话保险线”。
 * memory_events 是已存在的共同时间线；这里只查 actor_role=user，绝不把角色自己曾经
 * “没想起来”的回复当事实。查询与其它候选并行，最终仍竞争同一个 MAX_TOTAL=6。
 */
async function fetchUserMessageEventsByClue(
  aiId: string,
  terms: string[],
  limit = 24,
  signal?: AbortSignal,
): Promise<ArchivedRecallCandidate[]> {
  const safe = terms.map((term) => term.replace(/[%_*,()]/g, '').trim()).filter(Boolean).slice(0, 8);
  if (!safe.length) return [];
  const orFilter = safe.map((term) => `summary.ilike.%${term}%`).join(',');
  try {
    const { data, error } = await supabase.from('memory_events')
      .select('summary,event_at,source_ref,source_kind,actor_role')
      .eq('ai_id', aiId)
      .eq('actor_role', 'user')
      .in('source_kind', ['chat_message', 'group_message'])
      .or(orFilter)
      .order('event_at', { ascending: false })
      .limit(Math.max(4, Math.min(32, limit)))
      .abortSignal(recallRequestSignal(signal));
    if (error) return [];
    return ((data as any[]) || []).map((row): ArchivedRecallCandidate => ({
      content: String(row.summary || ''),
      importance: 5,
      eventAt: row.event_at,
      legacyId: null,
      sourceRef: row.source_ref,
      sourceKind: row.source_kind,
      actorRole: 'user',
      category: '原话',
      derivedKind: 'original',
      status: 'active',
    })).filter((row) => row.content
      && !isMemoryRetrievalState(row.content)
      && !isMemoryRecallQuestion(row.content));
  } catch {
    return [];
  }
}

/**
 * 给 Ombre 成功分支补同一座 Supabase 归档原件。
 * 旧原件仍按“明确追问过去 + 有真实线索”双闸工作，最多3条，不扫全库、不调用模型。
 */
export async function retrieveArchivedRecallMemories(aiId: string, userText: string, limit = 3): Promise<string[]> {
  const text = String(userText || '');
  if (!MEM_REF_RE.test(text)) return [];
  const terms = archiveRecallTerms(text);
  if (!terms.length) return [];
  const raw = await fetchArchivedOriginalsByClue(aiId, terms);
  return pickArchivedRecallCandidates(raw, terms, Math.max(1, Math.min(3, limit)))
    .map((row) => memWithDate(row.content, row.eventAt));
}

export async function retrieveRelevantMemories(aiId: string, userText: string, coreSet: Set<string>, opts?: RetrieveOpts): Promise<string[]> {
  const retrievalAdapter = adapter;
  // Preserve read-after-write semantics inside this retrieval without letting an
  // unselected result consume the shared cooldown used by another request.
  const stagedCooldown = new Map<string, number>();
  const readRecallCooldown = () => opts?.deferCommit
    ? new Map([...cooldownMap(aiId), ...stagedCooldown])
    : cooldownMap(aiId);
  const text = (userText || '').trim();
  const answerEvidenceRequested = isRecallAnswerEvidenceRequest(text);
  const refersPast = refersPastMemory(text);
  const archivedTerms = refersPast ? archiveRecallTerms(text) : [];
  // “海港书店呢？”这类裸名字短问句没有“记得/以前”，但冷库目录若真有同名证据仍应能点查；
  // 只扩冷目录的零模型有界查询，不让无命中短问句冒充已经记得，也不改变普通在线池打分。
  const coldExplicitTerms = (refersPast || isMemoryRecallQuestion(text)) ? archiveRecallTerms(text) : [];
  // 明确追问旧事时，只用提纯后的“名字/事情”做字面重合，不能让“哥哥、记得、吗”等问句框架
  // 稀释主题分。普通聊天仍沿用整句 bigram，旧行为不变。
  // 1017 B12 返工：bigram 统一小写（“ALICE?”与正文 Alice 同等）；中文无大小写，不受影响。
  const grams = [...new Set((refersPast && archivedTerms.length ? archivedTerms : [text]).flatMap(textBigrams).map((g) => g.toLowerCase()))];
  const recallCheckOnly = refersPast && archivedTerms.length > 0 && !MEMORY_DETAIL_RE.test(text);
  // 三七六批·浮现线触达归档高重要度（三六九批拍板剩余半项）：以前只有明确追问过去("记得/以前…")
  // 才摸得到归档池；现在普通话题若真命中归档里的高重要度旧事(imp>=6)也允许最多2条回响。
  // 三重门控防"老提旧事"回潮：①必须提取到≥2字真实话题词(虚词/框架词已被 GENERIC_TERM 滤掉)
  // ②只认 imp>=6 ③命中分数线 >=1.6(至少一个≥2字词实命中，算上重要度加成才过线)远高于追问路(0.5)，
  // 没实词命中= -Infinity 摸不到；回响条目同走浮现冷却，话题持续时不会每轮重复。
  // 取词偏向2~4字短实词：archiveRecallTerms 默认排序偏长片段(为追问句设计)，普通聊天句里
  // 真话题词(如"钢琴")会被整句长片段挤出查询名额，这里改为短词优先、最多12个（查询层另有8个上限）。
  const echoTerms = !refersPast
    ? archiveRecallTerms(text, 24).filter((t) => t.length >= 2 && t.length <= 4)
        .sort((a, b) => a.length - b.length).slice(0, 12)
    : [];
  // 三九七批·检索盲窗根治：最近80条 + 分赛道优先候选（显式高重要度/稳定认识/未完成事项）。
  // 旧“importance>=4总榜前40”在name现库758条重要记忆中只覆盖5.28%，同分还会被自动规则垄断；
  // 新桶宽取后只在本地打分并8分钟缓存，最终仍只注入6条，不增加Claude调用或动态尾巴token。
  // 三九二批的“旧活跃原件线”继续保留：
  // 以前线索路只查 archived，导致 importance<4 且早于最近80条的旧 active 记忆永久进不了候选池。
  // 现在同一次线索查询同时查 active/archived，再分流：active 走正常相关度竞争，archived 保持原门控。
  // 不增加数据库请求、不调用模型，最终仍与其它动态记忆共同竞争 MAX_TOTAL=6。
  const clueTerms = archivedTerms.length ? archivedTerms : echoTerms;
  // 向量嵌入以前在调用方先串行等完（最慢可6秒），再开始数据库三桶；外层7秒总闸一到，
  // 私聊/群聊会把整个 dyn 降级为空。让向量与数据库并行，慢向量不再吃掉关键词记忆的全部时间。
  const candidateDeadline = opts?.deadlineAt;
  const [recentPool, impPool, clueRaw, userEventRaw, coldClueRaw, resolvedVectorPool] = await Promise.all([
    withinRecallBudget((signal) => retrievalAdapter.fetchPool(aiId, 80, signal).catch(() => []), [], candidateDeadline, 1000, 5000),
    retrievalAdapter.fetchPriorityPool || retrievalAdapter.fetchImportantPool
      ? withinRecallBudget(async (signal) => {
          const balanced = retrievalAdapter.fetchPriorityPool
            ? await retrievalAdapter.fetchPriorityPool(aiId, 260, signal).catch(() => [])
            : [];
          if (balanced.length) return balanced;
          return retrievalAdapter.fetchImportantPool
            ? retrievalAdapter.fetchImportantPool(aiId, 40, signal).catch(() => [])
            : [];
        }, [], candidateDeadline, 1000, 5000)
      : Promise.resolve([]),
    clueTerms.length
      ? withinRecallBudget((signal) => fetchOriginalsByClue(aiId, clueTerms, refersPast ? 64 : 40, ['active', 'archived'], signal).catch(() => []), [], candidateDeadline, 1000, 5000)
      : Promise.resolve([]),
    refersPast && archivedTerms.length
      ? withinRecallBudget((signal) => fetchUserMessageEventsByClue(aiId, archivedTerms, 24, signal).catch(() => []), [], candidateDeadline, 850, 3000)
      : Promise.resolve([]),
    coldExplicitTerms.length
      ? withinRecallBudget(
          (signal) => (opts?.coldRecall || fetchColdRecallCandidates)(aiId, coldExplicitTerms, [], signal).catch(() => []),
          [], candidateDeadline, 850, 1200,
        )
      : Promise.resolve([]),
    withinRecallBudget((signal) => Promise.resolve(
      typeof opts?.vectorPool === 'function' ? opts.vectorPool(signal) : (opts?.vectorPool || []),
    ).catch(() => []), [], candidateDeadline, 1000, 5000),
  ]);
  const activeCluePicks = pickArchivedRecallCandidates(
    (clueRaw as ArchivedRecallCandidate[]).filter((r) => r.status === 'active'),
    clueTerms,
    24,
  );
  const userEventPicks = pickArchivedRecallCandidates(
    userEventRaw as ArchivedRecallCandidate[],
    archivedTerms,
    recallCheckOnly ? 2 : 3,
  );
  const archivedRaw = [
    ...(clueRaw as ArchivedRecallCandidate[]).filter((r) => r.status === 'archived'),
    ...(coldClueRaw as ArchivedRecallCandidate[]),
  ];
  let archivedPicks: ArchivedRecallCandidate[];
  if (refersPast) {
    archivedPicks = pickArchivedRecallCandidates(archivedRaw, archivedTerms, 3);
  } else {
    const echoCd = readRecallCooldown();
    const echoNow = Date.now();
    archivedPicks = pickArchivedRecallCandidates(
      (archivedRaw as ArchivedRecallCandidate[]).filter((r) => Number(r.importance || 0) >= 6),
      echoTerms, 2,
    ).filter((r) => archivedRecallScore(r, echoTerms) >= 1.6)
      .filter((r) => { const t = echoCd.get(r.content); return !t || echoNow - t > SURFACE_COOLDOWN_MS; });
    if (opts?.deferCommit) for (const r of archivedPicks) stagedCooldown.set(r.content, echoNow);
    const commitEcho = () => {
      const echoCd = cooldownMap(aiId);
      for (const r of archivedPicks) echoCd.set(r.content, echoNow);
    };
    if (opts?.deferCommit) opts.deferCommit(commitEcho);
    else commitEcho(); // 回响也进浮现冷却，防话题持续时每轮重复
  }
  const pool: any[] = activeCluePicks.map((m) => ({
    id: m.legacyId ?? undefined,
    content: m.content,
    importance: Number(m.importance || 0),
    created_at: m.eventAt,
    source_id: m.sourceRef,
    source_kind: m.sourceKind,
    category: m.category,
    derived_kind: m.derivedKind,
    cognitive_type: m.cognitiveType,
    consolidation_stage: m.consolidationStage,
    open_loop: m.openLoop,
    actor_role: m.actorRole,
  }));
  for (const m of userEventPicks) {
    pool.unshift({
      content: m.content,
      importance: Number(m.importance || 5),
      created_at: m.eventAt,
      source_id: m.sourceRef,
      source_kind: m.sourceKind,
      actor_role: 'user',
      category: m.category,
      derived_kind: m.derivedKind,
      raw_user_event: true,
    });
  }
  const poolIds = new Set(pool.map((m: any) => m?.id).filter((x: any) => x != null));
  for (const m of [...recentPool, ...impPool] as any[]) {
    if (m?.id != null && poolIds.has(m.id)) continue;
    pool.push(m);
    if (m?.id != null) poolIds.add(m.id);
  }
  // 合并向量候选(全角色 pgvector)：同一正文若同时在分赛道池和向量池里，保留两边字段——
  // 旧代码“向量优先整行覆盖”会丢掉 source/lifecycle，等于刚拿到的来源可信度又被抹掉。
  const vpool = resolvedVectorPool.map((v: any) => ({ id: v.id, content: v.content, importance: v.importance ?? 5, created_at: v.created_at, similarity: v.similarity ?? 0 }));
  // Track provenance before the existing same-content merge overwrites fields.
  // Missing, mixed or vector-only identities remain full-text/unknown downstream.
  // Request-local facts never change ranking, seats, cooldowns or returned bytes.
  const ambientOrigins = new Map<string, { rowId: string; sourceRef: string } | null>();
  const vectorRows = new Set(vpool);
  const merged: any[] = [];
  const mergedByContent = new Map<string, any>();
  for (const m of [...pool, ...vpool]) {
    const c = String(m?.content || '');
    if (!c) continue;
    if (opts?.onAmbientBaseline) {
      const rowId = (typeof m.id === 'number' && Number.isSafeInteger(m.id) && m.id > 0)
        || (typeof m.id === 'string' && /^[1-9]\d{0,19}$/.test(m.id)) ? String(m.id) : '';
      const sourceRef = typeof m.source_id === 'string' ? m.source_id : '';
      const known = retrievalAdapter === supabaseAdapter && !vectorRows.has(m) && !!rowId;
      const prior = ambientOrigins.get(c);
      if (!known || (ambientOrigins.has(c) && (!prior || prior.rowId !== rowId || prior.sourceRef !== sourceRef))) {
        ambientOrigins.set(c, null);
      } else if (!ambientOrigins.has(c)) ambientOrigins.set(c, { rowId, sourceRef });
    }
    const existing = mergedByContent.get(c);
    if (existing) {
      const similarity = Math.max(Number(existing.similarity || 0), Number(m.similarity || 0));
      for (const [key, value] of Object.entries(m)) {
        // RPC向量行常不带created_at/source/lifecycle；undefined不能反过来抹掉分赛道池已经拿到的元数据。
        if (value !== undefined && key !== 'similarity') existing[key] = value;
      }
      existing.similarity = similarity;
    }
    else {
      const copy = { ...m };
      mergedByContent.set(c, copy);
      merged.push(copy);
    }
  }
  if (!merged.length && !archivedPicks.length) return [];
  // V2.1 认知层只给现有候选补“留存/可访问/生命周期”小字段，不另取正文、不扩大注入。
  // 沉睡记忆不会作为无缘由的近期保底反复冒泡，但用户真的说到相关线索时仍可被关键词/向量重新唤醒。
  const lifecycleByLegacy = new Map<string, any>();
  try {
    // 分赛道池本身已经带这些小字段，先直接复用；只给近期/向量等缺字段候选补查。
    for (const m of merged) {
      if (m?.id === undefined || m?.id === null || m?.retention_score === undefined) continue;
      lifecycleByLegacy.set(String(m.id), m);
    }
    const legacyIds = [...new Set(merged.map((m: any) => m?.id)
      .filter((id: any) => id !== undefined && id !== null && !lifecycleByLegacy.has(String(id))))];
    if (legacyIds.length) {
      const lifeResult = await withinRecallBudget((signal) => supabase.from('memory_items_v2')
        .select('legacy_id,cognitive_type,consolidation_stage,retention_score,access_score,activation_count,rehearsal_count,evidence_count,novelty_score,open_loop')
        .eq('ai_id', aiId).eq('status', 'active').in('legacy_id', legacyIds as any).abortSignal(signal),
      { data: null } as any, opts?.deadlineAt, 650, 700);
      const data = lifeResult?.data;
      for (const row of (data as any[]) || []) lifecycleByLegacy.set(String(row.legacy_id), row);
    }
  } catch { /* 0016未部署时保持原召回 */ }
  const now = Date.now();
  const scoredAll = merged
    .filter((m: any) => {
      if (!m.content) return false;
      const raw = String(m.content);
      return !isMemoryRetrievalState(raw)
        && !coreSet.has(raw)
        && !coreSet.has(memWithDate(raw, m.created_at));
    })
    .map((m: any) => {
      const c = String(m.content);
      const life = lifecycleByLegacy.get(String(m.id)) || null;
      let hits = 0;
      const lc = c.toLowerCase();
      for (const g of grams) if (lc.includes(g)) hits++;
      const overlap = grams.length ? hits / grams.length : 0;
      // “你还记得 X 吗”是用户主动点名，不该与普通近期浮现同权竞争。复用归档线已经验证过的
      // 主题词评分，给现役摘要/原件同样的明确命中信号；只在明确追问过去时生效。
      const topicScore = refersPast
        ? archivedRecallScore({ content: c, importance: m.importance, eventAt: m.created_at }, archivedTerms)
        : -Infinity;
      const imp = (m.importance || 0) / 10;
      let ageDays = m.created_at ? (now - new Date(m.created_at).getTime()) / 86400000 : 15; // 向量命中可能没带 created_at → 中性
      if (isNaN(ageDays)) ageDays = 15;
      // 1017 B12·D-2 重要度不随时间归零：imp<6 的普通记忆仍按 30 天线性归零（freshness）；
      // imp≥6 或人物/关系/承诺/偏好类改为 180 天半衰、地板 0.2——“90 天前很重要的人”在相关话题下仍有竞争力。
      // 浮现线（无话题证据补位）与待办排序仍只用 30 天 freshness，旧计划/旧承诺不会因此“老提”回潮。
      const freshness = Math.max(0, 1 - ageDays / 30);
      const durableRecency = imp >= 0.6 || DURABLE_RECENCY_CATEGORIES.has(String(m.category || m.legacy_category || ''));
      const recency = durableRecency ? Math.max(0.2, Math.pow(0.5, Math.max(0, ageDays) / 180)) : freshness;
      // "未完成待办"加权只对**最近 14 天**的记忆生效：几个月前的旧"计划/愿望/以后…"早不是活跃待办了，
      // 不该再被当成"没做完的事"反复顶上来(治用户反馈"老提某件旧计划")。旧的仍可被关键词/语义正常检索到。
      const unfinished = life?.open_loop ? 1 : ((UNFINISHED_RE.test(c) && ageDays < 14) ? 1 : 0);
      const vsim = m.similarity || 0; // 向量余弦相似度：语义命中的强权重(向量关时恒 0，不影响)
      // 情绪坐标加权(①.1)：唤醒度高/愉悦度偏离中性(强正或强负)的记忆=情绪浓的时刻，像真人更容易记得，给个温和加权。
      // 没打过情绪坐标的记忆 valence/arousal 为 null → emo=0，完全不影响(和以前一致)。
      const emo = (typeof m.arousal === 'number' ? m.arousal : 0) * 0.5 + (typeof m.valence === 'number' ? Math.abs(m.valence - 0.5) * 2 : 0) * 0.5;
      const retention = Number(life?.retention_score ?? 0.45);
      const access = Number(life?.access_score ?? 0.5);
      const novelty = Number(life?.novelty_score ?? 0.5);
      const dormant = life?.consolidation_stage === 'dormant';
      const deep = life?.consolidation_stage === 'deep' || life?.consolidation_stage === 'schema';
      const sourceCalibration = memorySourceCalibration(m);
      const laneBonus = m.memory_lane === 'critical' ? 0.12 : m.memory_lane === 'stable' ? 0.09 : m.memory_lane === 'synthesis' ? 0.03 : m.memory_lane === 'open' ? 0.10 : 0;
      // 一四九〇批：失忆自述（"我记不住X/搜了没找到X"）与知识缺口同待遇——它是真记忆，

      const knowledgeGap = isNonSubstantiveRecallMemory(c);
      const topicMatched = Number.isFinite(topicScore);
      const topicFocus = topicMatched ? memoryTopicFocusScore(c, archivedTerms) : 0;
      // 定义性事实：V2认知层标了semantic的，或短句里定义动词紧邻命中词的（旧库行没有认知层字段）。
      const semanticFact = m.cognitive_type === 'semantic'
        || (topicMatched && isDefinitionalMemory(c, archivedTerms));
      return {
        id: m.id, c, created_at: m.created_at, source_id: m.source_id, source_kind: m.source_kind,
        actor_role: m.actor_role,
        category: m.category || m.legacy_category, derived_kind: m.derived_kind,
        overlap, imp, recency, freshness, unfinished, vsim,
        dormant, deep, openLoop: !!life?.open_loop, topicScore, topicFocus, knowledgeGap, semanticFact,
        sourceCalibration, laneBonus, memoryLane: m.memory_lane,
        // “还没说完/下次再问”是待确认线索，不得获得“库里有明确记录”的事实徽标。
        explicitTopicMatch: topicMatched && !knowledgeGap,
        // 只有既有语义重排器明确选入本题答案候选后才置 true；不新增模型调用、不把普通高分行升级。
        semanticAnswerMatch: false,
        // raw importance 已经参与 strength/attention→retention/access，旧式再给0.6等于重复计权；
        // 降为0.30并加来源/赛道校准，主题重合与语义相似仍是绝对主导。
        // 1017 B12·D-2：0.30→0.45（满分 imp 只值 0.45，仍远低于 overlap*3 / vsim*2.5），让重要的人和事别被同分近事淹没。
        score: overlap * 3 + vsim * 2.5 + imp * 0.45 + recency * 0.4 + unfinished * 0.42 + emo * 0.4
          + (topicMatched ? Math.min(8, topicScore) * 1.1 : 0)
          + retention * 0.18 + access * 0.12 + novelty * 0.05 + (deep ? 0.10 : 0)
          + sourceCalibration + laneBonus - (knowledgeGap ? 1.2 : 0)
          - (dormant && overlap === 0 && vsim < 0.5 ? 0.9 : 0),
      };
    });
  const hasSubstantiveTopic = scoredAll.some((x) => x.explicitTopicMatch)
    || archivedPicks.some((m) => !isNonSubstantiveRecallMemory(m.content));
  // 同一主题已有实体事实时，旧的“待问/未说明”知识缺口已过期，不再送给模型制造矛盾。
  // 如果全库真的只有缺口则保留一条，但下方会明确标作待确认，不冒充事实。
  const scored = hasSubstantiveTopic
    ? scoredAll.filter((x) => !(x.knowledgeGap && Number.isFinite(x.topicScore)))
    : scoredAll;
  // AionsHome 对照口径：检索线仍可取前5，话题向量与连续性浮现共享同一总预算。
  // 总背景硬封顶 6（2026-07-13 用户定调“省token优先”）；下方自适应线进一步把它解释为上限而非填充目标，
  // 单点命中不再补齐无关近事，复杂话题仍可竞争满6席。
  const RETR_TOP = 5, MAX_TOTAL = 6, SIM_TOPIC = 0.50;
  // 一六二〇批·点名召回加宽（econ1520车道③审计：一四九〇排序保证“对的进”，还得“进得全”）：
  // 用户明说“记得X吗/说说X”且提取到真实话题词时，话题证据线（直接点名/归档原件/用户原话/检索线）
  // 允许用到9席；浮现线与近期凑数线仍只填到6席——日常轮的雨露均沾背景不涨，涨的只是被点名
  // 那件事的证据深度。普通轮 RECALL_TOTAL===MAX_TOTAL 逐字节零变化；2026-07-13“总背景封顶6”
  // 的省token定调只对日常轮负责，点名追问是低频高价值轮，用户定调“记忆质量优先于省”。
  const RECALL_TOTAL = refersPast && archivedTerms.length ? 9 : MAX_TOTAL;
  let topicBudget = RECALL_TOTAL;
  // 1017 B12·D-3 名字类短查询名次融合：“海港书店呢？”这类句子提纯后只剩 1~2 个≥2字实词，
  // 一个名字的 bigram 太少，整句 overlap 对所有同名条目一视同仁，近事凭新近分就能压过正主。
  // 这时对 向量路 / 线索 ilike 路 / 优先池 各自排名，RRF(k=60) 得主序，再用原 score 打破并列；
  // 只重排检索线候选次序，不加候选、不加席位、不调模型；其它查询走原排序逐字不变。
  const RRF_K = 60;
  const rrfByContent = new Map<string, number>();
  const nameTerms = shortNameQueryTerms(text);
  if (nameTerms.length) {
    // 返工③：查询词已小写化，正文也按小写比对（Alice/alice 同等）；中文不受影响。
    const hasName = (c: string) => { const lc = c.toLowerCase(); return nameTerms.some((t) => lc.includes(t.toLowerCase())); };
    // 返工②：向量路也只认正文含完整查询名的候选——仅部分字相同（“海港”≠“海港书店”）的弱语义近邻
    // 不得借 RRF 排到完整名字事实前；不含完整名的候选 rrf=0，与旧排序同口径竞争。
    const lanes: string[][] = [
      [...vpool].filter((v: any) => hasName(String(v.content || '')))
        .sort((a: any, b: any) => Number(b.similarity || 0) - Number(a.similarity || 0))
        .map((v: any) => String(v.content || '')),
      activeCluePicks.map((m) => String(m.content || '')).filter(hasName),
      (impPool as any[]).filter((m: any) => hasName(String(m?.content || '')))
        .sort((a: any, b: any) => Number(b?.importance || 0) - Number(a?.importance || 0))
        .map((m: any) => String(m.content || '')),
    ];
    for (const lane of lanes) {
      const laneSeen = new Set<string>();
      let rank = 0;
      for (const c of lane) {
        if (!c || laneSeen.has(c)) continue;
        laneSeen.add(c);
        rank++;
        rrfByContent.set(c, (rrfByContent.get(c) || 0) + 1 / (RRF_K + rank));
      }
    }
    // 返工二①：问句后缀+黑名单不足以证明是名字（“吃饭了吗？”）。只有候选里至少一条含该完整词的记忆
    // 本身就是人物类（relationship / 人物档案）时才启用融合；否则整条走旧排序。
    if (!scored.some((x) => hasName(x.c) && PERSON_EVIDENCE_CATEGORIES.has(String(x.category || '')))) rrfByContent.clear();
  }
  const rrfOf = (x: { c: string }) => rrfByContent.get(x.c) || 0;
  const byScore = rrfByContent.size
    ? [...scored].sort((a, b) => rrfOf(b) - rrfOf(a) || b.score - a.score)
    : [...scored].sort((a, b) => b.score - a.score);
  // 检索线"够相关"的门槛：关键词有重合 或 向量语义命中(相似≥0.50)。比原来的 overlap>0 更稳(向量命中也算数)。
  const relevant = byScore.filter((x) => x.explicitTopicMatch || x.overlap > 0 || (x.vsim ?? 0) >= SIM_TOPIC);
  const directTopic = [...scored]
    .filter((x) => x.explicitTopicMatch)
    .sort((a, b) => b.topicFocus - a.topicFocus || b.topicScore - a.topicScore || b.score - a.score);

  // ① 检索线
  const picks: typeof scored = [];
  const seen = new Set<string>();
  const add = (arr: typeof scored, n: number) => {
    let added = 0;
    for (const x of arr) {
      if (picks.length >= topicBudget || added >= n) break;
      if (seen.has(x.c)) continue;
      // 五二七〇·近重复防线：同一故事的「原件/精编版」改写代际不给第二席（先坐席的=更高优先线，留任）。
      // 记入 seen 让后续线与图邻居也不再捡起这个变体；被拦下的席位自然让给下一名真正不同的记忆。
      if (picks.some((p) => isNearDuplicateMemoryContent(p.c, x.c))) { seen.add(x.c); continue; }
      seen.add(x.c); picks.push(x); added++;
    }
  };
  // ①0 直接点名线：先把现役库里与本次名字/事情直接命中的内容放到最前。
  // 简单问“记不记得”取2条已经够确认；追问细节时可取3条。它仍在原6条预算内。
  // 一四九〇批·定义保底席：聚焦分只看命中位置和篇幅，"X只许我开"这类使用规矩会以微弱优势
  // 挤掉"有个玩具叫X"的定义——模型知道怎么用X，却答不出X是什么。前N席没有定义条而队列里有时，
  // 把最佳定义条提进最后一席；总席数与字符预算完全不变。
  const directLimit = recallCheckOnly ? 2 : 3;
  if (directTopic.length) {
    add(ensureDefinitionalCandidate(directTopic, directLimit, (x) => !!x.semanticFact), directLimit);
  }
  // ①1 归档旧原件线：近期生命周期改动把绝大多数旧原件移出 active 池，过去问法即使线索很准也摸不到。
  // 这里只在明确追问过去且提取到真实话题词时额外查一次。简单确认题只补1条原件作证，
  // 避免3条长原件反过来淹没最直接答案；问细节时仍保留最多3条。总数绝不顶高 MAX_TOTAL。
  if (archivedPicks.length) {
    add(archivedPicks.map((m: any) => ({
      id: m.legacyId ?? undefined,
      c: m.content,
      created_at: m.eventAt,
      source_id: m.sourceRef,
      source_kind: m.sourceKind,
      actor_role: m.actorRole,
      category: m.category,
      derived_kind: m.derivedKind,
      overlap: 1,
      imp: Number(m.importance || 0) / 10,
      recency: 0,
      freshness: 0,
      unfinished: 0,
      vsim: 0,
      dormant: false,
      deep: false,
      openLoop: false,
      knowledgeGap: isNonSubstantiveRecallMemory(m.content),
      archivedOriginal: true,
      topicScore: archivedRecallScore(m, archivedTerms),
      topicFocus: memoryTopicFocusScore(m.content, archivedTerms),
      semanticFact: m.cognitiveType === 'semantic' || isDefinitionalMemory(m.content, archivedTerms),
      sourceCalibration: 0,
      laneBonus: 0,
      memoryLane: undefined,
      explicitTopicMatch: !isNonSubstantiveRecallMemory(m.content),
      semanticAnswerMatch: false,
      score: 99,
    })), recallCheckOnly ? 1 : 3);
  }
  // ①a 语义线(哨兵)：开了语义检索就先用 LLM 从候选里按"意思相关"挑，比关键词死磕字面强。
  //     候选=按 关键词+重要度+新近 的宽松分取前 24 条(减少 LLM 输入)；LLM 失败/无结果则无缝退回关键词线。
  let semanticDone = false;
  if (opts?.rerank) {
    const cands = [...scored]
      .sort((a, b) =>
        (b.overlap * 2 + b.vsim * 1.5 + b.imp * 0.3 + b.recency * 0.4 + b.sourceCalibration + b.laneBonus)
        - (a.overlap * 2 + a.vsim * 1.5 + a.imp * 0.3 + a.recency * 0.4 + a.sourceCalibration + a.laneBonus)
      )
      .slice(0, 24);
    if (cands.length) {
      try {
        const idx = await withinRecallBudget(
          (signal) => opts.rerank!(cands.map((x) => x.c), text, signal),
          null,
          opts?.deadlineAt,
          500,
          1400,
        );
        if (idx && idx.length) {
          const semanticPicks = idx.filter((i) => i >= 0 && i < cands.length).map((i) => cands[i]);
          // 普通话题语义命中仍只是环境候选，不能制造召回保护框；只有明确追忆/定义/原话意图
          // 才把既有重排器选中的候选标成“本题答案支持”。不新增调用，也不扩大候选席位。
          for (const picked of semanticPicks) {
            picked.semanticAnswerMatch = answerEvidenceRequested && !picked.knowledgeGap;
          }
          add(semanticPicks, RETR_TOP);
          semanticDone = true;
        }
      } catch { /* 哨兵失败无缝退回关键词线 */ }
    }
  }
  // ①b 关键词线(语义没开/没结果时用)：命中就取前 5(原来只带 3)。
  // 明确追忆但库里没有话题证据时宁可空手，也不再把全库高分项伪装成本次线索塞进去；
  // “没想起”比“拿别的旧事凑满”更省 token，也更不容易诱导模型张冠李戴。
  if (!semanticDone) {
    if (relevant.length) add(relevant, RETR_TOP);
  }

  // ② 自适应浮现线（AionsHome 研究后的取舍）：MAX_TOTAL 是上限，不是每轮必须凑满的配额。
  // 先把向量命中算作话题证据，再按证据量决定背景预算：
  // - 明确追忆：只给本题证据，不混入待办/近期旧事；
  // - 普通轮有证据：证据之外最多带 1 条新鲜未完线索；
  // - 普通轮无证据：最多 1 条连续性底座；让“偶尔自然想起”仍在，但不再每轮轮播两件无关旧事。
  // 这条线不新增模型调用，不改变复杂普通轮 6 席与明确追忆 9 席的硬上限。
  const cd = readRecallCooldown();
  const now2 = Date.now();
  const notCold = (x: { c: string }) => { const t = cd.get(x.c); return !t || now2 - t > SURFACE_COOLDOWN_MS; };
  // ②a 向量话题证据：向量关时 vsim=0，这条自然为空；查询证据不走浮现冷却。
  const topical = [...scored].filter((x) => (x.vsim ?? 0) >= SIM_TOPIC).sort((a, b) => (b.vsim ?? 0) - (a.vsim ?? 0));
  add(topical, 3);
  const topicEvidenceCount = picks.length;
  const surfaceAllowance = refersPast ? 0 : 1;
  topicBudget = Math.min(RECALL_TOTAL, topicEvidenceCount + surfaceAllowance);
  const beforeSurface = picks.length;
  let ambientFallbackSelected = false;
  // ②b 未完成待办(近14天，见 unfinished 定义)：无论是否有话题证据都最多1条。
  const todos = [...scored].filter((x) => !x.dormant && x.unfinished === 1 && notCold(x)).sort((a, b) => b.freshness - a.freshness);
  add(todos, 1);
  // ②c 没有话题证据时仍完整返回最合适的同一条连续性底座。
  // 这里不能因刚用过它就改选下一件无关旧事：那会每条闲聊都翻一页新资料，
  // 绕过下游按会话/实际送达内容的去重，让原窗口不断变厚。是否已经送达、
  // 新窗/压缩后是否需要再交，由原 tail/bridge 协议判断；本层不据冷却省略原件。
  // 新事实改变排序立即交付，话题/语义/原话/待办等证据线不受影响。
  if (topicEvidenceCount === 0) {
    // Only callers wired to the actual-delivery observer may keep offering the
    // same baseline. Legacy and stateless callers retain their cooldown policy.
    const actualDeliveryBaseline = typeof opts?.onAmbientBaseline === 'function';
    const recent = [...scored].filter((x) => !x.dormant && (actualDeliveryBaseline || notCold(x))).sort((a, b) => (b.freshness * 0.7 + b.imp * 0.3) - (a.freshness * 0.7 + a.imp * 0.3));
    const beforeBaseline = picks.length;
    add(recent.length ? recent : scored, 1);
    ambientFallbackSelected = actualDeliveryBaseline && picks.length > beforeBaseline;
  }
  // 记录这轮"浮现线"真带出去的几条 → 进冷却，下轮先让别的
  const surfacedContents = picks.slice(beforeSurface).map((pick) => pick.c);
  if (opts?.deferCommit) for (const content of surfacedContents) stagedCooldown.set(content, now2);
  const commitSurface = () => { for (const content of surfacedContents) cooldownMap(aiId).set(content, now2); };
  if (opts?.deferCommit) opts.deferCommit(commitSurface);
  else commitSurface();

  let final = picks.slice(0, RECALL_TOTAL);
  // ③ 证据图联想：先沿数据库里的同事件/支持/更新/兑现/情绪回响等真实关系取邻居；
  //    老库还没建边时才退回“同来源/三小时内”启发式。最多补3条，避免联想滚雪球与 token 异常。
  if (opts?.graphRecall && final.length && topicEvidenceCount > 0) {
    const WINDOW_MS = 3 * 3600 * 1000;
    const TOTAL_MAX = 3;
    const linkedAdded: any[] = [];
    try {
      const linked = await withinRecallBudget(
        (signal) => import('./memoryV2').then((m) => m.fetchLinkedMemoriesV2(aiId, final.slice(0, 2).map((x) => x.id), TOTAL_MAX, signal)),
        [],
        opts?.deadlineAt,
        350,
        800,
      );
      for (const m of linked) {
        const c = String(m?.content || '');
        if (!c || seen.has(c) || coreSet.has(c)) continue;
        // 五二七〇：图邻居沿 supersedes/同事件边最容易拉回同一故事的改写代际，同样不给席。
        if ([...final, ...linkedAdded].some((p) => isNearDuplicateMemoryContent(p.c, c))) { seen.add(c); continue; }
        seen.add(c);
        linkedAdded.push({ id: m.id, c, created_at: m.created_at, source_id: m.source_id,
          overlap: 0, imp: Number(m.importance || 0) / 10, recency: 0, unfinished: 0, vsim: 0,
          dormant: false, deep: false, openLoop: false, score: 0 });
        if (linkedAdded.length >= TOTAL_MAX) break;
      }
    } catch { /* V2图不可用时走下面的轻量兜底 */ }
    const isNeighbor = (a: any, b: any): boolean => {
      const sameSrc = !!a.source_id && !!b.source_id && a.source_id === b.source_id && a.source_id !== 'roam';
      const at = a.created_at ? new Date(a.created_at).getTime() : 0;
      const bt = b.created_at ? new Date(b.created_at).getTime() : 0;
      const closeTime = !!at && !!bt && Math.abs(at - bt) < WINDOW_MS;
      return sameSrc || closeTime;
    };
    for (const seed of final.slice(0, 2)) {
      if (linkedAdded.length >= TOTAL_MAX) break;
      for (const x of scored) {
        if (linkedAdded.length >= TOTAL_MAX) break;
        if (seen.has(x.c)) continue;
        if (!isNeighbor(seed, x)) continue;
        // 五二七〇：启发式邻居（同来源/近时间）同样过近重复防线。
        if ([...final, ...linkedAdded].some((p) => isNearDuplicateMemoryContent(p.c, x.c))) { seen.add(x.c); continue; }
        seen.add(x.c); linkedAdded.push(x);
      }
    }
    if (linkedAdded.length) {
      // 三三五批·把“总背景封顶6”落实到底：旧代码先取满6条，再在封顶之后追加最多3条图邻居，
      // 所以真实尾巴可到9条（与上面的用户定稿相冲突，也是暖会话每轮仍写1k+ token的一处来源）。
      // 保留最相关的前2条作锚，最多插入2条证据图邻居，再用原排序的其余结果补足；
      // 这样关系证据没有被关掉，只替换低位凑数项，最终永远不超过当轮总预算
      // （一六二〇批：日常轮=MAX_TOTAL，点名召回轮=RECALL_TOTAL，图邻居不因加宽多进人）。
      const seeds = final.slice(0, Math.min(2, final.length));
      const seedContents = new Set(seeds.map((x) => x.c));
      const linked = linkedAdded.filter((x) => !seedContents.has(x.c)).slice(0, Math.max(0, Math.min(2, RECALL_TOTAL - seeds.length)));
      const used = new Set([...seeds, ...linked].map((x) => x.c));
      const rest = final.filter((x) => !used.has(x.c)).slice(0, Math.max(0, RECALL_TOTAL - seeds.length - linked.length));
      final = [...seeds, ...linked, ...rest].slice(0, RECALL_TOTAL);
    }
  }
  // 成长衰减·增强线：被真正带进对话的才算想起。等待这次轻量RPC完成，避免页面切换时请求被浏览器取消。
  const ids = final.map((x) => x.id).filter((v) => v !== undefined && v !== null);
  const reinforceSelected = () => withinRecallBudget(
    (signal) => adapter.reinforce(aiId, ids, signal).catch(() => { /* 不影响检索 */ }),
    undefined,
    opts?.deadlineAt,
    180,
    350,
  );
  if (ids.length) {
    if (opts?.deferCommit) opts.deferCommit(reinforceSelected);
    else await reinforceSelected();
  }

  // ⑤ 回溯原文：平时只给折叠摘要；用户追问“是什么/细节/原话”时，才沿命中摘要的 source_id
  //    点查旧表原件。旧实现只看第一条摘要、机械拿前3个id，且原件排在9席之后会被注入层截掉；
    //    现在最多追6层/48个明确id，再按本次问题重排，定义事实保底，原件放到同一9席预算最前。
  //    这不是扩大日常召回，也不扫六千/六万条正文；查不到来源就保留摘要，绝不编造或宽搜全库。
  let originLines: string[] = [];
  const foldedHits = MEMORY_DETAIL_RE.test(text)
    ? final.filter((x) => foldSourceLegacyIds(String(x.source_id || ''), 48).length > 0).slice(0, 3)
    : [];
  if (foldedHits.length) {
    try {
      const MAX_SOURCE_IDS = 48;
      const MAX_DEPTH = 6;
      const seenIds = new Set<string>();
      let frontier = foldedHits.flatMap((hit) => foldSourceLegacyIds(String(hit.source_id || ''), MAX_SOURCE_IDS));
      const sourceRows: any[] = [];
      for (let depth = 0; depth < MAX_DEPTH && frontier.length && seenIds.size < MAX_SOURCE_IDS; depth++) {
        const ids = [...new Set(frontier)].filter((id) => !seenIds.has(id)).slice(0, MAX_SOURCE_IDS - seenIds.size);
        if (!ids.length) break;
        ids.forEach((id) => seenIds.add(id));
        const originResult = await withinRecallBudget(
          (signal) => supabase.from('companion_memory')
            .select('id,content,importance,created_at,source_id,category,archived')
            .eq('ai_id', aiId).in('id', ids).limit(ids.length).abortSignal(signal),
          { data: null } as any,
          opts?.deadlineAt,
          140,
          500,
        );
        const rows = (originResult?.data as any[]) || [];
        sourceRows.push(...rows);
        frontier = rows.flatMap((row) => foldSourceLegacyIds(String(row.source_id || ''), MAX_SOURCE_IDS));
      }

      // 在线原件已经按“云备→回读哈希→移除”冷藏时，沿同一摘要来源指针向服务端私有冷包点查。
      // 只在明确追忆发生，最多8包/6层/48行；普通聊天不碰冷库，也不把冷正文常驻手机或2GB主机。
      const coldRefs = foldedHits.map((hit) => String(hit.source_id || ''))
        .filter((sourceId) => /^coldfold-l\d+:[a-f0-9]{24}:/i.test(sourceId)).slice(0, 8);
      if (coldRefs.length) {
        const coldRows = await withinRecallBudget(
          (signal) => (opts?.coldRecall || fetchColdRecallCandidates)(aiId, archiveRecallTerms(text, 16), coldRefs, signal).catch(() => []),
          [] as ArchivedRecallCandidate[],
          opts?.deadlineAt,
          220,
          900,
        );
        for (const row of coldRows) {
          if (!sourceRows.some((present) => String(present.id) === String(row.legacyId))) sourceRows.push({
            id: row.legacyId, content: row.content, importance: row.importance, created_at: row.eventAt,
            source_id: row.sourceRef, category: row.category, archived: true,
          });
        }
      }

      const leafRows = sourceRows.filter((row) => foldSourceLegacyIds(String(row.source_id || ''), 1).length === 0);
      const sourceCandidates = (leafRows.length ? leafRows : sourceRows).map((row): ArchivedRecallCandidate => ({
        content: String(row.content || ''),
        importance: Number(row.importance || 0),
        eventAt: row.created_at,
        legacyId: row.id,
        sourceRef: row.source_id,
        category: row.category,
        status: row.archived ? 'archived' : 'active',
      })).filter((row) => row.content && !isMemoryRetrievalState(row.content));
      const bridgeTexts = foldedHits.map((hit) => memoryRecallExcerpt(hit.c, text, 220));
      const details = pickFoldSourceDetailCandidates(sourceCandidates, text, bridgeTexts, 3)
        .filter((row) => !final.some((picked) => isNearDuplicateMemoryContent(picked.c, row.content)));
      originLines = details.map((row) => `${recallAnswerEvidencePrefix({ explicitTopicMatch: answerEvidenceRequested })}【沿折叠来源链找回的旧记忆原件】${memWithDate(formatMemoryWithProvenance(
        String(row.content).trim(),
        { sourceId: row.sourceRef, derivedKind: 'original', category: row.category },
      ), row.eventAt)}`).filter(Boolean);
    } catch { /* 原件拿不到就只给摘要，不影响本轮 */ }
  }

  // 记忆信心分级（第一〇三批·用户0713批准）：折得深(折叠/老化产物)或很老的记忆，在记忆卡末尾注一句"成色"——
  // 不是指令、不规定怎么说，只是让TA感知"这是久远/压缩过的印象"；不确定时TA自然会带上自己的表达("如果我没记错")。
  // 治"模糊旧事说得斩钉截铁"的假感。新鲜记忆零标注零成本。
  // 一〇一六批·情节记忆：整篇情节在行首打〔情节〕记号，装配层据此不截断、每轮最多带 1 篇；记号在来源标签之前，不改来源判定。
  const episodeMarker = (x: { category?: any }): string => (String(x?.category || '') === 'episode' ? '〔情节〕' : '');
  const confidenceTag = (x: { source_id?: any; created_at?: string; archivedOriginal?: boolean }): string => {
    if (x.archivedOriginal) return '（从旧记忆原件按线索找回；若后来有更新，以较新的事实为准）';
    const folded = /^(?:(?:fold|srvfold|age|lightfold):|coldfold-l\d+:)/.test(String(x.source_id || ''));
    let ageDays = x.created_at ? (Date.now() - new Date(x.created_at).getTime()) / 86400000 : 0;
    if (isNaN(ageDays)) ageDays = 0;
    if (folded) return '（合并过的旧日印象，细节可能已经模糊）';
    if (ageDays > 120) return '（挺久以前的事了）';
    return '';
  };

  // ④ 情节化(opt-in)：把召回结果里属于**同一段经历**(同 source_id，非 manual/roam)的多条合成"一件事"讲，
  //    读起来像连贯的一段回忆而不是零碎 bullet。只合并已选中的、不改选取；单条的原样。默认关=逐字不变。
  if (opts?.onRows) {
    try { opts.onRows(final.map((x: any) => ({ id: x.id, content: String(x.c || ''), created_at: x.created_at, source_id: x.source_id }))); } catch { /* 调用方钩子不得影响召回 */ }
  }
  if (opts?.episodic && final.length > 1) {
    const groupable = (sid: any) => !!sid && String(sid) !== 'manual' && String(sid) !== 'roam';
    const order: string[] = [];
    const groups = new Map<string, typeof final>();
    for (const x of final) {
      // 情节(episode)本身就是整篇经历，不并进“那阵子——”。
      const k = groupable(x.source_id) && x.category !== 'episode' ? `s:${x.source_id}` : `one:${x.id ?? x.c.slice(0, 24)}`;
      if (!groups.has(k)) { groups.set(k, [] as any); order.push(k); }
      groups.get(k)!.push(x);
    }
    const episodicOut = order.map((k) => {
      const members = groups.get(k)!;
      const evidencePrefix = recallAnswerEvidencePrefix({
        explicitTopicMatch: answerEvidenceRequested && members.some((member) => member.explicitTopicMatch),
        semanticAnswerMatch: answerEvidenceRequested && members.some((member) => member.semanticAnswerMatch),
        knowledgeGap: members.every((member) => member.knowledgeGap),
      });
      if (members.length === 1) return evidencePrefix + episodeMarker(members[0]) + memWithDate(formatMemoryWithProvenance(members[0].c, {
      sourceId: members[0].source_id,
      sourceKind: members[0].source_kind,
      actorRole: members[0].actor_role,
        category: members[0].category,
        derivedKind: members[0].derived_kind,
      }), members[0].created_at) + confidenceTag(members[0]);
      const sorted = [...members].sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());
      // 各条去掉可能的日期前缀后用"；"串成一段经历，用最早那条的日期打头；每条都整条在内，不截半条。
      const joined = sorted.map((m) => opts.preserveWholeEntries
        ? memWithDate(String(m.c), m.created_at)
        : String(m.c).replace(/^\s*\[[^\]]*\]\s*/, '').trim()).filter(Boolean).join('；');
      return evidencePrefix + memWithDate(formatMemoryWithProvenance(`那阵子——${joined}`, {
        sourceId: sorted[0].source_id,
        sourceKind: sorted[0].source_kind,
        actorRole: sorted[0].actor_role,
        category: sorted[0].category,
        derivedKind: sorted[0].derived_kind,
      }), sorted[0].created_at) + confidenceTag(sorted[0]);
    });
    return originLines.length ? [...originLines, ...episodicOut].slice(0, RECALL_TOTAL) : episodicOut;
  }
  // 这是检索证据标签，不是角色指令：明确告诉模型“本次点名在库里有记录”，避免明明收到记忆却
  // 因摘要成色提示而保守回答“不记得”。仅明确追问且确实命中时出现，不进入稳定前缀。
  const out = final.map((x) => `${recallAnswerEvidencePrefix({
    explicitTopicMatch: answerEvidenceRequested && x.explicitTopicMatch,
    semanticAnswerMatch: answerEvidenceRequested && x.semanticAnswerMatch,
    knowledgeGap: x.knowledgeGap,
  }) || (x.knowledgeGap ? '【待确认线索，不是已经确认的事实】' : '')}${episodeMarker(x)}${memWithDate(formatMemoryWithProvenance(x.c, {
    sourceId: x.source_id,
    sourceKind: x.source_kind,
    actorRole: x.actor_role,
    category: x.category,
    derivedKind: x.derived_kind,
  }), x.created_at)}${confidenceTag(x)}`);
  if (ambientFallbackSelected && !originLines.length && out.length === 1) {
    const source = ambientOrigins.get(final[0].c);
    const sources: AmbientMemorySource[] = source ? [{
      namespace: 'role-memory:legacy-id', roleId: aiId, ...source,
      sourceHash: sha256(JSON.stringify(['role-memory:legacy-id', aiId, source.rowId, source.sourceRef, final[0].c])),
      renderHash: sha256(out[0]), chars: out[0].length,
    }] : [];
    try { opts?.onAmbientBaseline?.([...out], sources); } catch { /* caller metadata cannot break recall */ }
  }
  return originLines.length ? [...originLines, ...out].slice(0, RECALL_TOTAL) : out;
}
