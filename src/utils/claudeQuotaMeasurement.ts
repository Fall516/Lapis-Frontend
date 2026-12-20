import { claudeLiveWarmEstimate, type ClaudeLiveWarmEstimate } from './claudeQuotaAudit.ts';
import { measurementReadEvidence, type MeasurementReadEvidence } from './claudeQuotaMeasurementReadEvidence.ts';

type Turn = {
  at: number; p?: string; roleId?: string; jobId?: string; attemptId?: string;
  kind?: string; status?: string; usageKnown?: boolean; usageComplete?: boolean;
  read?: number; write?: number; in?: number; out?: number; weighted?: number;
  vision?: boolean; visionCarryChars?: number; bagCarryChars?: number; rotationCause?: string;
  bagBefore?: number; idleSecBefore?: number;
};
type Attempt = { jobId?: string; attemptId?: string; roleId?: string; startedAt?: number };
export type MeasurementPayload = {
  /** Client-only, fixed diagnostics from a failed read; never a sample boundary. */
  measurementReadEvidence?: MeasurementReadEvidence;
  quotaReadStartedAt?: number;
  claude5h?: { resetAt?: string; remainPct?: number };
  claudeAuth?: { method?: string; accountName?: string };
  stats?: { live?: { sinceMs?: number; turns?: Turn[] } };
  requestAttempts?: Attempt[];
  usageAttempts?: Attempt[];
  usageDebug?: { nextRetrySec?: number };
};
export type ClaudeMeasurementReply = { key: string; at: number; excludedReason?: string };
export type ClaudeQuotaMeasurement = {
  id: string; scope: string; roleId: string; requestedAt: number;
  status: 'starting' | 'collecting' | 'ready' | 'interrupted';
  startAt: number; checkedAt: number; bridgeSinceMs: number; resetAt: string; identity: string;
  samples: Turn[]; replySamples: ClaudeMeasurementReply[]; seen: string[]; observed: number; excluded: Record<string, number>;
  lastBag?: number; note?: string; error?: string; storageWarning?: boolean;
  nextReadAfter?: number;
  previousRuns?: Array<{ id: string; startAt: number; checkedAt: number; samples: Turn[];
    replySamples: ClaudeMeasurementReply[]; reason: string }>;
};
const STORAGE_KEY = 'pgy:claude-quota-measurements:v1';
let volatile: Record<string, ClaudeQuotaMeasurement> = {};

function readableMeasurement(value: ClaudeQuotaMeasurement): ClaudeQuotaMeasurement {
  // Older records retained only eligible warm turns, so their first three
  // successful replies cannot be reconstructed. Keep their evidence intact.
  if (!Array.isArray(value.replySamples)) return { ...value, replySamples: [], status: 'interrupted',
    note: '旧版测算只保留了暖聊样本，无法核实最先3条回复；原记录保留，请重新测算。' };
  return value;
}

export function readClaudeMeasurement(scope: string): ClaudeQuotaMeasurement | undefined {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const value = rows[scope];
    if (volatile[scope]?.storageWarning) return readableMeasurement(volatile[scope]);
    if (value?.scope === scope && typeof value.id === 'string' && Array.isArray(value.samples)
      && Array.isArray(value.seen) && value.excluded && value.samples.length <= 3
      && (!Array.isArray(value.replySamples) || value.replySamples.length <= 3)) return readableMeasurement(value);
  } catch { /* 内存兜底仍可使用，但不承诺重开恢复。 */ }
  return volatile[scope] ? readableMeasurement(volatile[scope]) : undefined;
}

/** At most eight content-free local scopes; used only for verified legacy-key recovery. */
export function readClaudeMeasurementScopes(): ClaudeQuotaMeasurement[] {
  let keys = Object.keys(volatile);
  try { keys = [...new Set([...keys, ...Object.keys(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'))])]; }
  catch { /* Same volatile fallback as the exact-scope reader. */ }
  return keys.map(readClaudeMeasurement).filter((value): value is ClaudeQuotaMeasurement => !!value);
}

export function saveClaudeMeasurement(value: ClaudeQuotaMeasurement): ClaudeQuotaMeasurement {
  let rows = volatile;
  try { rows = { ...rows, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }; } catch { /* 可用内存 */ }
  rows = { ...rows, [value.scope]: value };
  // 只保留最近八个测算范围、每个最多三条无正文用量；不改原始额度账。
  volatile = { ...Object.fromEntries(Object.entries(rows).filter(([scope]) => scope !== value.scope)
    .sort((a, b) => b[1].requestedAt - a[1].requestedAt).slice(0, 7)), [value.scope]: value };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(volatile)); }
  catch { value = { ...value, storageWarning: true }; volatile[value.scope] = value; }
  return value;
}

export function beginClaudeMeasurement(scope: string, roleId: string, now = Date.now()): ClaudeQuotaMeasurement {
  return saveClaudeMeasurement({
    id: `${now}-${Math.random().toString(36).slice(2)}`, scope, roleId, requestedAt: now,
    status: 'starting', startAt: 0, checkedAt: 0, bridgeSinceMs: 0, resetAt: '', identity: '',
    samples: [], replySamples: [], seen: [], observed: 0, excluded: {},
  });
}

export function measurementEstimate(value: ClaudeQuotaMeasurement): ClaudeLiveWarmEstimate {
  return claudeLiveWarmEstimate({ turns: value.status === 'interrupted' ? [] : value.samples })
    || { status: 'collecting', warmTurns: 0, requiredTurns: 3, averageWeighted: 0 };
}

function turnId(turn: Turn): string {
  return `${turn.at}:${turn.attemptId || turn.jobId || ''}:${turn.roleId || ''}:${turn.p || ''}`;
}
function excludedReason(turn: Turn): string | undefined {
  if (turn.p !== 'chat') return '后台或其他用途';
  if (turn.vision || Number(turn.visionCarryChars) > 0) return '看图或图片回灌';
  if (Number(turn.bagCarryChars) > 0) return '行囊（维护首轮）';
  if (turn.status && turn.status !== 'succeeded') return '请求未成功';
  if (turn.usageKnown === false || turn.usageComplete === false) return '用量回执未齐';
  if (turn.kind !== 'resume') return '首轮或全量轮';
  const eligible = claudeLiveWarmEstimate({ turns: [turn] });
  return eligible?.warmTurns === 1 ? undefined : '冷缓存或用量不足';
}

function sameMeasurementWindow(initial: string, current: string): boolean {
  if (initial === current) return true;
  const a = Date.parse(initial), b = Date.parse(current);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  // Keep the original one-second tolerance. Official reads also observed
  // 10:09:59.648 -> 10:10:00.843 (1195 ms) around the SAME minute boundary.
  // Admit only that narrow precision case: both timestamps must be within one
  // second of the same fixed minute, never of the most recently received read.
  if (Math.abs(a - b) <= 1000) return true;
  const minute = Math.round(a / 60000) * 60000;
  return Math.round(b / 60000) * 60000 === minute
    && Math.abs(a - minute) <= 1000 && Math.abs(b - minute) <= 1000;
}

/** 只读采样：时间与请求开始均来自服务器，设备时间不参与有效性判定。 */
export function isStaleClaudeMeasurementResponse(
  previous: ClaudeQuotaMeasurement, payload: MeasurementPayload, establish = false,
): boolean {
  if (previous.status === 'starting' && !establish) return true;
  const readAt = Number(payload.quotaReadStartedAt) || 0;
  return readAt > 0 && readAt < previous.checkedAt;
}

export function advanceClaudeMeasurement(
  previous: ClaudeQuotaMeasurement, payload: MeasurementPayload, establish = false,
): ClaudeQuotaMeasurement {
  if (!Array.isArray(previous.replySamples)) return readableMeasurement(previous);
  if (isStaleClaudeMeasurementResponse(previous, payload, establish)) return previous;
  const readAt = Number(payload.quotaReadStartedAt) || 0;
  if (!readAt) return { ...previous, error: '本次未取得完整实账，进度已保留；请点“重试读取”。' };
  if (payload.claudeAuth?.method === 'setup-token' || payload.claudeAuth?.method === 'none') {
    return { ...previous, status: 'interrupted', error: undefined,
      note: '当前账号身份与官方额度不可核实，请恢复可读身份后重新测算。' };
  }
  if (!payload.claudeAuth?.method) return { ...previous, error: '本次未取得账号身份，进度已保留；请点“重试读取”。' };
  if (!payload.claude5h || !payload.stats?.live || !Array.isArray(payload.stats.live.turns)
    || !(Number(payload.stats.live.sinceMs) > 0)) {
    return { ...previous, error: '本次未取得完整实账，进度已保留；请点“重试读取”。' };
  }
  if (previous.status === 'interrupted') return previous;
  const live = payload.stats.live;
  const identity = JSON.stringify(payload.claudeAuth || {});
  const resetAt = payload.claude5h.resetAt || '';
  const bridgeSinceMs = Number(live.sinceMs) || 0;
  const rows = [...(live.turns || [])].sort((a, b) => a.at - b.at);
  const interrupt = (note: string): ClaudeQuotaMeasurement => ({ ...previous, status: 'interrupted', error: undefined, note });
  if ([resetAt, ...(previous.startAt ? [previous.resetAt] : [])]
    .some(value => Number.isFinite(Date.parse(value)) && readAt >= Date.parse(value))) {
    return interrupt('本次5小时窗口已结束，请取得新窗口实账后重新测算。');
  }
  if (previous.startAt && identity !== previous.identity) {
    return interrupt('账号身份已变化，请重新测算；旧样本未混入。');
  }
  if (previous.startAt && !sameMeasurementWindow(previous.resetAt, resetAt)) {
    return interrupt('5小时窗口已变化，请重新测算；旧样本未混入。');
  }
  if (previous.startAt && bridgeSinceMs !== previous.bridgeSinceMs) {
    return interrupt('服务已重启，本次逐轮记录不连续；请重新测算。');
  }
  const startAt = previous.startAt || readAt;
  if (previous.status !== 'ready' && rows.length >= 30 && rows[0].at > (previous.checkedAt || startAt)) {
    return interrupt('离开期间逐轮记录已滚出可见范围，无法确认最先3条；请重新测算。');
  }
  let next: ClaudeQuotaMeasurement = {
    ...previous, startAt, checkedAt: readAt, bridgeSinceMs, resetAt: previous.startAt ? previous.resetAt : resetAt, identity,
    status: previous.status === 'starting' ? 'collecting' : previous.status,
    samples: [...previous.samples], replySamples: [...previous.replySamples], seen: [...previous.seen], excluded: { ...previous.excluded }, error: undefined, nextReadAfter: undefined,
  };
  if (!previous.startAt) next.lastBag = rows.filter(t => t.roleId === next.roleId && t.p === 'chat' && t.at <= startAt).at(-1)?.bagBefore;
  const attempts = [...(payload.requestAttempts || []), ...(payload.usageAttempts || [])];
  const skip = (reason: string) => { next.excluded[reason] = (next.excluded[reason] || 0) + 1; };
  const visibleKeys = new Set(rows.map(turnId));
  const absentPending = previous.seen.filter(id => id.startsWith('pending-success:'))
    .map(id => id.slice('pending-success:'.length)).filter(id => !visibleKeys.has(id));
  if (absentPending.length && rows.length >= 30) {
    return interrupt('等待回执的成功回复已离开可见账本，无法确认最先3条；请重新测算。');
  }
  let awaitingEvidence = absentPending.length > 0;
  for (const turn of rows) {
    if (next.status === 'ready') break; // Freeze after the next three successful replies, including insufficient results.
    if (!(turn.at > startAt) || next.seen.includes(turnId(turn))) continue;
    const key = turnId(turn);
    if (turn.roleId !== next.roleId) { next.seen.push(key); skip(turn.roleId ? '其他角色' : '缺少角色归属'); continue; }
    // The usage row and durable request receipt can arrive in different reads.
    // Missing evidence is pending, never a permanently consumed reply. Do not
    // let later replies overtake it and silently replace the first three.
    const eligibleAttempts = attempts.filter(a => a.roleId === next.roleId && Number(a.startedAt) > 0);
    const attempt = eligibleAttempts.find(a => turn.attemptId && a.attemptId === turn.attemptId)
      || eligibleAttempts.find(a => turn.jobId && a.jobId === turn.jobId);
    const pendingKey = `${turn.p === 'chat' && turn.status === 'succeeded' ? 'pending-success' : 'pending'}:${key}`;
    if (!attempt?.startedAt) {
      if (!next.seen.includes(pendingKey)) { next.seen.push(pendingKey); skip('缺少请求开始证据'); }
      if (turn.p === 'chat' && turn.status === 'succeeded') awaitingEvidence = true;
      continue;
    }
    if (next.seen.includes(pendingKey)) {
      next.seen = next.seen.filter(id => id !== pendingKey);
      next.excluded['缺少请求开始证据'] = Math.max(0, (next.excluded['缺少请求开始证据'] || 0) - 1);
      if (!next.excluded['缺少请求开始证据']) delete next.excluded['缺少请求开始证据'];
    }
    if (awaitingEvidence && turn.p === 'chat' && turn.status === 'succeeded') continue;
    next.seen.push(key);
    if (attempt.startedAt <= startAt) { skip('起点前已发起的请求'); continue; }
    next.observed += 1;
    if (turn.p !== 'chat') { skip('后台或其他用途'); continue; }
    if (turn.status !== 'succeeded') { skip(turn.status ? '请求未成功' : '缺少成功证据'); continue; }
    const replyKey = turn.jobId || turn.attemptId;
    if (!replyKey) { skip('缺少请求归属'); continue; }
    if (next.replySamples.some(reply => reply.key === replyKey)) continue;
    const changed = (turn.rotationCause && turn.rotationCause !== 'none')
      || (Number.isFinite(next.lastBag) && Number.isFinite(turn.bagBefore)
        && next.lastBag! - turn.bagBefore! >= 20000)
      || (turn.kind === 'full' && next.replySamples.length > 0);
    next.lastBag = turn.bagBefore;
    if (changed && next.replySamples.length > 0) return { ...next, status: 'interrupted', note: '当前会话已换代，请重新测算；不同代样本不混算。' };
    const reason = excludedReason(turn);
    next.replySamples.push({ key: replyKey, at: turn.at, ...(reason ? { excludedReason: reason } : {}) });
    if (reason) skip(reason);
    else {
      // White-list only usage and boundaries; cold/image/incomplete replies count
      // toward collection progress but can never enter the warm estimate.
      const { at, p, roleId, jobId, attemptId, kind, status, usageKnown, usageComplete,
        read, write, in: input, out, weighted, bagBefore, idleSecBefore } = turn;
      next.samples.push({ at, p, roleId, jobId, attemptId, kind, status, usageKnown, usageComplete,
        read, write, in: input, out, weighted, bagBefore, idleSecBefore });
    }
    if (next.replySamples.length === 3) next.status = 'ready';
  }
  if (awaitingEvidence) next.error = '聊天用量已收到，正在等待请求开始回执；进度保留，下次读取会继续。';
  next.seen = next.seen.slice(-100);
  return next;
}

/** 瞬时网络/不完整读数只补读实账；不调用模型，不重置样本或起点。 */
export async function readClaudeMeasurementWithRetry(
  read: () => Promise<MeasurementPayload>,
  isCurrent: () => boolean,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<MeasurementPayload> {
  const delays = [1500, 4000];
  for (let attempt = 0; ; attempt++) {
    if (!isCurrent()) throw new Error('quota-read-superseded');
    try {
      const payload = await read();
      if (!isCurrent()) throw new Error('quota-read-superseded');
      // 身份不可读属于明确中断，由原状态机处理；缺字段/部分响应才补读。
      const unreadable = payload?.claudeAuth?.method === 'setup-token' || payload?.claudeAuth?.method === 'none';
      if (!unreadable && (!(Number(payload?.quotaReadStartedAt) > 0) || !payload?.claudeAuth?.method
        || !Number.isFinite(payload?.claude5h?.remainPct) || !(Number(payload?.stats?.live?.sinceMs) > 0)
        || !Array.isArray(payload?.stats?.live?.turns))) {
        const error = new Error('quota-read-incomplete');
        Object.assign(error, { measurementReadEvidence: measurementReadEvidence(payload) });
        const retrySec = Math.min(600, Math.max(0, Number(payload?.usageDebug?.nextRetrySec) || 0));
        if (retrySec) Object.assign(error, { retryAfterMs: retrySec * 1000 });
        throw error;
      }
      return payload;
    } catch (error) {
      if (!isCurrent() || attempt >= delays.length || measurementRetryAt(error)) throw error;
      await wait(delays[attempt]);
    }
  }
}

/** Client clock schedules reads only; it never establishes a sample boundary. */
export function measurementRetryAt(error: unknown, now = Date.now()): number | undefined {
  const delay = Number((error as { retryAfterMs?: unknown })?.retryAfterMs);
  return Number.isFinite(delay) && delay > 0 ? now + Math.min(600000, delay) : undefined;
}

/** 只为建立新起点绕开浏览器的旧在途查询；上游官方缓存/退避仍原样生效。 */
export async function fetchClaudeMeasurementBoundary(body: Record<string, unknown>): Promise<MeasurementPayload> {
  const response = await fetch('/api/sub-quota', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('quota-read-failed');
  return response.json();
}
