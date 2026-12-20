import { idbAtomicUpdate, idbGet } from './idbStore.ts';

export interface ManualWindowHandoffMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface StoredManualWindowHandoff {
  v: 1;
  aiId: string;
  sourceConversationKey: string;
  targetConversationKey?: string;
  createdAt: number;
  claimedAt?: number;
  forgetRevision?: number;
  text: string;
}

const STORAGE_KEY = 'pgy-manual-window-handoff-v1';
const UNCLAIMED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CLAIM_LEASE_MS = 60 * 60 * 1000;
// 一〇一六批：交接袋尺寸改由设置决定（appStore.handoffSummaryChars / handoffRawMessages）。
// 这两个常量只保留“默认行为”——不传参时与改前完全一致（1500 字袋、最近 8 条原话、摘要 500 字），
// 旧测试夹具与旧桥接都不用改；HANDOFF_HARD_CAP 才是物理封顶：校验、落袋、合并一律不超过它。
export const MAX_HANDOFF_CHARS = 1500;
export const MAX_RAW_MESSAGES = 8;
export const HANDOFF_HARD_CAP = 3000;
export const DEFAULT_HANDOFF_SUMMARY_CHARS = 500;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

/**
 * 一〇一六批·换窗交接可调：设置里的摘要字数(200–2000)/原话条数(2–20) → 交接袋上限与摘要请求参数。
 * 默认(500/8，或旧档缺键)=改前完全一致：袋 1500 字、摘要 500 字、maxTokens 500；调大时袋子按增量放宽，物理封顶 HANDOFF_HARD_CAP。
 */
export function manualHandoffSizing(settings?: { handoffSummaryChars?: unknown; handoffRawMessages?: unknown }) {
  const summaryChars = clampInt(Number(settings?.handoffSummaryChars) || DEFAULT_HANDOFF_SUMMARY_CHARS, 200, 2000, DEFAULT_HANDOFF_SUMMARY_CHARS);
  const rawMessages = clampInt(Number(settings?.handoffRawMessages) || MAX_RAW_MESSAGES, 2, 20, MAX_RAW_MESSAGES);
  const maxChars = clampInt(MAX_HANDOFF_CHARS + (summaryChars - DEFAULT_HANDOFF_SUMMARY_CHARS) + (rawMessages - MAX_RAW_MESSAGES) * 120, 500, HANDOFF_HARD_CAP, MAX_HANDOFF_CHARS);
  const maxTokens = summaryChars <= DEFAULT_HANDOFF_SUMMARY_CHARS ? 500 : Math.min(3200, Math.ceil(summaryChars * 1.5));
  return { summaryChars, rawMessages, maxChars, maxTokens };
}
const invalidatedRoles = new Set<string>();
const IDB_PREFIX = 'pgy-manual-window-handoff-v2:';
const invalidationEpochs = new Map<string, number>();
const pendingInvalidations = new Map<string, Promise<void>>();
export type ManualHandoffFailure = 'quota' | 'unavailable' | 'timeout' | 'readback' | 'revision' | 'conflict' | 'write-failed';
const failures = new Map<string, ManualHandoffFailure>();
interface HandoffRecord {
  v: 2;
  sequence: number;
  forgetRevision: number;
  row: StoredManualWindowHandoff | null;
}
export interface ManualWindowHandoffGuard {
  aiId: string;
  sequence: number;
  forgetRevision: number;
  storageRevision: number;
  localEpoch: number;
}

export function manualWindowHandoffFailure(aiId: string): ManualHandoffFailure {
  return failures.get(aiId) || 'write-failed';
}

function failed(aiId: string, reason: ManualHandoffFailure): false {
  failures.set(aiId, reason);
  return false;
}

function storageFailure(aiId: string, error: unknown): void {
  const name = String((error as { name?: unknown })?.name || '');
  const blocked = /^idb-blocked(?::|：)/.test(String((error as { message?: unknown })?.message || ''));
  failures.set(aiId, name === 'QuotaExceededError' ? 'quota'
    : blocked || name === 'SecurityError' || name === 'InvalidStateError' || name === 'NotAllowedError' ? 'unavailable'
    : name === 'TimeoutError' ? 'timeout' : name === 'HandoffRevisionError' ? 'revision' : 'write-failed');
}

/** IDB 不响应也不让发送永久悬挂；超时绝不冒充落盘成功。 */
async function bounded<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DOMException('handoff-storage-timeout', 'TimeoutError')), 3500);
    })]);
  } finally { clearTimeout(timer); }
}

function handoffForgetRevision(aiId: string): number {
  try {
    const revision = Number(localStorage.getItem(`pgy-context-forget-rev-v1:solo:${aiId}`) || 0);
    return Number.isSafeInteger(revision) && revision >= 0 ? revision : Number.NaN;
  } catch { return Number.NaN; }
}

function validRow(value: unknown, aiId: string): value is StoredManualWindowHandoff {
  const row = value as StoredManualWindowHandoff | undefined;
  return !!row && row.v === 1 && row.aiId === aiId && typeof row.text === 'string'
    && row.text.length > 0 && row.text.length <= HANDOFF_HARD_CAP
    && typeof row.sourceConversationKey === 'string' && !!row.sourceConversationKey
    && Number.isFinite(row.createdAt) && row.createdAt > 0
    && (row.targetConversationKey === undefined || typeof row.targetConversationKey === 'string' && !!row.targetConversationKey)
    && (row.claimedAt === undefined || Number.isFinite(row.claimedAt) && row.claimedAt > 0)
    && Number.isSafeInteger(row.forgetRevision ?? 0) && (row.forgetRevision ?? 0) >= 0;
}

function validRecord(value: unknown): value is HandoffRecord {
  const row = value as HandoffRecord | undefined;
  return !!row && row.v === 2 && Number.isSafeInteger(row.sequence) && row.sequence >= 0
    && Number.isSafeInteger(row.forgetRevision) && row.forgetRevision >= 0 && 'row' in row;
}

function handoffIsCurrent(record: HandoffRecord, aiId: string): boolean {
  const revision = handoffForgetRevision(aiId);
  return Number.isFinite(revision) && !invalidatedRoles.has(aiId) && validRow(record.row, aiId)
    && (record.row.forgetRevision ?? 0) === record.forgetRevision && record.forgetRevision >= revision;
}

function cleanLine(value: unknown, max: number): string {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanOriginalLine(value: unknown, max: number): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const tail = Math.max(80, Math.floor(max * 0.46));
  const head = Math.max(1, max - tail - 1);
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

/** 把共同时间线里的 chat 原件机械还原成手动交接输入；不总结、不改写。 */
export function manualWindowMessagesFromEvents(rows: unknown[]): ManualWindowHandoffMessage[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: any) => {
    if (String(row?.event_type || '') !== 'chat'
      || String(row?.source_kind || '') !== 'chat_message') return [];
    const role = row?.actor_role === 'assistant' ? 'assistant' : row?.actor_role === 'user' ? 'user' : null;
    const id = String(row?.source_ref || '').trim();
    const timestamp = Date.parse(String(row?.event_at || ''));
    const content = String(row?.payload?.original_text || row?.summary || '').trim();
    if (!role || !id || !Number.isFinite(timestamp) || timestamp <= 0 || !content) return [];
    return [{ id, role, content, timestamp }];
  });
}

/**
 * 摘要只能占小头，已核验材料从尾部保留，避免截掉最后原话。
 * summaryChars 随设置（默认 500）；cap 由调用方按设置算好，这里只做 500～HANDOFF_HARD_CAP 的物理夹取。
 */
export function mergeManualWindowSummary(summary: unknown, handoff: unknown, maxChars = MAX_HANDOFF_CHARS, summaryChars = DEFAULT_HANDOFF_SUMMARY_CHARS): string {
  const cap = Math.max(500, Math.min(HANDOFF_HARD_CAP, Math.floor(Number(maxChars) || MAX_HANDOFF_CHARS)));
  const summaryLine = cleanLine(summary, clampInt(summaryChars, 1, HANDOFF_HARD_CAP, DEFAULT_HANDOFF_SUMMARY_CHARS));
  const lead = summaryLine ? `角色在新窗口整理的交接摘要：${summaryLine}` : '';
  const label = '上一窗口已核验材料（末尾含最近原话）：';
  const remaining = Math.max(0, cap - lead.length - label.length - 2);
  const raw = String(handoff || '').trim();
  const tail = raw.length > remaining ? `…${raw.slice(-(Math.max(0, remaining - 1)))}` : raw;
  return [lead, tail ? `${label}${tail}` : ''].filter(Boolean).join('\n').slice(0, cap);
}

/**
 * 手动开窗的即时交接不是另一轮模型调用：复用刚完成的蒸馏摘要，再附上最后几条原文。
 * 原文尾巴保证“最后才说的重要一句”不会因为长窗口蒸馏分块而落在摘要之外。
 */
export function buildManualWindowHandoff(
  messages: ManualWindowHandoffMessage[],
  opts?: { summary?: string; userName?: string; roleName?: string; maxChars?: number; rawMessages?: number; summaryChars?: number },
): string {
  // 一〇一六批：袋子上限、原话条数、摘要字数都可由设置覆盖；不传即旧默认（1500 / 8 / 620），物理封顶 HANDOFF_HARD_CAP。
  const maxChars = clampInt(opts?.maxChars ?? MAX_HANDOFF_CHARS, 500, HANDOFF_HARD_CAP, MAX_HANDOFF_CHARS);
  const rawMessages = clampInt(opts?.rawMessages ?? MAX_RAW_MESSAGES, 1, 50, MAX_RAW_MESSAGES);
  const userName = cleanLine(opts?.userName, 40) || '对方';
  const roleName = cleanLine(opts?.roleName, 40) || '你';
  const summary = cleanLine(opts?.summary, clampInt(opts?.summaryChars ?? 620, 1, HANDOFF_HARD_CAP, 620));
  const seen = new Set<string>();
  const rows = messages
    .filter((message) => {
      if (!message?.id || seen.has(message.id) || (message.role !== 'user' && message.role !== 'assistant')) return false;
      seen.add(message.id);
      return !!cleanLine(message.content, 1) && Number.isFinite(message.timestamp) && message.timestamp > 0;
    })
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-rawMessages);

  const heading = summary ? `关窗前整理出的重点：${summary}` : '';
  const rawLead = rows.length ? `上一窗口最后${rows.length}条原文（按先后顺序）：` : '';
  const fixed = [heading, rawLead].filter(Boolean).join('\n');
  const remaining = Math.max(0, maxChars - fixed.length - (fixed ? 1 : 0));
  const rawLines: string[] = [];
  let used = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const message = rows[i];
    const speaker = message.role === 'user' ? userName : roleName;
    // 每条仍有界，但保留首尾；最后一句较长时，位于260字后的承诺/边界不能被整段砍掉。
    const line = `${speaker}：${cleanOriginalLine(message.content, 260)}`;
    const cost = line.length + (rawLines.length ? 1 : 0);
    if (used + cost > remaining) {
      if (!rawLines.length && remaining > speaker.length + 2) rawLines.unshift(line.slice(0, remaining));
      break;
    }
    rawLines.unshift(line);
    used += cost;
  }
  return [fixed, rawLines.join('\n')].filter(Boolean).join('\n').slice(0, maxChars);
}

/** 每角色只在第一次建立 v2 权威时读旧袋。墓碑也是真相，不能回退复活 v1。 */
async function readRecord(aiId: string): Promise<HandoffRecord> {
  const key = IDB_PREFIX + aiId;
  const record = await idbAtomicUpdate([key], (values) => {
    if (values[key] !== undefined) {
      if (!validRecord(values[key])) throw new Error('invalid-handoff-record');
      return { result: values[key] as HandoffRecord };
    }
    const revision = handoffForgetRevision(aiId);
    if (!Number.isFinite(revision)) throw new DOMException('handoff-revision-unavailable', 'HandoffRevisionError');
    let legacy: unknown;
    try { legacy = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')?.[aiId]; }
    catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    const row = validRow(legacy, aiId) && (legacy.forgetRevision ?? 0) === revision ? legacy : null;
    const initial: HandoffRecord = { v: 2, sequence: 0, forgetRevision: revision, row };
    return { set: { [key]: initial }, result: initial };
  });
  return record;
}

/** 必须在原文检查点开始前取令牌，消除或另标签更新后旧异步操作不能写回。 */
export async function captureManualWindowHandoffGuard(aiId: string, forgetRevision = 0): Promise<ManualWindowHandoffGuard | null> {
  try {
    await bounded(pendingInvalidations.get(aiId) || Promise.resolve());
    const localEpoch = invalidationEpochs.get(aiId) || 0;
    const record = await bounded(readRecord(aiId));
    const storageRevision = handoffForgetRevision(aiId);
    if (!Number.isFinite(storageRevision) || !Number.isSafeInteger(forgetRevision) || forgetRevision < 0) {
      failed(aiId, 'revision'); return null;
    }
    if (localEpoch !== (invalidationEpochs.get(aiId) || 0)) { failed(aiId, 'conflict'); return null; }
    return { aiId, sequence: record.sequence, forgetRevision: Math.max(forgetRevision, storageRevision, record.forgetRevision), storageRevision, localEpoch };
  } catch (error) { storageFailure(aiId, error); return null; }
}

function guardCurrent(aiId: string, guard: ManualWindowHandoffGuard): boolean {
  return guard.aiId === aiId && guard.localEpoch === (invalidationEpochs.get(aiId) || 0) && guard.storageRevision === handoffForgetRevision(aiId);
}

async function readback(aiId: string, expected: HandoffRecord): Promise<boolean> {
  const actual = await idbGet<HandoffRecord>(IDB_PREFIX + aiId);
  return JSON.stringify(actual) === JSON.stringify(expected);
}

export async function saveManualWindowHandoff(
  aiId: string,
  sourceConversationKey: string,
  text: string,
  now = Date.now(),
  capturedGuard?: ManualWindowHandoffGuard | null,
  maxChars = MAX_HANDOFF_CHARS,
): Promise<boolean> {
  const cap = Math.max(500, Math.min(HANDOFF_HARD_CAP, Math.round(Number(maxChars) || MAX_HANDOFF_CHARS)));
  const safeText = String(text || '').trim().slice(0, cap);
  if (!aiId || !sourceConversationKey || !safeText) return false;
  const guard = capturedGuard === undefined ? await captureManualWindowHandoffGuard(aiId) : capturedGuard;
  if (!guard) return false;
  try {
    return await bounded((async () => {
      const key = IDB_PREFIX + aiId;
      const saved = await idbAtomicUpdate<HandoffRecord | null>([key], (values) => {
        const old = values[key];
        if (!guardCurrent(aiId, guard) || !validRecord(old) || old.sequence !== guard.sequence) return { result: null };
        const row: StoredManualWindowHandoff = { v: 1, aiId, sourceConversationKey, createdAt: now, forgetRevision: guard.forgetRevision, text: safeText };
        // 同一来源的摘要只是更新袋内文字，不能释放已认领目标或重开一小时租约。
        // 下一来源窗口才建立新袋；旧格式缺 claimedAt 时保留其原创建时间作为租约起点。
        if (validRow(old.row, aiId) && old.row.sourceConversationKey === sourceConversationKey && old.row.targetConversationKey) {
          row.targetConversationKey = old.row.targetConversationKey;
          row.claimedAt = old.row.claimedAt || old.row.createdAt;
        }
        const next: HandoffRecord = { v: 2, sequence: old.sequence + 1, forgetRevision: guard.forgetRevision, row };
        return { set: { [key]: next }, result: next };
      });
      if (!saved || !guardCurrent(aiId, guard)) return failed(aiId, 'conflict');
      if (!await readback(aiId, saved)) return failed(aiId, 'readback');
      if (!guardCurrent(aiId, guard)) return failed(aiId, 'conflict');
      invalidatedRoles.delete(aiId);
      failures.delete(aiId);
      return true;
    })());
  } catch (error) { storageFailure(aiId, error); return false; }
}

/** 已确认消除后，旧派生交接不能重新注入；原聊天/共同时间线仍由原消除事务管理。 */
export function invalidateManualWindowHandoff(aiId: string, forgetRevision = 0): Promise<void> {
  invalidatedRoles.add(aiId); // 存储不可写时，本标签页也不得继续使用旧袋。
  invalidationEpochs.set(aiId, (invalidationEpochs.get(aiId) || 0) + 1);
  const key = IDB_PREFIX + aiId;
  const operation = idbAtomicUpdate([key], (values) => {
    const old = validRecord(values[key]) ? values[key] as HandoffRecord : undefined;
    const disk = handoffForgetRevision(aiId);
    const next: HandoffRecord = { v: 2, sequence: (old?.sequence || 0) + 1,
      forgetRevision: Math.max(old?.forgetRevision || 0, Number.isSafeInteger(forgetRevision) ? forgetRevision : 0, Number.isFinite(disk) ? disk : 0), row: null };
    return { set: { [key]: next }, result: next };
  }).then(async (record) => { if (!await readback(aiId, record)) failed(aiId, 'readback'); })
    .catch((error) => { storageFailure(aiId, error); });
  pendingInvalidations.set(aiId, operation);
  void operation.finally(() => { if (pendingInvalidations.get(aiId) === operation) pendingInvalidations.delete(aiId); });
  return operation;
}

/** ACK 等待及可选摘要返回时重核同一份已核验材料，防止晚到摘要复活消除内容。 */
export async function manualWindowHandoffMatches(aiId: string, sourceKey: string, text: string, targetKey: string): Promise<boolean> {
  try {
    const record = await bounded(readRecord(aiId));
    const row = record.row;
    return handoffIsCurrent(record, aiId) && !!row && row.sourceConversationKey === sourceKey && row.text === text
      && (!row.targetConversationKey || row.targetConversationKey === targetKey);
  } catch (error) { storageFailure(aiId, error); return false; }
}

/**
 * 只把交接交给“来源窗口之后的第一条会话代数”。首次读取后锁定目标一小时，
 * 让网络重试仍能带上它；普通 resume 会由桥接丢弃 coldContinuation，因此日常不增加 token。
 */
export async function claimManualWindowHandoff(aiId: string, currentConversationKey: string, now = Date.now()): Promise<string> {
  if (!aiId || !currentConversationKey) return '';
  const epoch = invalidationEpochs.get(aiId) || 0;
  try {
    return await bounded((async () => {
      const key = IDB_PREFIX + aiId;
      // A fresh committed read of an existing tombstone needs no writer slot.
      // Never cache absence: another (including older) tab may save a bag later.
      const existing = await idbGet<HandoffRecord>(key);
      if (existing !== undefined && !validRecord(existing)) throw new Error('invalid-handoff-record');
      if (existing?.row === null) return '';
      // Only first-use legacy migration needs readRecord's atomic creation.
      if (existing === undefined) await readRecord(aiId);
      const claimed = await idbAtomicUpdate<HandoffRecord | null>([key], (values) => {
        const record = values[key];
        if (!validRecord(record) || !handoffIsCurrent(record, aiId) || epoch !== (invalidationEpochs.get(aiId) || 0)) return { result: null };
        const row = record.row!;
        const age = now - row.createdAt;
        if (age < 0 || age > UNCLAIMED_TTL_MS || row.targetConversationKey && now - (row.claimedAt || row.createdAt) > CLAIM_LEASE_MS) {
          return { set: { [key]: { ...record, sequence: record.sequence + 1, row: null } }, result: null };
        }
        if (row.sourceConversationKey === currentConversationKey || row.targetConversationKey && row.targetConversationKey !== currentConversationKey) return { result: null };
        if (row.targetConversationKey) return { result: record };
        const next = { ...record, sequence: record.sequence + 1, row: { ...row, targetConversationKey: currentConversationKey, claimedAt: now } };
        return { set: { [key]: next }, result: next };
      });
      if (!claimed || !await readback(aiId, claimed) || !handoffIsCurrent(claimed, aiId) || epoch !== (invalidationEpochs.get(aiId) || 0)) return '';
      return claimed.row!.text;
    })());
  } catch (error) { storageFailure(aiId, error); return ''; }
}
