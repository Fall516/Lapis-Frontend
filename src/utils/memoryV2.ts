// ── Fall统一记忆 V2 · 前端薄适配层（第三一四批）──
// 只做结构化落账/读取/来源连接；不调用LLM、不改Claude system前缀、不常驻新进程。
// V2表没部署或网络失败时全部静默退回旧系统，聊天绝不能被记忆辅助层卡住。
import { supabase } from './supabase';
import {
  archiveRecallTerms,
  isKnowledgeGapMemory,
  isMemoryRetrievalState,
  memoryRecallExcerpt,
} from './memoryArchiveRecall.ts';
import { reportStorageFailure } from './storageFailure';
import { reportRotationCheckpointFailure } from './rotationCheckpointDiagnostics';
import { checkpointWriteCommitUnknown, createActivityCheckpointBudget, runActivityCheckpointOperation, runActivityCheckpointRequest, type ActivityCheckpointBudget } from './activityCheckpointBudget';
import { idbGet, idbSet } from './idbStore';
import {
  gameEvidenceCheckpointBlocksRole,
  gameEvidenceCheckpointRowsAreValid,
  gameEvidenceCheckpointRowsForAi,
} from './gameEvidenceCheckpointPending';
import {
  clearVerifiedGameEvidenceCheckpointRows,
  readGameEvidenceCheckpointPending,
  stageGameEvidenceCheckpointRows,
} from './gameEvidenceCheckpointStore';
import { gameEvidenceFramePayloadMatches, reassembleGameEvidenceRows } from './gameEvidenceOriginal.ts';
import { beginPageCheck } from './pageCheckLifetime';

export type MemoryKind = 'episode' | 'fact' | 'preference' | 'feeling' | 'relationship' | 'promise' | 'reflection' | 'anchor';
export type MemoryStatus = 'active' | 'superseded' | 'archived';
export type CognitiveType = 'episodic' | 'autobiographical' | 'semantic' | 'affective' | 'relational'
  | 'preference_boundary' | 'prospective' | 'procedural' | 'reflective' | 'self_model';
export type ConsolidationStage = 'trace' | 'growing' | 'settled' | 'deep' | 'schema' | 'dormant';

export interface MemoryEventInput {
  ai_id: string;
  event_type: string;
  event_at: string;
  source_kind: string;
  source_ref: string;
  room_id?: string | null;
  actor_role?: string | null;
  summary: string;
  importance?: number;
  eligible_for_memory?: boolean;
  payload?: Record<string, unknown>;
}

/**
 * 导入/灾备恢复后重建 V2 派生层。
 * companion_memory 与 memory_events 是可独立核对的真相源；V2卡片、证据边、关系边和接力卡含库内 UUID，
 * 跨库时不能沿用旧 UUID 硬插。先恢复真相源，再让数据库按当前 UUID 重建，避免“看似导入成功、实际外键全断”。
 * 只跑机械 RPC，不调用任何模型；不在这里跑 lifecycle，避免恢复动作顺手归档用户记忆。
 */
export async function rebuildImportedMemoryDerivatives(aiId: string): Promise<string[]> {
  if (!aiId) return ['缺少角色标识'];
  const failures: string[] = [];
  const steps = [
    { label: '来源证据', rpc: 'refresh_memory_evidence_v2', args: { p_ai_id: aiId } },
    { label: '记忆关系', rpc: 'refresh_memory_graph_v2', args: { p_ai_id: aiId, p_limit: 320 } },
    { label: '接力卡', rpc: 'refresh_memory_continuity_v2', args: { p_ai_id: aiId } },
  ];
  for (const step of steps) {
    try {
      const { error } = await supabase.rpc(step.rpc, step.args)
        .abortSignal(AbortSignal.timeout(20_000));
      if (error) failures.push(`${step.label}: ${String(error.message || error).slice(0, 100)}`);
    } catch (e: any) {
      failures.push(`${step.label}: ${String(e?.message || e).slice(0, 100)}`);
    }
  }
  return failures;
}

interface ActivityMessageInput {
  id?: string;
  role?: string;
  content?: unknown;
  timestamp?: number;
  aiId?: string;
  roomId?: string;
  images?: unknown[];
  receipts?: unknown[];
  isSystem?: boolean;
}

const FORGOTTEN_ACTIVITY_IDS_KEY = 'pgy-forgotten-message-ids-v1';
const forgottenActivityMessageIds = new Set<string>((() => {
  if (typeof window === 'undefined') return [];
  try {
    const value = JSON.parse(localStorage.getItem(FORGOTTEN_ACTIVITY_IDS_KEY) || '[]');
    return Array.isArray(value) ? value.map(String).slice(-2000) : [];
  } catch { return []; }
})());

export interface MemoryV2Item {
  id: string;
  legacy_id: number | null;
  ai_id: string;
  kind: MemoryKind;
  content: string;
  status: MemoryStatus;
  pinned: boolean;
  importance: number;
  strength: number;
  confidence: number;
  event_at: string;
  source_kind: string;
  source_ref: string | null;
  derived_kind: 'original' | 'manual' | 'distilled' | 'folded' | 'evolved' | 'imported';
  supersedes_id?: string | null;
  last_recalled_at?: string | null;
  created_at: string;
  updated_at: string;
  legacy_category?: string | null;
  cognitive_type?: CognitiveType;
  consolidation_stage?: ConsolidationStage;
  attention_score?: number;
  novelty_score?: number;
  emotional_weight?: number;
  retention_score?: number;
  access_score?: number;
  activation_count?: number;
  rehearsal_count?: number;
  evidence_count?: number;
  valence?: number | null;
  arousal?: number | null;
  open_loop?: boolean;
  first_seen_at?: string | null;
  last_seen_at?: string | null;
  last_activated_at?: string | null;
  consolidated_at?: string | null;
  dormant_at?: string | null;
  lifecycle_reason?: string | null;
}

let v2UnavailableUntil = 0;
const v2Allowed = () => Date.now() >= v2UnavailableUntil;
const noteV2Failure = (e: any) => {
  // 表尚未部署/PGRST schema cache没刷新时，10分钟内不再让每条消息重复撞404。
  const msg = String(e?.message || e?.details || e || '');
  if (/memory_(events|items_v2|sources_v2)|schema cache|relation .* does not exist/i.test(msg)) {
    v2UnavailableUntil = Date.now() + 10 * 60_000;
  }
};
function evolutionSchemaMissing(e: any): boolean {
  const code = String(e?.code || '');
  const msg = String(e?.message || e?.details || e || '');
  return code === '42703'
    || code === 'PGRST204'
    || /(consolidation_stage|retention_score|cognitive_type).*(does not exist|schema cache|could not find)/i.test(msg);
}

interface MemoryEventOutboxFile {
  rows: MemoryEventInput[];
  overflowRows: number;
  // 一一六〇批·毒丸隔离：attempts=仍在队里的行按身份记录的"永久性失败"次数（跨drain累计）；
  // deadRows=连续3次被数据库以数据类错误拒绝后隔离的行（封顶50，随IDB整库备份可导出，绝不静默丢）；
  // poisonRows=累计隔离行数（含被50上限顶出的），给记忆中心当醒目状态。
  attempts: Record<string, number>;
  deadRows: MemoryEventInput[];
  poisonRows: number;
}
export interface MemoryEventOutboxStatus {
  rows: number;
  oldestAt: number;
  overflowRows: number;
  draining: boolean;
  poisonRows: number;
}

const MEMORY_EVENT_OUTBOX_KEY = 'pgy-memory-event-outbox-v1';
const MEMORY_EVENT_OUTBOX_MAX_ROWS = 1000;
const MEMORY_EVENT_DEAD_ROWS_MAX = 50;
const MEMORY_EVENT_POISON_ATTEMPTS = 3;
let memoryEventOutboxDraining = false;
let memoryEventOutboxRetryTimer: ReturnType<typeof setTimeout> | null = null;
let memoryEventOutboxHydration: Promise<void> | null = null;
let memoryEventOutboxWrite: Promise<void> = Promise.resolve();
// 一一六〇批·毒丸判定：只有 SQLSTATE 22xxx(数据异常)/23xxx(完整性约束违反)是"行数据本身的确定性问题"，
// 重试永远不会好；网络/超时/5xx/schema缺失/JWT过期/42501(RLS——锁库终态口径=设备刷新自愈项)全算临时，
// 走既有60秒退避绝不隔离。memoryService.ts 有同款小函数，两模块刻意不互相静态import（防把本懒加载模块拉进主包）。
const isPoisonRowError = (e: any) => /^2[23]/.test(String(e?.code || ''));
let lastActivityWriteError: any = null;

const activityIdentity = (row: Pick<MemoryEventInput, 'ai_id' | 'source_kind' | 'source_ref'>) =>
  `${row.ai_id}|${row.source_kind}|${row.source_ref}`;
const activityStamp = (row: MemoryEventInput) => compactHash(
  `${activityIdentity(row)}|${row.event_at}|${row.summary}|${row.importance}|${JSON.stringify(row.payload || {})}`
);

function cleanActivityRows(rows: MemoryEventInput[]): MemoryEventInput[] {
  return (rows || []).filter((r) => r?.ai_id && r?.source_ref && String(r?.summary || '').trim()).map((r) => {
    // 一一六〇批·入口消毒：非法时间戳/NaN重要度以前会原样进upsert，被Postgres按22007/23502整批拒绝，
    // 一条毒行卡死整个补写队列。在这个唯一清洗入口掐掉；normalize也走这里=水合时顺手治愈存量队列。
    const eventAt = String(r.event_at || '');
    const importance = Number(r.importance ?? 1);
    return {
      ...r,
      ai_id: String(r.ai_id),
      event_type: String(r.event_type || 'activity'),
      event_at: Number.isFinite(new Date(eventAt).getTime()) ? eventAt : new Date().toISOString(),
      source_kind: String(r.source_kind || 'unknown'),
      source_ref: String(r.source_ref),
      room_id: r.room_id ? String(r.room_id) : null,
      actor_role: r.actor_role ? String(r.actor_role) : null,
      summary: String(r.summary).replace(/\s+/g, ' ').trim().slice(0, 1200),
      importance: Number.isFinite(importance) ? Math.max(0, Math.min(10, importance)) : 1,
      eligible_for_memory: !!r.eligible_for_memory,
      payload: r.payload || {},
    };
  });
}

function normalizeMemoryEventOutbox(raw: any): MemoryEventOutboxFile {
  const byIdentity = new Map<string, MemoryEventInput>();
  for (const row of cleanActivityRows(Array.isArray(raw?.rows) ? raw.rows : [])) {
    byIdentity.set(activityIdentity(row), row);
  }
  const rows = [...byIdentity.values()].slice(-MEMORY_EVENT_OUTBOX_MAX_ROWS);
  const deadByIdentity = new Map<string, MemoryEventInput>();
  for (const row of cleanActivityRows(Array.isArray(raw?.deadRows) ? raw.deadRows : [])) {
    deadByIdentity.set(activityIdentity(row), row);
  }
  // 失败计数只跟着仍在主队里的行走；行被提交/隔离/遗忘后计数自动清，永不无界增长。
  const live = new Set(rows.map(activityIdentity));
  const attempts: Record<string, number> = {};
  for (const [key, value] of Object.entries((raw?.attempts && typeof raw.attempts === 'object' ? raw.attempts : {}) as Record<string, unknown>)) {
    const n = Number(value);
    if (live.has(key) && Number.isFinite(n) && n > 0) attempts[key] = Math.min(9, Math.floor(n));
  }
  return {
    rows,
    overflowRows: Math.max(0, Number(raw?.overflowRows || 0)),
    attempts,
    deadRows: [...deadByIdentity.values()].slice(-MEMORY_EVENT_DEAD_ROWS_MAX),
    poisonRows: Math.max(0, Number(raw?.poisonRows || 0)),
  };
}

function readLegacyMemoryEventOutbox(): MemoryEventOutboxFile {
  if (typeof window === 'undefined') return normalizeMemoryEventOutbox(null);
  try {
    const raw = JSON.parse(localStorage.getItem(MEMORY_EVENT_OUTBOX_KEY) || '{}');
    return normalizeMemoryEventOutbox(raw);
  } catch {
    return normalizeMemoryEventOutbox(null);
  }
}

function mergeMemoryEventOutboxes(a: MemoryEventOutboxFile, b: MemoryEventOutboxFile): MemoryEventOutboxFile {
  const byIdentity = new Map<string, MemoryEventInput>();
  for (const row of [...a.rows, ...b.rows]) {
    const key = activityIdentity(row);
    const previous = byIdentity.get(key);
    if (!previous || new Date(row.event_at).getTime() >= new Date(previous.event_at).getTime()) {
      byIdentity.set(key, row);
    }
  }
  let rows = [...byIdentity.values()];
  let overflowRows = Math.max(a.overflowRows, b.overflowRows);
  if (rows.length > MEMORY_EVENT_OUTBOX_MAX_ROWS) {
    rows.sort((x, y) =>
      Number(y.importance || 0) - Number(x.importance || 0)
      || new Date(y.event_at).getTime() - new Date(x.event_at).getTime()
    );
    overflowRows += rows.length - MEMORY_EVENT_OUTBOX_MAX_ROWS;
    rows = rows.slice(0, MEMORY_EVENT_OUTBOX_MAX_ROWS);
  }
  // 隔离区合并：同身份主队仍有行（另一端排入了新版本）时保守让位主队重试，宁可再撞三轮也不静默压活账。
  const liveNow = new Set(rows.map(activityIdentity));
  const deadByIdentity = new Map<string, MemoryEventInput>();
  for (const row of [...a.deadRows, ...b.deadRows]) {
    if (!liveNow.has(activityIdentity(row))) deadByIdentity.set(activityIdentity(row), row);
  }
  const attempts: Record<string, number> = {};
  for (const source of [a.attempts, b.attempts]) {
    for (const [key, value] of Object.entries(source || {})) {
      if (liveNow.has(key)) attempts[key] = Math.max(attempts[key] || 0, Number(value) || 0);
    }
  }
  return {
    rows,
    overflowRows,
    attempts,
    deadRows: [...deadByIdentity.values()].slice(-MEMORY_EVENT_DEAD_ROWS_MAX),
    poisonRows: Math.max(a.poisonRows, b.poisonRows),
  };
}

// 四〇八批：共同时间线补写箱从localStorage迁入IndexedDB。前者全站通常只有约5MB，
// 1000条事件JSON会反过来挤爆设置主档；IDB容量更合适且已经随整库备份导出。
// 模块先同步接住旧队列，异步读IDB后按事件身份合并，再确认落稳才删除旧键，迁移期间不丢新写入。
let memoryEventOutboxCache: MemoryEventOutboxFile = readLegacyMemoryEventOutbox();

function hydrateMemoryEventOutbox(): Promise<void> {
  if (memoryEventOutboxHydration) return memoryEventOutboxHydration;
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return Promise.resolve();
  memoryEventOutboxHydration = (async () => {
    const stored = normalizeMemoryEventOutbox(await idbGet<MemoryEventOutboxFile>(MEMORY_EVENT_OUTBOX_KEY));
    memoryEventOutboxCache = mergeMemoryEventOutboxes(stored, memoryEventOutboxCache);
    await idbSet(MEMORY_EVENT_OUTBOX_KEY, memoryEventOutboxCache);
    try { localStorage.removeItem(MEMORY_EVENT_OUTBOX_KEY); } catch { /* IDB已落稳，旧副本留着也不影响读取 */ }
    window.dispatchEvent(new CustomEvent('pgy:memory-event-outbox-changed'));
  })().catch((error) => {
    // IDB临时不可用时保留旧localStorage副本；不删除、不伪称迁移成功。
    memoryEventOutboxHydration = null;
    reportStorageFailure(error, '记忆时间线保险队列', { backend: 'indexedDB' });
  });
  return memoryEventOutboxHydration;
}

function readMemoryEventOutbox(): MemoryEventOutboxFile {
  return memoryEventOutboxCache;
}

function writeMemoryEventOutbox(file: MemoryEventOutboxFile): Promise<void> {
  memoryEventOutboxCache = normalizeMemoryEventOutbox(file);
  if (typeof window === 'undefined') return Promise.resolve();
  window.dispatchEvent(new CustomEvent('pgy:memory-event-outbox-changed'));
  memoryEventOutboxWrite = memoryEventOutboxWrite.then(async () => {
    await hydrateMemoryEventOutbox();
    await idbSet(MEMORY_EVENT_OUTBOX_KEY, memoryEventOutboxCache);
    try { localStorage.removeItem(MEMORY_EVENT_OUTBOX_KEY); } catch { /* 不影响IDB真值 */ }
  }).catch((error) => {
    reportStorageFailure(error, '记忆时间线保险队列', { backend: 'indexedDB' });
  });
  return memoryEventOutboxWrite;
}

/** 五二六批：移除待补写活动并留下本机防复活墓碑；不调用模型。 */
export async function forgetMessageActivityArtifacts(rawIds: string[]): Promise<void> {
  const ids = new Set((rawIds || []).map(String).filter(Boolean));
  if (!ids.size) return;
  for (const id of ids) forgottenActivityMessageIds.add(id);
  while (forgottenActivityMessageIds.size > 2000) {
    const oldest = forgottenActivityMessageIds.values().next().value as string | undefined;
    if (!oldest) break;
    forgottenActivityMessageIds.delete(oldest);
  }
  if (typeof window !== 'undefined') {
    try { localStorage.setItem(FORGOTTEN_ACTIVITY_IDS_KEY, JSON.stringify([...forgottenActivityMessageIds])); } catch { /* 运行期Set仍生效 */ }
    try { localStorage.removeItem('pgy-memory-v2-recent-sync-v1'); } catch { /* 下次按新磁盘内容重算 */ }
  }
  await hydrateMemoryEventOutbox();
  await memoryEventOutboxWrite;
  const file = readMemoryEventOutbox();
  const wiped = (row: MemoryEventInput) => ids.has(String(row.source_ref)) || ids.has(String(row.payload?.source_msg_id || ''));
  await writeMemoryEventOutbox({
    ...file,
    rows: file.rows.filter((row) => !wiped(row)),
    // 用户明确遗忘的消息在隔离区也一并清掉（attempts 由 normalize 随行清理）。
    deadRows: file.deadRows.filter((row) => !wiped(row)),
  });
}

function scheduleMemoryEventOutboxRetry(delayMs = 30_000): void {
  if (typeof window === 'undefined' || memoryEventOutboxRetryTimer || !readMemoryEventOutbox().rows.length) return;
  memoryEventOutboxRetryTimer = setTimeout(() => {
    memoryEventOutboxRetryTimer = null;
    void retryMemoryEventOutbox();
  }, delayMs);
}

function queueMemoryEventRows(rows: MemoryEventInput[]): void {
  const clean = cleanActivityRows(rows);
  if (!clean.length || typeof window === 'undefined') return;
  const file = readMemoryEventOutbox();
  const byIdentity = new Map(file.rows.map((row) => [activityIdentity(row), row]));
  const revived = new Set<string>();
  for (const row of clean) {
    const key = activityIdentity(row);
    byIdentity.set(key, row);
    revived.add(key);
  }
  let merged = [...byIdentity.values()];
  let overflowRows = file.overflowRows;
  if (merged.length > MEMORY_EVENT_OUTBOX_MAX_ROWS) {
    // 只在长期断网且达到保护上限时淘汰：优先保留高重要度，再保留较新的事件。
    merged.sort((a, b) =>
      Number(b.importance || 0) - Number(a.importance || 0)
      || new Date(b.event_at).getTime() - new Date(a.event_at).getTime()
    );
    overflowRows += merged.length - MEMORY_EVENT_OUTBOX_MAX_ROWS;
    merged = merged.slice(0, MEMORY_EVENT_OUTBOX_MAX_ROWS);
  }
  // 同身份事件重新排入=拿到新版本内容，给它干净的重试机会：撤销旧隔离与失败计数。
  const attempts = { ...file.attempts };
  for (const key of revived) delete attempts[key];
  void writeMemoryEventOutbox({
    ...file,
    rows: merged,
    overflowRows,
    attempts,
    deadRows: file.deadRows.filter((row) => !revived.has(activityIdentity(row))),
  });
  scheduleMemoryEventOutboxRetry();
}

export function getMemoryEventOutboxStatus(): MemoryEventOutboxStatus {
  const file = readMemoryEventOutbox();
  return {
    rows: file.rows.length,
    oldestAt: file.rows.length ? Math.min(...file.rows.map((row) => new Date(row.event_at).getTime() || Date.now())) : 0,
    overflowRows: file.overflowRows,
    draining: memoryEventOutboxDraining,
    poisonRows: file.poisonRows,
  };
}

async function recordActivityEventsCore(rows: MemoryEventInput[], queueOnFailure: boolean, forceProbe = false,
  checkpoint?: { budget: ActivityCheckpointBudget; unknownCommit: boolean },
): Promise<boolean> {
  const checkpointStartedAt = Date.now();
  const clean = cleanActivityRows(rows);
  if (!clean.length) return true;
  if (!forceProbe && !v2Allowed()) {
    lastActivityWriteError = null; // 退避闸拦下的不是数据问题，别让上一轮的旧错误误导毒丸判定
    if (queueOnFailure) queueMemoryEventRows(clean);
    return false;
  }
  try {
    const write = (signal: AbortSignal) => supabase.from('memory_events').upsert(clean, {
      onConflict: 'ai_id,source_kind,source_ref',
      ignoreDuplicates: false,
    }).abortSignal(signal);
    const { error, status } = checkpoint
      ? await runActivityCheckpointRequest(checkpoint.budget, write)
      : await write(AbortSignal.timeout(6000));
    if (!error) {
      v2UnavailableUntil = 0;
      lastActivityWriteError = null;
      // 共同时间线成功落账后，立即让聊天页丢掉最多3分钟的活动短快照。
      // 统一放在写入口里，游戏、板块、消息和失败补写重放都不会各自漏发；纯浏览器事件，零网络/模型。
      if (typeof window !== 'undefined') {
        for (const aiId of new Set(clean.map((row) => row.ai_id).filter(Boolean))) {
          window.dispatchEvent(new CustomEvent('pgy:activity-changed', { detail: { aiId } }));
        }
      }
      return true;
    }
    lastActivityWriteError = error;
    if (checkpoint) checkpoint.unknownCommit = checkpointWriteCommitUnknown(error, status);
    noteV2Failure(error);
    if (forceProbe) reportRotationCheckpointFailure('write', { rows: clean.length, elapsedMs: Date.now() - checkpointStartedAt, error, status });
  } catch (e) {
    lastActivityWriteError = e;
    if (checkpoint) checkpoint.unknownCommit = checkpointWriteCommitUnknown(e);
    noteV2Failure(e);
    if (forceProbe) reportRotationCheckpointFailure('write', { rows: clean.length, elapsedMs: Date.now() - checkpointStartedAt, error: e });
  }
  // A long explicit checkpoint may finish after the user has forgotten these messages.
  // Keep the failed verdict, but never resurrect those rows in the failure outbox.
  if (queueOnFailure) queueMemoryEventRows(checkpoint ? clean.filter((row) =>
    !forgottenActivityMessageIds.has(String(row.source_ref))
    && !forgottenActivityMessageIds.has(String(row.payload?.source_msg_id || ''))) : clean);
  return false;
}

/**
 * 有界重放共同时间线失败项；upsert 以角色+来源身份幂等，不会制造重复经历。
 *
 * 一一六〇批·毒丸隔离（一〇六〇批移交件）：整块upsert是原子的，队头一条坏行会让整块永远失败、
 * 后面的健康事件全部饿死。现在：临时错误（网络/超时/schema）照旧整体退避；数据类永久错误
 * （SQLSTATE 22/23）把块折半定位毒行（成功则指数恢复满块），单行跨drain连续3次被拒才移入
 * 隔离区（deadRows，不删除、随备份保留），本轮内先让路给后面的行。每轮最多处理8个毒行防病态空转。
 */
export async function retryMemoryEventOutbox(): Promise<MemoryEventOutboxStatus> {
  if (memoryEventOutboxDraining || typeof window === 'undefined') return getMemoryEventOutboxStatus();
  memoryEventOutboxDraining = true;
  try {
    await hydrateMemoryEventOutbox();
    let processed = 0;
    let chunkSize = 100;
    let poisonBudget = 8;
    const sidelined = new Set<string>();
    while (processed < 300 && poisonBudget > 0) {
      const snapshot = readMemoryEventOutbox();
      const pending = sidelined.size ? snapshot.rows.filter((row) => !sidelined.has(activityIdentity(row))) : snapshot.rows;
      const chunk = pending.slice(0, Math.max(1, Math.min(chunkSize, 300 - processed)));
      if (!chunk.length) break;
      if (await recordActivityEventsCore(chunk, false)) {
        const done = new Map(chunk.map((row) => [activityIdentity(row), activityStamp(row)]));
        // 每轮重读最新队列，只移除本轮确实提交的版本；等待期间新排入/更新的事件不会被旧快照覆盖。
        const latest = readMemoryEventOutbox();
        latest.rows = latest.rows.filter((row) => done.get(activityIdentity(row)) !== activityStamp(row));
        for (const key of done.keys()) delete latest.attempts[key];
        await writeMemoryEventOutbox(latest);
        processed += chunk.length;
        chunkSize = Math.min(100, chunkSize * 2);
        continue;
      }
      if (!isPoisonRowError(lastActivityWriteError)) break;
      if (chunk.length > 1) {
        chunkSize = Math.ceil(chunk.length / 2);
        continue;
      }
      // 单行被数据库以数据类错误拒绝：跨drain累计计数，阈值前只让路、到阈值才隔离，绝不静默丢。
      poisonBudget -= 1;
      const row = chunk[0];
      const key = activityIdentity(row);
      sidelined.add(key);
      const latest = readMemoryEventOutbox();
      const attempts = (latest.attempts[key] || 0) + 1;
      if (attempts >= MEMORY_EVENT_POISON_ATTEMPTS) {
        latest.rows = latest.rows.filter((r) => activityIdentity(r) !== key);
        delete latest.attempts[key];
        latest.deadRows = [...latest.deadRows.filter((r) => activityIdentity(r) !== key), row].slice(-MEMORY_EVENT_DEAD_ROWS_MAX);
        latest.poisonRows += 1;
      } else {
        latest.attempts[key] = attempts;
      }
      await writeMemoryEventOutbox(latest);
      processed += 1;
      chunkSize = 100;
    }
  } finally {
    memoryEventOutboxDraining = false;
  }
  if (readMemoryEventOutbox().rows.length) scheduleMemoryEventOutboxRetry(60_000);
  return getMemoryEventOutboxStatus();
}

if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  void hydrateMemoryEventOutbox();
}

export async function recordActivityEvents(rows: MemoryEventInput[]): Promise<boolean> {
  return recordActivityEventsCore(rows, true);
}

async function verifyActivityEventRows(rows: MemoryEventInput[], observeFailure = false, budget?: ActivityCheckpointBudget, reconcileOnce = false): Promise<boolean> {
  const checkpointStartedAt = Date.now();
  if (!rows.length || rows.some((row) => !String(row?.payload?.original_text || '').length)) {
    if (observeFailure) reportRotationCheckpointFailure('prepare', { rows: rows.length, elapsedMs: Date.now() - checkpointStartedAt });
    return false;
  }
  const gameRows = rows.filter((row) => row.source_kind === 'gamecard_turn' || row.source_kind === 'coc_turn');
  if (gameRows.length && !gameEvidenceCheckpointRowsAreValid(gameRows)) {
    if (observeFailure) reportRotationCheckpointFailure('prepare', { rows: rows.length, elapsedMs: Date.now() - checkpointStartedAt });
    return false;
  }
  try {
    for (const aiId of [...new Set(rows.map((row) => row.ai_id).filter(Boolean))]) {
      const expectedRows = rows.filter((row) => row.ai_id === aiId);
      const refs = [...new Set(expectedRows.map((row) => row.source_ref))];
      const found = new Map<string, Record<string, unknown>>();
      for (let i = 0; i < refs.length; i += 120) {
        const read = (signal: AbortSignal) => {
          const query = supabase.from('memory_events')
            .select('source_ref,source_kind,payload')
            .eq('ai_id', aiId)
            .in('source_ref', refs.slice(i, i + 120))
            .abortSignal(signal);
          // Only the added uncertain-commit reconciliation disables SDK retries.
          return reconcileOnce ? query.retry(false) : query;
        };
        const { data, error, status } = budget
          ? await runActivityCheckpointRequest(budget, read)
          : await read(AbortSignal.timeout(6000));
        if (error) {
          noteV2Failure(error);
          if (observeFailure) reportRotationCheckpointFailure('readback', { rows: expectedRows.length, found: found.size, elapsedMs: Date.now() - checkpointStartedAt, error, status });
          return false;
        }
        for (const row of (data as any[]) || []) {
          found.set(`${String(row.source_kind || '')}\t${String(row.source_ref || '')}`, row?.payload || {});
        }
      }
      let failureStage: 'readback-missing' | 'readback-mismatch' = 'readback-mismatch';
      if (expectedRows.some((row) => {
        const remotePayload = found.get(`${row.source_kind}\t${row.source_ref}`);
        if (!remotePayload) { failureStage = 'readback-missing'; return true; }
        if (row.source_kind === 'gamecard_turn' || row.source_kind === 'coc_turn') {
          return !gameEvidenceFramePayloadMatches(row.payload, remotePayload);
        }
        return String(remotePayload.original_text || '') !== String(row.payload?.original_text || '');
      })) {
        if (observeFailure) reportRotationCheckpointFailure(failureStage, { rows: expectedRows.length, found: found.size, elapsedMs: Date.now() - checkpointStartedAt });
        return false;
      }
    }
    return true;
  } catch (e) {
    noteV2Failure(e);
    if (observeFailure) reportRotationCheckpointFailure('readback', { rows: rows.length, elapsedMs: Date.now() - checkpointStartedAt, error: e });
    return false;
  }
}

/**
 * 剧情卡/COC每个完整回合的原件先落本机待核验账，再写云端并逐字读回。
 * 后一轮成功不会覆盖前一轮失败；刷新页面后待核验账仍在。全程零模型。
 */
export async function stageCheckpointedGameActivityEvents(rows: MemoryEventInput[]): Promise<boolean> {
  const clean = cleanActivityRows(rows).filter((row) => row.source_kind === 'gamecard_turn' || row.source_kind === 'coc_turn');
  if (!rows.length) return true;
  if (clean.length !== rows.length || !gameEvidenceCheckpointRowsAreValid(clean)) {
    await stageGameEvidenceCheckpointRows(rows);
    return false;
  }
  return stageGameEvidenceCheckpointRows(clean);
}

export async function recordCheckpointedGameActivityEvents(
  rows: MemoryEventInput[],
  options?: { alreadyStaged?: boolean },
): Promise<boolean> {
  const clean = cleanActivityRows(rows).filter((row) => row.source_kind === 'gamecard_turn' || row.source_kind === 'coc_turn');
  if (!rows.length) return true;
  if (clean.length !== rows.length || !gameEvidenceCheckpointRowsAreValid(clean)) {
    if (!options?.alreadyStaged) await stageGameEvidenceCheckpointRows(rows);
    return false;
  }
  if (!options?.alreadyStaged && !(await stageGameEvidenceCheckpointRows(clean))) return false;
  for (let i = 0; i < clean.length; i += 80) {
    if (!(await recordActivityEventsCore(clean.slice(i, i + 80), true))) return false;
  }
  if (!(await verifyActivityEventRows(clean))) return false;
  return clearVerifiedGameEvidenceCheckpointRows(clean);
}

/**
 * 同行角色自动换血前，合并跨刷新待核验完整回合与当前局部回合，逐字确认后才放行。
 * 保护账超限或本地存储不可用时失败关闭，只延后自动换血；用户手动换窗语义不受影响。
 */
export async function ensurePendingGameActivityCheckpoint(
  aiId: string,
  currentRows: MemoryEventInput[],
  options?: { forceProbe?: boolean; currentRoleOnly?: boolean },
): Promise<boolean> {
  const startedAt = Date.now();
  const budget = options?.forceProbe === true ? createActivityCheckpointBudget() : undefined;
  const expired = () => !!budget && Date.now() >= budget.deadlineAt;
  const run = async (): Promise<boolean> => {
    const cleanCurrent = cleanActivityRows(currentRows)
      .filter((row) => row.source_kind === 'gamecard_turn' || row.source_kind === 'coc_turn');
    if (currentRows.length && (cleanCurrent.length !== currentRows.length
      || !gameEvidenceCheckpointRowsAreValid(cleanCurrent))) {
      await stageGameEvidenceCheckpointRows(currentRows, budget?.deadlineAt);
      return false;
    }
    if (!(await stageGameEvidenceCheckpointRows(cleanCurrent, budget?.deadlineAt))) return false;
    if (expired()) return false;

    // 同标签页已有写入会在store的串行tail结束后调用这里；IDB原子变更同时避免多标签误覆盖。
    // 最多收敛三轮并发新增，仍有新账就保守延后这次自动换血；三轮共用同一截止时间。
    for (let pass = 0; pass < 3; pass++) {
      const snapshot = await readGameEvidenceCheckpointPending();
      if (expired()) return false;
      if (!snapshot || gameEvidenceCheckpointBlocksRole(snapshot, aiId, options?.currentRoleOnly === true)) return false;
      const pending = gameEvidenceCheckpointRowsForAi(snapshot, aiId) as MemoryEventInput[];
      if (!pending.length) return true;
      if (!gameEvidenceCheckpointRowsAreValid(pending)) return false;
      if (!(await ensureActivityEventCheckpoint(pending, options, budget))) return false;
      if (expired()) return false;
      if (!(await clearVerifiedGameEvidenceCheckpointRows(pending, budget?.deadlineAt))) return false;
    }
    const latest = await readGameEvidenceCheckpointPending();
    return !expired() && !!latest && !gameEvidenceCheckpointBlocksRole(latest, aiId, options?.currentRoleOnly === true)
      && gameEvidenceCheckpointRowsForAi(latest, aiId).length === 0;
  };
  if (!budget) return run();
  try { return await runActivityCheckpointOperation(budget, run); }
  catch (error) {
    reportRotationCheckpointFailure('prepare', { rows: currentRows.length, elapsedMs: Date.now() - startedAt, error });
    return false;
  }
}

/**
 * 对已经机械组装好的共同活动原件做零模型落盘与远端读回核验。
 * 游戏同行和普通聊天共用这一条检查点，避免各自另造一套“写了但没确认”的换血许可。
 */
export async function ensureActivityEventCheckpoint(
  rows: MemoryEventInput[],
  options?: { forceProbe?: boolean },
  sharedBudget?: ActivityCheckpointBudget,
): Promise<boolean> {
  // One deadline covers every write, uncertain-commit check and final readback; no batch renews it.
  const budget = options?.forceProbe === true ? sharedBudget || createActivityCheckpointBudget() : undefined;
  const clean = cleanActivityRows(rows);
  if (!rows.length) return true;
  if (clean.length !== rows.length) {
    if (options?.forceProbe === true) reportRotationCheckpointFailure('prepare', { rows: rows.length, found: clean.length, elapsedMs: 0 });
    return false;
  }
  const forgotten = () => !!budget && clean.some((row) => forgottenActivityMessageIds.has(String(row.source_ref))
    || forgottenActivityMessageIds.has(String(row.payload?.source_msg_id || '')));
  for (let i = 0; i < clean.length; i += 80) {
    if (forgotten()) return false;
    const chunk = clean.slice(i, i + 80);
    const attempt = budget ? { budget, unknownCommit: false } : undefined;
    const written = await recordActivityEventsCore(chunk, true, options?.forceProbe === true, attempt);
    if (forgotten()) return false;
    // A lost acknowledgement is not proof that the upsert was lost. Read this exact chunk once,
    // without another write or clearing the existing failure outbox (which may contain newer text).
    if (!written && !(attempt?.unknownCommit && await verifyActivityEventRows(chunk, true, budget, true))) return false;
  }
  const verified = await verifyActivityEventRows(clean, options?.forceProbe === true, budget);
  return verified && !forgotten();
}

/**
 * 自动换血前的零模型原件检查点。
 *
 * 聊天气泡本来就会旁路写进同一套 memory_events；这里把本轮尚未整理的原话按原消息 ID
 * 幂等补写一次，再从远端读回逐条核验。核验成功只证明“原件已经安全在共同时间线里”，
 * 不推进 12→8 蒸馏游标；后续普通后台整理仍会让当前角色亲自提炼长期记忆。
 */
export async function ensureMessageActivityCheckpoint(
  messages: ActivityMessageInput[],
  participantAiIds: string[],
  options?: { forceProbe?: boolean },
): Promise<boolean> {
  // 普通补账只取近14天，避免换机/导入时扫几万条；换血检查点面对的是当前已加载、尚未整理的
  // 有界窗口，不能因年龄漏掉仍未蒸馏的原话。写入再切成小批，长对话也不制造超大请求。
  const rows = messages.flatMap((message) => messageActivityEvents(message, participantAiIds, Number.POSITIVE_INFINITY));
  return ensureActivityEventCheckpoint(rows, options);
}

function messageActivityEvents(message: ActivityMessageInput, participantAiIds: string[], maxAgeDays = 14): MemoryEventInput[] {
  if (!message?.id || (message.role !== 'user' && message.role !== 'assistant')) return [];
  // 二三一〇批：⚠️换血暂停/报错提示等系统横幅带 isSystem 标记，不是真实相处，不进共同活动账本
  // （此前只滤了带receipts的和纯括号短语，横幅穿透后时间线聊天段整段是同一句系统提示）。
  // 换血检查点与本写入器同源用本函数，跳过后两侧对称，不会因缺横幅行错卡换血。
  if (message.isSystem) return [];
  if (forgottenActivityMessageIds.has(String(message.id))) return [];
  const ts = Number(message.timestamp || Date.now());
  // 恢复/换机导入可能一次落几万条旧消息；共同账本只负责近期连续性，不在导入时制造请求风暴。
  if (!Number.isFinite(ts) || Date.now() - ts > maxAgeDays * 86400000) return [];
  if (Array.isArray(message.receipts) && message.receipts.length) return []; // 系统动作小回执不伪装成真实相处
  const originalText = typeof message.content === 'string' ? message.content.trim() : '';
  const body = originalText.replace(/\s+/g, ' ');
  const mediaNote = Array.isArray(message.images) && message.images.length ? ` [${message.images.length}张图片]` : '';
  const summary = `${body}${mediaNote}`.trim();
  if (!summary || (/^（[^（）]{1,120}）$/.test(summary) && message.role === 'assistant')) return [];
  const ids = [...new Set(participantAiIds.filter(Boolean))];
  if (!ids.length) return [];
  const isRoom = !!message.roomId;
  return ids.map((aiId) => ({
    ai_id: aiId,
    event_type: isRoom ? 'group_chat' : 'chat',
    event_at: new Date(ts).toISOString(),
    source_kind: isRoom ? 'group_message' : 'chat_message',
    source_ref: String(message.id),
    room_id: message.roomId || null,
    actor_role: message.role || null,
    summary,
    importance: 1,
    eligible_for_memory: false,
    // summary 是时间线展示摘要（统一入口会封顶1200字）；original_text 是跨设备蒸馏原件。
    // 两者分开后，长倾诉不会因为手机/电脑不在同一份 IDB 而只剩开头一截。
    payload: {
      source_msg_id: message.id,
      speaker_ai_id: message.aiId || null,
      participant_ai_ids: ids,
      original_text: `${originalText}${mediaNote}`.trim(),
    },
  }));
}

export async function recordMessageActivity(
  message: ActivityMessageInput,
  participantAiIds: string[],
): Promise<void> {
  const rows = messageActivityEvents(message, participantAiIds);
  if (!rows.length || await recordActivityEvents(rows)) return;
  // 本机消息已经先落IDB；瞬时网络抖动时原身份再补一次，upsert不会重复。
  // 仍失败也不丢源数据，回前台的syncRecentMemoryEventsV2会继续从IDB自愈。
  await new Promise((resolve) => setTimeout(resolve, 350));
  await recordActivityEvents(rows);
}

let recentEventSyncInFlight: Promise<number> | null = null;
const RECENT_EVENT_SYNC_KEY = 'pgy-memory-v2-recent-sync-v1';
function compactHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
function eventRowsFingerprint(rows: MemoryEventInput[]): string {
  return compactHash(rows.map((row) =>
    `${row.ai_id}|${row.source_kind}|${row.source_ref}|${row.event_at}|${row.summary}|${compactHash(String(row.payload?.original_text || ''))}`
  ).join('\u001f'));
}

// 补账只写真正缺失的身份行。查询失败时退回幂等upsert全批，宁可多一次无害更新，也不漏掉共同经历。
async function missingActivityRows(rows: MemoryEventInput[]): Promise<MemoryEventInput[]> {
  if (!rows.length) return [];
  const lifetime = beginPageCheck();
  try {
    const existing = new Set<string>();
    const refs = [...new Set(rows.map((row) => row.source_ref))];
    for (let i = 0; i < refs.length; i += 120) {
      if (!lifetime.active()) throw new DOMException('Memory backfill left its page', 'AbortError');
      const { data, error } = await supabase.from('memory_events')
        .select('ai_id,source_kind,source_ref')
        .in('source_ref', refs.slice(i, i + 120))
        .abortSignal(AbortSignal.timeout(6000));
      if (!lifetime.active()) throw new DOMException('Memory backfill left its page', 'AbortError');
      if (error) throw error;
      for (const row of (data as any[]) || []) existing.add(activityIdentity(row));
    }
    return rows.filter((row) => !existing.has(activityIdentity(row)));
  } catch {
    if (!lifetime.active()) throw new DOMException('Memory backfill left its page', 'AbortError');
    return rows;
  } finally {
    lifetime.finish();
  }
}

/**
 * 回前台快速自愈：只检查最近一小段本机聊天；内容指纹没变化就零写入，
 * 写失败不记指纹、下次继续重试。与12小时老数据补账分工，不新增outbox/表/模型调用。
 */
export async function syncRecentMemoryEventsV2(limit = 36): Promise<number> {
  if (!v2Allowed() || typeof window === 'undefined') return 0;
  if (recentEventSyncInFlight) return recentEventSyncInFlight;
  recentEventSyncInFlight = (async () => {
    try {
      const [{ cacheGetRecentMessages }, { useAppStore }] = await Promise.all([import('./cache'), import('../stores/appStore')]);
      const messages = await cacheGetRecentMessages<ActivityMessageInput>(Math.max(12, Math.min(80, limit)));
      const rooms = useAppStore.getState().rooms || [];
      const roomMembers = new Map(rooms.map((room: any) => [String(room.id), Array.isArray(room.memberIds) ? room.memberIds : []]));
      const rows: MemoryEventInput[] = [];
      for (const message of messages) {
        const participants = message.roomId
          ? ((roomMembers.get(String(message.roomId)) || []) as string[])
          : [message.aiId || 'companion'];
        rows.push(...messageActivityEvents(message, participants));
      }
      if (!rows.length) return 0;
      const fingerprint = eventRowsFingerprint(rows);
      if (localStorage.getItem(RECENT_EVENT_SYNC_KEY) === fingerprint) return 0;
      let written = 0;
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        if (!(await recordActivityEvents(chunk))) return 0;
        written += chunk.length;
      }
      localStorage.setItem(RECENT_EVENT_SYNC_KEY, fingerprint);
      return written;
    } catch (e) {
      noteV2Failure(e);
      return 0;
    }
  })();
  try {
    return await recentEventSyncInFlight;
  } finally {
    recentEventSyncInFlight = null;
  }
}

// 八〇〇批·证据链瘦身：蒸馏积压后一批可达300+条消息，过去每条新记忆都全量连整批证据边，
// 一次蒸馏就写下几千行 memory_sources_v2（一周暴涨1.7万行/5MB）。回溯出处用"首尾+均匀抽样"
// 最多32条足够；删除安全不受影响——chatForget 对蒸馏记忆另有 source_id 时间范围兜底，
// 不靠证据边也能找到派生记忆（见 server/src/chatForget.ts 的 distillRange）。
export const EVIDENCE_LINKS_MAX_PER_MEMORY = 32;
export function sampleEvidenceIds(rawIds: unknown[]): string[] {
  const ids = [...new Set(rawIds.map(String))];
  if (ids.length <= EVIDENCE_LINKS_MAX_PER_MEMORY) return ids;
  const picked = new Set<string>();
  const step = (ids.length - 1) / (EVIDENCE_LINKS_MAX_PER_MEMORY - 1);
  for (let i = 0; i < EVIDENCE_LINKS_MAX_PER_MEMORY; i += 1) picked.add(ids[Math.round(i * step)]);
  return [...picked];
}

export async function attachMemoryEvidence(aiId: string, rows: any[]): Promise<void> {
  if (!v2Allowed() || !rows.length) return;
  const batches = rows.filter((r) => r?.source_id && Array.isArray(r?._sourceMsgIds) && r._sourceMsgIds.length);
  if (!batches.length) return;
  try {
    const refs = [...new Set(batches.map((r) => String(r.source_id)))];
    const sampledByRef = new Map(batches.map((r) => [String(r.source_id), sampleEvidenceIds(r._sourceMsgIds)]));
    const msgIds = [...new Set([...sampledByRef.values()].flat())];
    const [{ data: items, error: ie }, { data: events, error: ee }] = await Promise.all([
      supabase.from('memory_items_v2').select('id,source_ref').eq('ai_id', aiId).in('source_ref', refs)
        .abortSignal(AbortSignal.timeout(6000)),
      supabase.from('memory_events').select('id,source_ref,source_kind,event_at,summary').eq('ai_id', aiId).in('source_ref', msgIds)
        .abortSignal(AbortSignal.timeout(6000)),
    ]);
    if (ie || ee) { noteV2Failure(ie || ee); return; }
    const eventByMsg = new Map((events || []).map((e: any) => [String(e.source_ref), e]));
    const batchByRef = new Map(batches.map((b) => [String(b.source_id), b]));
    const links: any[] = [];
    for (const item of (items || []) as any[]) {
      const batch = batchByRef.get(String(item.source_ref));
      if (!batch) continue;
      for (const msgId of (sampledByRef.get(String(item.source_ref)) || [])) {
        const ev: any = eventByMsg.get(msgId);
        links.push({
          ai_id: aiId,
          memory_id: item.id,
          event_id: ev?.id || null,
          source_kind: ev?.source_kind || (String(batch.source_id).startsWith('distill-room:') ? 'group_message' : 'chat_message'),
          source_ref: msgId,
          source_msg_id: msgId,
          source_start_at: batch._sourceStartAt || null,
          source_end_at: batch._sourceEndAt || null,
          excerpt: String(ev?.summary || '').slice(0, 500) || null,
        });
      }
    }
    if (links.length) {
      const { error } = await supabase.from('memory_sources_v2').upsert(links, {
        onConflict: 'memory_id,source_kind,source_ref', ignoreDuplicates: true,
      }).abortSignal(AbortSignal.timeout(6000));
      if (error) noteV2Failure(error);
    }
  } catch (e) { noteV2Failure(e); }
}

/**
 * 同一句记忆在另一段经历里再次被写到时，不制造第二张重复卡，而给旧记忆追加一次“复现证据”。
 * source_id 相同的幂等重跑不会调用这里；RPC/新字段未部署时静默略过，不影响旧写入。
 */
export async function observeRepeatedMemoryV2(aiId: string, rows: any[]): Promise<void> {
  if (!v2Allowed() || !rows.length) return;
  const usable = rows.map((r) => ({
    fp: String(r?.content || '').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\s+/g, '')
      .replace(/[，。！？、,.!?；;：:~～\-—…]+$/u, '').toLowerCase(),
    ref: String(r?.source_id || ''),
  })).filter((r) => r.fp && r.ref && r.ref !== 'manual' && r.ref !== 'roam');
  if (!usable.length) return;
  try {
    const { error } = await supabase.rpc('observe_memory_v2', {
      p_ai_id: aiId,
      p_fingerprints: usable.map((r) => r.fp),
      p_source_refs: usable.map((r) => r.ref),
      p_seen_at: new Date().toISOString(),
    }).abortSignal(AbortSignal.timeout(6000));
    if (error) noteV2Failure(error);
  } catch (e) { noteV2Failure(e); }
}

/**
 * 写入前做一次保守的“同一件事换了近似说法”判断。
 * 数据库只会在相似度很高且来源不同的时候把它计作复现；失败则返回空集，绝不吞掉新记忆。
 */
export async function preflightRepeatedMemoriesV2(aiId: string, rows: any[]): Promise<Set<number>> {
  if (!v2Allowed() || !rows.length) return new Set();
  try {
    const { data, error } = await supabase.rpc('preflight_memory_recurrence_v2', {
      p_ai_id: aiId,
      p_contents: rows.map((r) => String(r?.content || '')),
      p_source_refs: rows.map((r) => String(r?.source_id || '')),
      p_seen_at: new Date().toISOString(),
    }).abortSignal(AbortSignal.timeout(6000));
    if (error) { noteV2Failure(error); return new Set(); }
    return new Set((Array.isArray(data) ? data : []).map(Number).filter(Number.isFinite));
  } catch (e) { noteV2Failure(e); return new Set(); }
}

export async function fetchMemoryItemsV2(opts: {
  aiId?: string;
  status?: MemoryStatus;
  pinned?: boolean;
  kinds?: MemoryKind[];
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<MemoryV2Item[] | null> {
  if (!v2Allowed()) return null;
  try {
    let q = supabase.from('memory_items_v2').select('*')
      .eq('status', opts.status || 'active')
      .order('event_at', { ascending: false })
      .range(opts.offset || 0, (opts.offset || 0) + Math.max(1, Math.min(300, opts.limit || 120)) - 1);
    if (opts.aiId) q = q.eq('ai_id', opts.aiId);
    if (typeof opts.pinned === 'boolean') q = q.eq('pinned', opts.pinned);
    if (opts.kinds?.length) q = q.in('kind', opts.kinds);
    if (opts.search?.trim()) q = q.ilike('content', `%${opts.search.trim().replace(/[%_]/g, '')}%`);
    const { data, error } = await q;
    if (error) { noteV2Failure(error); return null; }
    return (data || []) as MemoryV2Item[];
  } catch (e) { noteV2Failure(e); return null; }
}

/**
 * 稳定核心只放“已经形成、证据够、类型有用”的少量认识。
 * 旧导入/折叠摘要不能仅凭 importance=10 霸占核心；同一认知类型也设配额，避免八条全是“核心折叠”。
 * 所有被挡下的内容仍留在记忆库并可按需召回，不删除、不扩大 Claude 稳定前缀。
 */
export async function fetchStableCoreV2(aiId: string, limit: number): Promise<MemoryV2Item[] | null> {
  if (!v2Allowed()) return null;
  try {
    const cap = Math.max(1, Math.min(12, limit));
    const typeCounts = new Map<string, number>();
    const out: MemoryV2Item[] = [];
    const takeBalanced = (rows: MemoryV2Item[], perType: number, max: number) => {
      for (const row of rows) {
        if (out.length >= max) break;
        const type = row.cognitive_type || row.kind || 'other';
        if ((typeCounts.get(type) || 0) >= perType) continue;
        if (out.some((x) => x.id === row.id)) continue;
        out.push(row);
        typeCounts.set(type, (typeCounts.get(type) || 0) + 1);
      }
    };
    const schemaTypes = new Set<CognitiveType>([
      'self_model', 'relational', 'preference_boundary', 'prospective', 'semantic', 'procedural', 'reflective',
    ]);

    // 宽取、严筛：候选多取一些仅用于本地筛选，最终仍严格封顶 cap。
    const { data: deep, error: de } = await supabase.from('memory_items_v2').select('*')
      .eq('ai_id', aiId).eq('status', 'active').in('consolidation_stage', ['deep', 'schema'])
      .order('retention_score', { ascending: false }).order('event_at', { ascending: false })
      .order('id', { ascending: true }).limit(48);
    if (de && evolutionSchemaMissing(de)) {
      // 0016 尚未部署时兼容0015：旧钉位只作为临时兜底，不把聊天卡死。
      const { data: pins, error: pe } = await supabase.from('memory_items_v2').select('*')
        .eq('ai_id', aiId).eq('status', 'active').eq('pinned', true)
        .order('event_at', { ascending: false }).order('id', { ascending: true }).limit(Math.min(8, cap));
      if (pe) { noteV2Failure(pe); return null; }
      const legacyOut = [...((pins || []) as MemoryV2Item[])];
      if (legacyOut.length < cap) {
        const { data: stable, error: se } = await supabase.from('memory_items_v2').select('*')
          .eq('ai_id', aiId).eq('status', 'active').eq('pinned', false)
          .in('kind', ['anchor', 'relationship', 'preference', 'promise', 'fact'])
          .in('derived_kind', ['original', 'manual', 'distilled', 'evolved'])
          .order('importance', { ascending: false }).order('event_at', { ascending: false })
          .order('id', { ascending: true }).limit(cap - legacyOut.length);
        if (se) { noteV2Failure(se); return null; }
        legacyOut.push(...((stable || []) as MemoryV2Item[]));
      }
      return legacyOut;
    }
    if (de) { noteV2Failure(de); return null; } // 网络/鉴权等临时错误不冒充旧schema，交给稳定快照兜底
    const deepRows = ((deep || []) as MemoryV2Item[]).filter((row) => {
      if (isKnowledgeGapMemory(row.content) || isMemoryRetrievalState(row.content)) return false;
      const evidence = Number(row.evidence_count || 0);
      const native = ['original', 'manual', 'distilled', 'evolved'].includes(row.derived_kind);
      if (row.consolidation_stage === 'schema') {
        if (!schemaTypes.has(row.cognitive_type || 'episodic')) return false;
        if (row.derived_kind === 'folded') return false; // 机械折叠是索引，不冒充深层认识
        if (row.derived_kind === 'evolved') return evidence >= 2;
        return native && evidence >= 2;
      }
      return native && (evidence >= 1 || Number(row.activation_count || 0) >= 2 || Number(row.rehearsal_count || 0) >= 2);
    });
    takeBalanced(deepRows, 2, Math.min(8, cap));
    if (out.length < cap) {
      const { data: stable, error: se } = await supabase.from('memory_items_v2').select('*')
        .eq('ai_id', aiId).eq('status', 'active').in('consolidation_stage', ['settled', 'growing'])
        .in('kind', ['anchor', 'relationship', 'preference', 'promise', 'fact'])
        .in('derived_kind', ['original', 'manual', 'distilled', 'evolved'])
        .order('retention_score', { ascending: false }).order('importance', { ascending: false })
        .order('event_at', { ascending: false }).order('id', { ascending: true }).limit(48);
      if (se) { noteV2Failure(se); return null; }
      takeBalanced(((stable || []) as MemoryV2Item[]).filter((row) =>
        !isKnowledgeGapMemory(row.content) && !isMemoryRetrievalState(row.content)
        && (Number(row.evidence_count || 0) >= 1 || Number(row.activation_count || 0) >= 1 || Number(row.importance || 0) >= 8)
      ), 3, cap);
    }
    return out;
  } catch (e) { noteV2Failure(e); return null; }
}

export async function fetchMemorySources(memoryId: string): Promise<any[]> {
  if (!v2Allowed()) return [];
  try {
    const { data, error } = await supabase.from('memory_sources_v2').select('*').eq('memory_id', memoryId).order('created_at');
    if (error) { noteV2Failure(error); return []; }
    return data || [];
  } catch (e) { noteV2Failure(e); return []; }
}

export async function fetchUnifiedEvents(aiId: string, limit = 160, excludeTypes: string[] = []): Promise<any[] | null> {
  if (!v2Allowed()) return null;
  try {
    let q = supabase.from('memory_events').select('*').eq('ai_id', aiId);
    for (const t of excludeTypes) q = q.neq('event_type', t);
    const { data, error } = await q.order('event_at', { ascending: false }).limit(Math.max(1, Math.min(300, limit)));
    if (error) { noteV2Failure(error); return null; }
    return data || [];
  } catch (e) { noteV2Failure(e); return null; }
}

/** 明确追问某类活动时按类型取原事件，避免其它高频事件把目标类型挤出总候选窗。 */
export async function fetchUnifiedEventsByType(aiId: string, eventType: string, limit = 100, options?: { forceProbe?: boolean }): Promise<any[] | null> {
  if (!options?.forceProbe && !v2Allowed()) return null;
  const startedAt = Date.now();
  try {
    const read = () => supabase.from('memory_events').select('*')
      .eq('ai_id', aiId)
      .eq('event_type', eventType)
      .order('event_at', { ascending: false })
      .limit(Math.max(1, Math.min(300, limit)));
    // 手动换窗最后的共同时间线读取也包含 SDK 鉴权等待，不能在原件已核验后无限挂住。
    // 普通召回维持原退避/请求策略；显式检查点仍以真实读回结果为准，不把失败视为空历史。
    const { data, error, status } = options?.forceProbe
      ? await runActivityCheckpointRequest(createActivityCheckpointBudget(), signal => read().abortSignal(signal))
      : await read();
    if (error) {
      noteV2Failure(error);
      if (options?.forceProbe) reportRotationCheckpointFailure('readback', { rows: 0, elapsedMs: Date.now() - startedAt, error, status });
      return null;
    }
    return data || [];
  } catch (e) {
    noteV2Failure(e);
    if (options?.forceProbe) reportRotationCheckpointFailure('readback', { rows: 0, elapsedMs: Date.now() - startedAt, error: e });
    return null;
  }
}

export interface ExplicitActivityEvidence {
  excerpt: string;
  eventAt: string;
  sourceKind: string;
  sourceRef: string;
  actorRole: string | null;
  speakerAiId: string | null;
}

/**
 * 游戏助手／剧情卡的原文证据线。
 *
 * 只由“明确追忆／定义／原文”调用方触发；普通轮不会查。数据库侧先按角色、房间和来源收成
 * 最近 240 条，再在本机用真实话题词对 payload.original_text 排序，最终最多交 3 段主题摘录。
 * 这条线不调用模型、不扩大常驻历史，也不把游戏卡的状态载荷混进普通长期记忆。
 */
export async function fetchExplicitActivityEvidence(
  aiId: string,
  query: string,
  options?: { roomId?: string | null; limit?: number },
): Promise<ExplicitActivityEvidence[]> {
  if (!v2Allowed() || !aiId) return [];
  const terms = archiveRecallTerms(query, 10)
    .map((term) => term.normalize('NFKC').toLocaleLowerCase().trim())
    .filter((term) => term.length >= 2);
  if (!terms.length) return [];
  try {
    const cutoff = new Date(Date.now() - 180 * 86400000).toISOString();
    const sourceKinds = options?.roomId ? ['group_message'] : ['group_message', 'gamecard_turn', 'coc_turn'];
    // 三类各留候选槽，再统一评分；否则活跃群聊最近240条会把昨天的游戏原件整个挤出SQL窗口。
    const batches = await Promise.all(sourceKinds.map(async (sourceKind) => {
      let request = supabase.from('memory_events')
        .select('summary,event_at,source_kind,source_ref,actor_role,room_id,payload')
        .eq('ai_id', aiId)
        .eq('source_kind', sourceKind)
        .gte('event_at', cutoff);
      if (options?.roomId) request = request.eq('room_id', options.roomId);
      const { data, error } = await request
        .order('event_at', { ascending: false })
        .limit(options?.roomId ? 240 : sourceKind === 'group_message' ? 160 : 600)
        .abortSignal(AbortSignal.timeout(6000));
      if (error) throw error;
      return (data as any[]) || [];
    }));
    const scored = reassembleGameEvidenceRows(batches.flat()).map((row) => {
      const original = String(row?.payload?.original_text || '').trim();
      const summary = String(row?.summary || '').trim();
      const normalizedOriginal = original.normalize('NFKC').toLocaleLowerCase();
      const normalizedSummary = summary.normalize('NFKC').toLocaleLowerCase();
      const originalScore = terms.reduce((total, term) => total + (normalizedOriginal.includes(term) ? Math.min(6, term.length) : 0), 0);
      const summaryScore = terms.reduce((total, term) => total + (normalizedSummary.includes(term) ? Math.min(6, term.length) : 0), 0);
      return { row, original, summary, score: Math.max(originalScore, summaryScore), matchText: originalScore > 0 ? original : summary };
    }).filter((item) => item.score > 0 && (item.original || item.summary))
      .sort((a, b) => b.score - a.score
        || new Date(b.row.event_at).getTime() - new Date(a.row.event_at).getTime());
    const seen = new Set<string>();
    const out: ExplicitActivityEvidence[] = [];
    for (const item of scored) {
      const excerpt = memoryRecallExcerpt(item.matchText || item.original || item.summary, query, 420).trim();
      const fp = excerpt.replace(/\s+/g, '').toLocaleLowerCase();
      if (!fp || seen.has(fp)) continue;
      seen.add(fp);
      out.push({
        excerpt,
        eventAt: String(item.row.event_at || ''),
        sourceKind: String(item.row.source_kind || ''),
        sourceRef: String(item.row.source_ref || ''),
        actorRole: item.row.actor_role ? String(item.row.actor_role) : null,
        speakerAiId: item.row?.payload?.speaker_ai_id ? String(item.row.payload.speaker_ai_id) : null,
      });
      if (out.length >= Math.max(1, Math.min(3, options?.limit || 3))) break;
    }
    return out;
  } catch (error) {
    noteV2Failure(error);
    return [];
  }
}

/** 游戏内明确追问本局讲义/线索/原话时的专用点查；普通对局轮绝不调用。 */
export async function fetchExplicitGameSessionEvidence(
  aiId: string,
  query: string,
  sourceKind: 'gamecard_turn' | 'coc_turn',
  sessionKey: string,
  limit = 3,
): Promise<ExplicitActivityEvidence[]> {
  if (!v2Allowed() || !aiId || !sessionKey) return [];
  const terms = archiveRecallTerms(query, 10)
    .map((term) => term.normalize('NFKC').toLocaleLowerCase().trim())
    .filter((term) => term.length >= 2);
  if (!terms.length) return [];
  try {
    const { data, error } = await supabase.from('memory_events')
      .select('summary,event_at,source_kind,source_ref,actor_role,payload')
      .eq('ai_id', aiId)
      .eq('source_kind', sourceKind)
      .contains('payload', { session_key: sessionKey })
      .order('event_at', { ascending: false })
      .limit(600)
      .abortSignal(AbortSignal.timeout(6000));
    if (error) { noteV2Failure(error); return []; }
    const scored = reassembleGameEvidenceRows((data as any[]) || []).map((row) => {
      const original = String(row?.payload?.original_text || '').trim();
      const summary = String(row?.summary || '').trim();
      const normalizedOriginal = original.normalize('NFKC').toLocaleLowerCase();
      const normalizedSummary = summary.normalize('NFKC').toLocaleLowerCase();
      const originalScore = terms.reduce((total, term) => total + (normalizedOriginal.includes(term) ? Math.min(6, term.length) : 0), 0);
      const summaryScore = terms.reduce((total, term) => total + (normalizedSummary.includes(term) ? Math.min(6, term.length) : 0), 0);
      return { row, original, summary, score: Math.max(originalScore, summaryScore), matchText: originalScore > 0 ? original : summary };
    }).filter((item) => item.score > 0 && (item.original || item.summary))
      .sort((a, b) => b.score - a.score || new Date(b.row.event_at).getTime() - new Date(a.row.event_at).getTime());
    const out: ExplicitActivityEvidence[] = [];
    const seen = new Set<string>();
    for (const item of scored) {
      const excerpt = memoryRecallExcerpt(item.matchText || item.original || item.summary, query, 420).trim();
      const fp = excerpt.replace(/\s+/g, '').toLocaleLowerCase();
      if (!fp || seen.has(fp)) continue;
      seen.add(fp);
      out.push({
        excerpt,
        eventAt: String(item.row.event_at || ''),
        sourceKind: String(item.row.source_kind || ''),
        sourceRef: String(item.row.source_ref || ''),
        actorRole: item.row.actor_role ? String(item.row.actor_role) : null,
        speakerAiId: null,
      });
      if (out.length >= Math.max(1, Math.min(3, limit))) break;
    }
    return out;
  } catch (error) {
    noteV2Failure(error);
    return [];
  }
}

/**
 * 跨设备蒸馏只取共享游标之后最早的一小段私聊原话。升序+有界很重要：积压再大也从水位处逐块追，
 * 不能取“最新N条”后直接推进游标跨过中间原话；这是纯Supabase读取，不调用模型。
 */
export async function fetchChatEventsAfter(
  aiId: string,
  afterMs: number,
  limit = 80,
  afterRef = '',
): Promise<any[] | null> {
  if (!v2Allowed()) return null;
  try {
    const after = new Date(Math.max(0, Number(afterMs) || 0)).toISOString();
    const cap = Math.max(1, Math.min(300, limit));
    const sameAt: any[] = [];
    // 新版共享水位带 source_ref。先续完同一毫秒里尚未处理的消息，再取后续时间；这样批次恰好
    // 切在同毫秒事件中间时也不会被 .gt(event_at) 永久跳过。旧水位没有 ref，沿用原来的严格 gt。
    if (afterRef) {
      const { data, error } = await supabase.from('memory_events')
        .select('event_at,source_ref,actor_role,summary,payload')
        .eq('ai_id', aiId).eq('event_type', 'chat').eq('event_at', after)
        .gt('source_ref', afterRef).order('source_ref', { ascending: true }).limit(cap);
      if (error) { noteV2Failure(error); return null; }
      sameAt.push(...(data || []));
    }
    const remaining = cap - sameAt.length;
    if (remaining <= 0) return sameAt;
    const { data, error } = await supabase.from('memory_events')
      .select('event_at,source_ref,actor_role,summary,payload')
      .eq('ai_id', aiId).eq('event_type', 'chat').gt('event_at', after)
      .order('event_at', { ascending: true }).order('source_ref', { ascending: true })
      .limit(remaining);
    if (error) { noteV2Failure(error); return null; }
    return [...sameAt, ...(data || [])];
  } catch (e) { noteV2Failure(e); return null; }
}

export interface DistillLease {
  owner: string;
  sourceRef: string;
  expiresAt: number;
}

/**
 * 跨设备/云端蒸馏租约。memory_events 已有 (ai_id,source_kind,source_ref) 唯一身份，拿它做一枚
 * 不含正文的短租约：同一角色同一复合水位只有一个执行者能进入模型调用。崩溃后3分钟可按旧 owner
 * 原子接管；长文字整理按调用方实际预算延长租约。不删除租约，避免“先删后并发”的窄缝。
 */
export async function acquireDistillLease(
  aiId: string,
  cursor: number,
  cursorRef = '',
  roomId?: string,
  now = Date.now(),
  leaseMs = 3 * 60_000,
): Promise<DistillLease | null> {
  if (!v2Allowed() || !aiId) return null;
  const owner = globalThis.crypto?.randomUUID?.()
    || `web-${now.toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const scope = roomId ? `room-${compactHash(roomId)}` : 'solo';
  const sourceRef = `distill-claim:${scope}:${Math.max(0, Number(cursor) || 0)}:${compactHash(cursorRef)}`;
  const expiresAt = now + Math.max(3 * 60_000, Math.min(820_000, leaseMs));
  const payload = { owner, expires_at: expiresAt, cursor_ts: cursor, cursor_ref: cursorRef, scope };
  const row = {
    ai_id: aiId,
    event_type: 'distill_claim',
    event_at: new Date(now).toISOString(),
    source_kind: 'distill_claim',
    source_ref: sourceRef,
    room_id: roomId || null,
    actor_role: null,
    summary: '分布式蒸馏租约（不含正文）',
    importance: 0,
    eligible_for_memory: false,
    payload,
  };
  try {
    const inserted = await supabase.from('memory_events').insert(row).select('id,payload').maybeSingle();
    if (!inserted.error && (inserted.data as any)?.payload?.owner === owner) {
      return { owner, sourceRef, expiresAt };
    }
    const current = await supabase.from('memory_events').select('id,payload')
      .eq('ai_id', aiId).eq('source_kind', 'distill_claim').eq('source_ref', sourceRef).maybeSingle();
    if (current.error || !current.data) return null;
    const oldOwner = String((current.data as any)?.payload?.owner || '');
    const oldExpiry = Number((current.data as any)?.payload?.expires_at || 0);
    if (!oldOwner || oldExpiry > now) return null;
    // contains(owner) 会在 PostgreSQL 行锁释放后重新核谓词；两个接管者只有一个能改中。
    const takeover = await supabase.from('memory_events').update({ event_at: row.event_at, payload })
      .eq('id', (current.data as any).id).contains('payload', { owner: oldOwner })
      .select('payload').maybeSingle();
    return !takeover.error && (takeover.data as any)?.payload?.owner === owner
      ? { owner, sourceRef, expiresAt } : null;
  } catch (e) {
    noteV2Failure(e);
    return null;
  }
}

/** 按数据库里已经建立的证据边取少量邻居；不做全库扫描，不调用模型。 */
export async function fetchLinkedMemoriesV2(
  aiId: string,
  legacyIds: Array<string | number>,
  limit = 4,
  signal?: AbortSignal,
): Promise<any[]> {
  if (!v2Allowed() || !legacyIds.length) return [];
  try {
    const numericIds = legacyIds.map(Number).filter(Number.isFinite);
    if (!numericIds.length) return [];
    const { data: seeds, error: se } = await supabase.from('memory_items_v2').select('id,legacy_id')
      .eq('ai_id', aiId).eq('status', 'active').in('legacy_id', numericIds)
      .abortSignal(signal || AbortSignal.timeout(6000));
    if (se || !seeds?.length) { if (se) noteV2Failure(se); return []; }
    const seedIds = seeds.map((s: any) => s.id);
    const [{ data: fromRows, error: fe }, { data: toRows, error: te }] = await Promise.all([
      supabase.from('memory_links_v2').select('from_memory_id,to_memory_id,relation,weight').eq('ai_id', aiId).in('from_memory_id', seedIds).order('weight', { ascending: false }).limit(24).abortSignal(signal || AbortSignal.timeout(6000)),
      supabase.from('memory_links_v2').select('from_memory_id,to_memory_id,relation,weight').eq('ai_id', aiId).in('to_memory_id', seedIds).order('weight', { ascending: false }).limit(24).abortSignal(signal || AbortSignal.timeout(6000)),
    ]);
    if (fe || te) { noteV2Failure(fe || te); return []; }
    const seedSet = new Set(seedIds.map(String));
    const relationRank: Record<string, number> = {
      fulfilled_by: 10, contradicts: 9, updates: 9, same_event: 8, next_context: 8,
      reflects_on: 7, supports: 7, emotional_echo: 6, consolidated_into: 5, evidenced_by: 5,
    };
    const neighbors = [...(fromRows || []), ...(toRows || [])].map((l: any) => ({
      id: seedSet.has(String(l.from_memory_id)) ? l.to_memory_id : l.from_memory_id,
      relation: l.relation,
      score: (relationRank[l.relation] || 0) + Number(l.weight || 0),
    })).filter((x) => !seedSet.has(String(x.id))).sort((a, b) => b.score - a.score);
    const bestById = new Map<string, typeof neighbors[number]>();
    for (const n of neighbors) if (!bestById.has(String(n.id))) bestById.set(String(n.id), n);
    const ids = [...bestById.values()].slice(0, Math.max(1, Math.min(8, limit))).map((x) => x.id);
    if (!ids.length) return [];
    const { data, error } = await supabase.from('memory_items_v2')
      .select('id,legacy_id,content,importance,event_at,source_ref,source_kind,derived_kind,legacy_category,consolidation_stage')
      .eq('ai_id', aiId).eq('status', 'active').in('id', ids)
      .abortSignal(signal || AbortSignal.timeout(6000));
    if (error) { noteV2Failure(error); return []; }
    const order = new Map(ids.map((id, i) => [String(id), i]));
    return (data || []).sort((a: any, b: any) => (order.get(String(a.id)) || 0) - (order.get(String(b.id)) || 0))
      .map((m: any) => ({ id: m.legacy_id, v2Id: m.id, content: m.content, importance: m.importance,
        created_at: m.event_at, source_id: m.source_ref, source_kind: m.source_kind,
        category: m.legacy_category, derived_kind: m.derived_kind,
        relation: bestById.get(String(m.id))?.relation }));
  } catch (e) { noteV2Failure(e); return []; }
}

function dedupeContinuityFieldText(raw: unknown, maxChars: number, seenClauses: Set<string>): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  const clauses = value.split(/(?:[；;。\n]+|\s+·\s+)/u).map((part) => part.trim()).filter(Boolean);
  const kept: string[] = [];
  for (const clause of clauses) {
    const core = clause.replace(/（这趟还：[^）]*）\s*$/u, '').replace(/[\s，,、：:！!？?~～…·“”"'（）()【】\[\]]+/gu, '').toLowerCase();
    if (!core || seenClauses.has(core)) continue;
    seenClauses.add(core);
    kept.push(clause);
  }
  return kept.join('；').slice(0, maxChars);
}

/** 新窗口/跨板块只带一张紧凑接力卡；这是事实背景，不是角色扮演指令。 */
export async function fetchContinuityCardV2(aiId: string): Promise<string> {
  if (!v2Allowed()) return '';
  try {
    const { data, error } = await supabase.from('memory_continuity_cards').select('*').eq('ai_id', aiId).maybeSingle();
    if (error || !data) { if (error) noteV2Failure(error); return ''; }
    const seenClauses = new Set<string>();
    const loops = Array.isArray(data.open_loops) ? data.open_loops : [];
    const loopRaw = loops.slice(0, 3).map((x: any) => typeof x === 'string' ? x : x?.content).filter(Boolean).join('；');
    const focusText = dedupeContinuityFieldText(data.current_focus, 180, seenClauses);
    const recentText = dedupeContinuityFieldText(data.recent_summary, 240, seenClauses);
    const relationText = dedupeContinuityFieldText(data.relationship_summary, 220, seenClauses);
    const loopText = dedupeContinuityFieldText(loopRaw, 220, seenClauses);
    const parts = [
      focusText ? `眼下仍在延续：${focusText}` : '',
      recentText ? `最近共同经历：${recentText}` : '',
      relationText ? `已经形成的相处认识：${relationText}` : '',
      loopText ? `尚未走完：${loopText}` : '',
    ].filter(Boolean);
    // B19·D-1 #5：括注缩短，语义不变（只当共同生活背景、不必复述）。
    return parts.length ? `（跨窗口接力卡·共同生活背景，不必复述：\n${parts.join('\n')}）` : '';
  } catch (e) { noteV2Failure(e); return ''; }
}

/**
 * 老版本已经发生过的近期聊天也补进共同时间线，并回连到蒸馏记忆来源。
 * 每台设备12小时最多一次、最多600条，避免手机和2G服务器吃不消。
 */
export async function backfillRecentMemoryEventsV2(): Promise<number> {
  if (!v2Allowed() || typeof window === 'undefined') return 0;
  const key = 'pgy-memory-v2-evidence-backfill-v3-at';
  const previous = Number(localStorage.getItem(key) || 0);
  if (Date.now() - previous < 12 * 3600_000) return 0;
  const reservation = String(Date.now());
  localStorage.setItem(key, reservation);
  // A late IDB continuation belongs to the page that started this backfill.
  // The transport's cancelled-navigation gate may reopen for new work before
  // pagehide; that must not revive this abandoned operation.
  const lifetime = beginPageCheck();
  let reservationReleased = false;
  const releaseReservation = () => {
    if (reservationReleased) return;
    reservationReleased = true;
    try { if (localStorage.getItem(key) === reservation) localStorage.removeItem(key); } catch { /* leave the original retry gate intact if storage fails */ }
  };
  window.addEventListener('beforeunload', releaseReservation);
  window.addEventListener('pagehide', releaseReservation);
  try {
    const [{ cacheGetRecentMessages, cacheGetRoomMessagesSince, cacheGet }, { useAppStore }] = await Promise.all([import('./cache'), import('../stores/appStore')]);
    if (!lifetime.active()) return 0;
    const rooms = useAppStore.getState().rooms || [];
    const roomMembers = new Map(rooms.map((r: any) => [String(r.id), Array.isArray(r.memberIds) ? r.memberIds : []]));
    // 群聊原事件召回本来就是30天；历史补账也用同一窗口，才能覆盖已核实的45条旧assistant缺行。
    // 单聊仍由 messageActivityEvents 默认14天闸约束，不借机扩大。
    const cutoff = Date.now() - 30 * 86400000;
    const messages = await cacheGetRecentMessages<any>(600);
    if (!lifetime.active()) return 0;
    const quickMessages = messages.slice(-36);
    const known = new Set(messages.map((m: any) => String(m?.id || '')));
    // 每个现存房间单独按时间窗扫描；群聊再少也不会被全局高频单聊挤走。
    const roomScans = await Promise.all(rooms.map(async (room: any) => {
      try { return await cacheGetRoomMessagesSince<any>(String(room.id), cutoff, 2000); }
      catch { return []; }
    }));
    if (!lifetime.active()) return 0;
    for (const scan of roomScans) {
      for (const message of scan) {
        const id = String(message?.id || '');
        if (id && !known.has(id)) { messages.push(message); known.add(id); }
      }
    }
    // 当场速记已经保存了精确消息ID；即使活跃聊天很多、目标消息挤出“最近600条”，也按ID点查补回。
    // 本机一条消息都没有（新设备/刚清库首开）时，点查只能在空缓存里按 ID 找，必然一无所获：
    // 不为此多领一次数据库令牌、多发一次 400 行查询。
    if (known.size > 0) try {
      const { data: targets } = await supabase.from('memory_items_v2').select('source_ref')
        .eq('status', 'active').like('source_ref', 'turngate:%').order('event_at', { ascending: false }).limit(400);
      if (!lifetime.active()) return 0;
      const ids = [...new Set((targets || []).map((x: any) => String(x.source_ref || '').replace(/^turngate:/, '')))]
        .filter((id) => id && !known.has(id));
      for (let i = 0; i < ids.length; i += 50) {
        const found = await Promise.all(ids.slice(i, i + 50).map((id) => cacheGet<any>('messages', id).catch(() => undefined)));
        if (!lifetime.active()) return 0;
        for (const m of found) if (m?.id && !known.has(String(m.id))) { messages.push(m); known.add(String(m.id)); }
      }
    } catch { /* 旧表/RPC不可用时只补最近消息 */ }
    if (!lifetime.active()) return 0;
    const rows: MemoryEventInput[] = [];
    for (const m of messages) {
      const ts = Number(m?.timestamp || 0);
      if (!m?.id || ts < cutoff) continue;
      const members = m.roomId
        ? (roomMembers.get(String(m.roomId)) || [])
        : [m.aiId || 'companion'];
      rows.push(...messageActivityEvents(m, members as string[], m.roomId ? 30 : 14));
    }
    const quickRows: MemoryEventInput[] = [];
    for (const m of quickMessages) {
      const members = m.roomId
        ? (roomMembers.get(String(m.roomId)) || [])
        : [m.aiId || 'companion'];
      quickRows.push(...messageActivityEvents(m, members as string[]));
    }
    const pendingRows = await missingActivityRows(rows);
    if (!lifetime.active()) return 0;
    let written = 0;
    let allWritten = true;
    for (let i = 0; i < pendingRows.length; i += 200) {
      if (!lifetime.active()) return written;
      if (await recordActivityEvents(pendingRows.slice(i, i + 200))) written += Math.min(200, pendingRows.length - i);
      else allWritten = false;
      if (!lifetime.active()) return written;
    }
    // 全量补账成功时顺便盖好快速自愈指纹，避免同一启动再重复upsert最近36条；
    // 任一批失败则撤掉12小时闸和成功指纹，让下次启动/回前台继续补。
    if (allWritten) {
      if (quickRows.length) localStorage.setItem(RECENT_EVENT_SYNC_KEY, eventRowsFingerprint(quickRows));
    } else {
      // 三八三批：任一批失败不再整个撤销12小时闸。移动网络抖动很常见，立即撤闸=每次开App都重跑
      // 「最近600条+每房2000条游标扫描+400条点查」的重活，持续卡启动+耗流量。改为把闸往回拨到
      // "1小时后可重试"，既继续补未写完的账，又不每次开App重跑全量。
      localStorage.setItem(key, String(Date.now() - 11 * 3600_000));
      localStorage.removeItem(RECENT_EVENT_SYNC_KEY);
    }
    if (written > 0) {
      try { await supabase.rpc('refresh_memory_evidence_v2', { p_ai_id: null }); } catch { /* 0017未部署不影响补账 */ }
      if (!lifetime.active()) return written;
      try { await supabase.rpc('refresh_memory_continuity_v2', { p_ai_id: null }); } catch { /* 同上 */ }
    }
    return written;
  } catch (e) {
    releaseReservation(); // 只撤本次预约；失败或出页后允许新页面重试
    if (lifetime.active()) noteV2Failure(e);
    return 0;
  } finally {
    if (!lifetime.active()) releaseReservation();
    lifetime.finish();
    window.removeEventListener('beforeunload', releaseReservation);
    window.removeEventListener('pagehide', releaseReservation);
  }
}

export async function setMemoryPinned(item: MemoryV2Item, pinned: boolean): Promise<{ ok: boolean; error?: string }> {
  try {
    // “是不是永久钉住”和“它本来是什么记忆”是两个维度，不能钉一次就把偏好/约定的类型永久改丢。
    const { error } = await supabase.from('memory_items_v2').update({ pinned }).eq('id', item.id);
    if (error) return { ok: false, error: /memory_pin_limit_20/.test(String(error.message)) ? '每个人最多钉住20条永久记忆' : error.message };
    return { ok: true };
  } catch (e: any) { return { ok: false, error: e?.message || '操作失败' }; }
}

export async function setMemoryStatus(item: MemoryV2Item, status: MemoryStatus): Promise<boolean> {
  try {
    const { error } = await supabase.from('memory_items_v2').update({ status }).eq('id', item.id);
    if (error) return false;
    if (item.legacy_id != null) {
      const archived = status !== 'active';
      const { error: legacyError } = await supabase.from('companion_memory')
        .update(archived ? { archived: true, embedding: null } : { archived: false }).eq('id', item.legacy_id);
      if (legacyError) {
        // 两表不是同一事务；第二步失败时尽力把第一步退回，绝不能界面报“成功”留下硬分叉。
        await supabase.from('memory_items_v2').update({ status: item.status }).eq('id', item.id);
        return false;
      }
      const { data: legacyNow, error: verifyError } = await supabase.from('companion_memory')
        .select('archived').eq('id', item.legacy_id).limit(1);
      if (verifyError || !legacyNow?.length || !!(legacyNow[0] as any).archived !== archived) {
        await supabase.from('memory_items_v2').update({ status: item.status }).eq('id', item.id);
        return false;
      }
    }
    return true;
  } catch { return false; }
}

export async function reviseMemory(item: MemoryV2Item, content: string): Promise<{ ok: boolean; error?: string }> {
  const cleaned = content.trim();
  if (!cleaned || item.id.startsWith('legacy-')) return { ok: false, error: '这条旧记忆还不能安全修正' };
  try {
    const { error } = await supabase.rpc('revise_memory_v2', { p_memory_id: item.id, p_content: cleaned });
    if (error) return { ok: false, error: error.message || '修正失败' };
    return { ok: true };
  } catch (e: any) { return { ok: false, error: e?.message || '修正失败' }; }
}

export const MEMORY_KIND_LABEL: Record<MemoryKind, string> = {
  episode: '共同经历', fact: '事实', preference: '偏好', feeling: '感受', relationship: '关系变化',
  promise: '约定与待续', reflection: '认识与成长', anchor: '永久锚点',
};

export const COGNITIVE_TYPE_LABEL: Record<CognitiveType, string> = {
  episodic: '一段情景', autobiographical: '共同人生片段', semantic: '事实与认识', affective: '情感印记',
  relational: '关系认识', preference_boundary: '偏好与边界', prospective: '约定与待续', procedural: '相处习惯',
  reflective: '反思与领悟', self_model: '稳定的自我认识',
};

export const CONSOLIDATION_STAGE_LABEL: Record<ConsolidationStage, string> = {
  trace: '刚留下痕迹', growing: '正在形成', settled: '已经稳定', deep: '沉入深层',
  schema: '融成一种认识', dormant: '暂时沉睡',
};
