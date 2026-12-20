import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore, type Role } from '../stores/appStore';
import { reportMaintenanceRefillDiagnostic, reportMaintenanceSyncDiagnostic } from './clientErrorReport';

type Connection = { baseUrl: string; apiKey: string; model: string; name?: string };
type Settings = Pick<ReturnType<typeof useAppStore.getState>, 'roles' | 'apiConnections' | 'subscriptionService'>;
type Authority = { status: string; revision: number; conversationKey: string; configDigest?: string; operationId?: string; originalConnectionMatches?: boolean };
type Submission = { aiId: string; conversationKey: string; expectedRevision: number; operationId: string;
  connection: Connection | null; mode: 'seed' | 'change' | 'refresh'; intentTokens?: string[] };
type Unreadable = 'network' | 'held';
/** Roles an automatic refill could not read; the refill owner decides retry/report. */
type Refill = { unreadable: Map<string, Unreadable> };
class TransientAuthorityRead extends Error {
  readonly kind: Unreadable;
  constructor(kind: Unreadable) { super(`maintenance-authority-${kind}`); this.kind = kind; }
}
const REFILL_RETRY_MS = 2500;
const REFILL_ONLINE_WAIT_MS = 15000;
const queues = new Map<string, Promise<number | undefined>>();
const acknowledgements = new Map<string, { signature: string; revision: number }>();
const attempted = new Map<string, string>();
const pending = new Map<string, Submission>();
const automatic = new Map<string, { signature: string; job: Promise<number | undefined>; refills: Set<Refill> }>();
const listeners = new Set<() => void>();
const failures = new Set<string>();
// Fail closed for this page even if persisting a confirmation marker fails.
// A successful journal additionally carries this boundary across restarts.
const confirmationRequired = new Set<string>();
const INTENTS_KEY = 'pgy-private-maintenance-unconfirmed-v1';
const intents = new Map<string, Set<string>>();
let failureRole = '';
let notice = '';
export const privateMaintenanceSyncNotice = () => notice;
export const canRetryPrivateMaintenanceSync = () => {
  const payload = pending.get(failureRole);
  const role = useAppStore.getState().roles.find(row => row.id === failureRole);
  return !!payload && signature(role ? primaryMaintenanceConnection(role) : null) === signature(payload.connection);
};
export const privateMaintenanceSyncWillRevoke = () => {
  const role = useAppStore.getState().roles.find(row => row.id === failureRole);
  return !role || !primaryMaintenanceConnection(role);
};
export function dismissPrivateMaintenanceSyncNotice() { notice = ''; for (const listener of listeners) listener(); }
export function subscribePrivateMaintenanceSync(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function failed(id: string) {
  failures.add(id);
  failureRole = id;
  const name = useAppStore.getState().roles.find(role => role.id === id)?.name || '已移除角色';
  notice = `${name}：` + (canRetryPrivateMaintenanceSync()
    ? '连接已存本机，自动整理连接尚未确认。可以重试同步。'
    : privateMaintenanceSyncWillRevoke() ? '主连接已移除，服务器尚未确认停用自动整理连接。'
      : '自动整理连接与当前设置不一致。请核对并确认使用本机主连接。');
  for (const listener of listeners) listener();
}
function clearFailure(id: string) {
  failures.delete(id);
  if (failureRole !== id) return;
  const next = failures.values().next().value;
  if (next) { failed(next); return; }
  failureRole = ''; notice = ''; for (const listener of listeners) listener();
}
/** Only role IDs and intent tokens persist here, never credentials or request
 * bodies. Restart presents an unresolved intent for explicit confirmation; it
 * does not reconstruct or replay an unknown CAS. */
function loadIntents(): boolean {
  try {
    const rows = new Map<string, Set<string>>();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(INTENTS_KEY + ':')) continue;
      const token = key.slice(INTENTS_KEY.length + 1), id = localStorage.getItem(key);
      if (!id || !/^[a-zA-Z0-9._:-]{1,160}$/.test(id) || !/^[a-zA-Z0-9._:-]{1,160}$/.test(token)) return false;
      if (!rows.has(id)) rows.set(id, new Set());
      rows.get(id)!.add(token);
    }
    intents.clear(); for (const [id, tokens] of rows) intents.set(id, tokens);
    return true;
  } catch { return false; }
}
function beginIntent(id: string, created?: string[]): string[] {
  if (!loadIntents()) throw Error('maintenance-intent-unreadable');
  const token = crypto.randomUUID(), key = `${INTENTS_KEY}:${token}`;
  // Append a separate immutable marker: another tab/role can never overwrite it.
  created?.push(token);
  localStorage.setItem(key, id);
  if (localStorage.getItem(key) !== id) throw Error('maintenance-intent-not-saved');
  const tokens = new Set(intents.get(id)); tokens.add(token); intents.set(id, tokens);
  return [...tokens];
}
const normalizeBase = (value: string) => value.trim().replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '').toLowerCase();
const signature = (connection: Connection | null) => JSON.stringify(connection && [normalizeBase(connection.baseUrl), connection.apiKey, connection.model.trim().toLowerCase()]);
async function digest(connection: Connection | null) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature(connection)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
/** Same primary selection as actual private chat. bgConnectionId never grants this route. */
export function primaryMaintenanceConnection(role: Role, settings: Settings = useAppStore.getState()): Connection | null {
  if (role.transportMode === 'A') {
    const sub = settings.subscriptionService;
    return sub?.baseUrl && sub?.apiKey ? { ...sub, model: role.subModel || DEFAULT_CLAUDE_SUB_MODEL, name: role.name } : null;
  }
  const connection = settings.apiConnections.find(row => row.id === role.connectionId);
  return connection?.baseUrl && connection.apiKey && (role.model || connection.model)
    ? { baseUrl: connection.baseUrl, apiKey: connection.apiKey, model: role.model || connection.model, name: role.name } : null;
}
function enqueue(id: string, task: () => Promise<number | undefined>) {
  const job = (queues.get(id) || Promise.resolve()).catch(() => undefined).then(task);
  queues.set(id, job);
  void job.finally(() => { if (queues.get(id) === job) queues.delete(id); }).catch(() => {});
  return job;
}
// A body cut off by a timeout or dropped connection is a lost read, not a
// delivered malformed ACK; only an actual parse failure is invalid.
const lostBody = (error: unknown) => (error as Error | undefined)?.name !== 'SyntaxError';
/** `quiet` is for automatic refills only: 'all' leaves lost reads and held
 * authority to the refill owner; 'held' (an unknown CAS is pending) still
 * reports lost reads as before. Neither ever writes or settles anything. */
async function readAuthority(id: string, quiet: 'none' | 'held' | 'all' = 'none'): Promise<Authority> {
  let response: Response;
  try { response = await fetch(`/api/role-session/maintenance-route?aiId=${encodeURIComponent(id)}`, {
    cache: 'no-store', signal: AbortSignal.timeout(6000),
  }); } catch { if (quiet !== 'all') reportMaintenanceSyncDiagnostic(id, 'read', 'network'); throw new TransientAuthorityRead('network'); }
  let row: Authority;
  try { row = await response.json(); }
  catch (error) {
    if (lostBody(error)) { if (quiet !== 'all') reportMaintenanceSyncDiagnostic(id, 'read', 'network'); throw new TransientAuthorityRead('network'); }
    reportMaintenanceSyncDiagnostic(id, 'read', response.status >= 500 ? 'http-5xx' : response.ok ? 'invalid-ack' : 'http-4xx'); throw error;
  }
  // Held proves no authority, so it needs no conversation key (older servers omit it).
  if (!response.ok || !row || !Number.isSafeInteger(row.revision) || row.revision < 0
    || !['held', 'missing-original', 'missing', 'ready', 'revoked', 'pending-original', 'restore-confirmation'].includes(row.status)
    || typeof row.conversationKey !== 'string' && row.status !== 'held') {
    reportMaintenanceSyncDiagnostic(id, 'read', response.status >= 500 ? 'http-5xx' : response.ok ? 'invalid-ack' : 'http-4xx');
    throw Error('maintenance-authority-unconfirmed');
  }
  if (row.status === 'held') {
    if (quiet !== 'none') throw new TransientAuthorityRead('held');
    return { ...row, conversationKey: typeof row.conversationKey === 'string' ? row.conversationKey : '' };
  }
  return row;
}
async function submit(payload: Submission): Promise<number | undefined> {
  pending.set(payload.aiId, payload);
  const { intentTokens, ...request } = payload;
  let response: Response;
  try { response = await fetch('/api/role-session/maintenance-route', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal: AbortSignal.timeout(8000) });
  } catch (error) { reportMaintenanceSyncDiagnostic(payload.aiId, payload.mode, 'network'); throw error; }
  let ack;
  try { ack = await response.json(); }
  catch (error) { reportMaintenanceSyncDiagnostic(payload.aiId, payload.mode, lostBody(error) ? 'network' : response.status >= 500 ? 'http-5xx' : response.ok ? 'invalid-ack' : 'http-4xx'); throw error; }
  // These are definitive rejections before any write, not lost ACKs. Persist the need
  // for confirmation so a later visibility event/restart cannot create a fresh
  // automatic CAS against the same rejected authority. No credentials persist.
  const originalMismatch = ack?.reason === `${payload.mode}-original-mismatch`
    && (payload.mode === 'seed' || payload.mode === 'refresh');
  if (response.status === 409 && ack?.ok === false && (ack.reason === 'revision-conflict' || originalMismatch)) {
    reportMaintenanceSyncDiagnostic(payload.aiId, payload.mode, originalMismatch ? 'original-mismatch' : 'revision-conflict');
    if (pending.get(payload.aiId) === payload) {
      confirmationRequired.add(payload.aiId);
      pending.delete(payload.aiId);
      try { if (!payload.intentTokens) beginIntent(payload.aiId); }
      finally { failed(payload.aiId); }
    }
    throw Error('maintenance-authority-rejected');
  }
  if (!response.ok || ack?.ok !== true || ack.operationId !== payload.operationId
    || ack.revision !== payload.expectedRevision + 1 || ack.conversationKey !== payload.conversationKey
    || ack.configDigest !== await digest(payload.connection)) {
    reportMaintenanceSyncDiagnostic(payload.aiId, payload.mode, response.status >= 500 ? 'http-5xx' : response.ok ? 'invalid-ack' : 'http-4xx');
    throw Error('maintenance-save-unconfirmed');
  }
  acknowledgements.set(payload.aiId, { signature: signature(payload.connection), revision: ack.revision });
  if (intentTokens) {
    // Only acknowledge markers observed when this explicit intent began. A
    // later change in another tab keeps its own marker and cannot be cleared.
    for (const token of intentTokens) {
      const key = `${INTENTS_KEY}:${token}`;
      const id = localStorage.getItem(key);
      if (id !== null && id !== payload.aiId) throw Error('maintenance-intent-conflict');
      localStorage.removeItem(key);
      if (localStorage.getItem(key) !== null) throw Error('maintenance-intent-not-cleared');
    }
    if (!loadIntents()) throw Error('maintenance-intent-unreadable');
  }
  if (pending.get(payload.aiId) === payload) {
    pending.delete(payload.aiId);
    if (!intents.has(payload.aiId)) confirmationRequired.delete(payload.aiId);
  }
  if (intents.has(payload.aiId)) failed(payload.aiId); else clearFailure(payload.aiId);
  return ack.revision;
}
function submission(id: string, row: Authority, connection: Connection | null, mode: Submission['mode'], intentTokens?: string[]): Submission {
  return { aiId: id, conversationKey: row.conversationKey, expectedRevision: row.revision,
    operationId: crypto.randomUUID(), connection, mode, ...(intentTokens ? { intentTokens } : {}) };
}
function stillSelectedWithoutIntent(id: string, connection: Connection): boolean {
  if (!loadIntents()) { failed(id); return false; }
  const role = useAppStore.getState().roles.find(row => row.id === id);
  return !intents.has(id) && !confirmationRequired.has(id) && !!role && signature(primaryMaintenanceConnection(role)) === signature(connection);
}
/** Upgrade/refill may only seed missing authority or refresh the identical credential.
 * With `refill`, an unreadable authority is handed to that owner without
 * diagnostics or failure; a pending CAS is kept as-is and a lost read beside it
 * still fails visibly. A refill that reuses a read still in flight from an
 * earlier return also receives its outcome, so no request is added and no
 * failure is dropped by a quick leave/return. */
export function syncPrivateMaintenanceRoute(role: Role, connection = primaryMaintenanceConnection(role), refill?: Refill) {
  if (!loadIntents()) { failed(role.id); return Promise.resolve(undefined); }
  if (intents.has(role.id) || confirmationRequired.has(role.id)) return Promise.resolve(undefined);
  if (!connection) return Promise.resolve(undefined);
  const sig = signature(connection), active = automatic.get(role.id);
  if (active?.signature === sig) { if (refill) active.refills.add(refill); return active.job; }
  const refills = new Set<Refill>(refill ? [refill] : []);
  const job = enqueue(role.id, async () => {
    const quiet = !refill ? 'none' : pending.has(role.id) ? 'held' : 'all';
    try {
      const row = await readAuthority(role.id, quiet), expectedDigest = await digest(connection);
      // Another tab may have persisted a change while the authority GET or
      // digest was pending. A stale automatic seed/refresh must stop here.
      if (!stillSelectedWithoutIntent(role.id, connection)) { acknowledgements.delete(role.id); return undefined; }
      const previous = pending.get(role.id);
      if (previous && row.status !== 'ready' && row.status !== 'missing-original') {
        // Foreground recovery owns the original unknown CAS. Only a read of
        // its unchanged precondition permits an exact retry, never a new UUID.
        if (!previous.intentTokens && previous.mode !== 'change'
          && signature(previous.connection) === sig && row.conversationKey === previous.conversationKey
          && row.revision === previous.expectedRevision
          && (previous.mode === 'seed' && row.status === 'missing' && row.revision === 0
            || previous.mode === 'refresh' && row.status === 'pending-original' && row.configDigest === expectedDigest)) {
          return await submit(previous);
        }
        reportMaintenanceSyncDiagnostic(role.id, 'read', 'operation-unconfirmed');
        return undefined;
      }
      if (row.status === 'missing' && row.revision === 0) return await submit(submission(role.id, row, connection, 'seed'));
      if (['ready', 'pending-original', 'missing-original'].includes(row.status) && row.configDigest === expectedDigest) {
        if (row.status === 'pending-original' && row.originalConnectionMatches !== false)
          return await submit(submission(role.id, row, connection, 'refresh'));
        acknowledgements.set(role.id, { signature: signature(connection), revision: row.revision });
        const payload = pending.get(role.id);
        // A matching config alone cannot acknowledge an unknown operation.
        // Only the exact automatic ACK may settle its lost response via GET.
        if (!payload || !payload.intentTokens && payload.mode !== 'change'
          && payload.operationId === row.operationId && payload.expectedRevision + 1 === row.revision
          && payload.conversationKey === row.conversationKey && signature(payload.connection) === signature(connection)) {
          if (payload && pending.get(role.id) === payload) pending.delete(role.id);
          clearFailure(role.id);
        } else reportMaintenanceSyncDiagnostic(role.id, 'read', 'operation-unconfirmed');
        return row.revision;
      }
      acknowledgements.delete(role.id);
      if (row.status !== 'missing-original' && row.status !== 'missing') {
        reportMaintenanceSyncDiagnostic(role.id, 'read', 'authority-mismatch');
        failed(role.id);
      }
      return undefined;
    } catch (error) {
      acknowledgements.delete(role.id);
      if (refills.size && error instanceof TransientAuthorityRead && (error.kind === 'held' || quiet === 'all')) {
        for (const owner of refills) owner.unreadable.set(role.id, error.kind);
        return undefined;
      }
      if (pending.has(role.id)) failed(role.id);
      return undefined;
    }
  });
  automatic.set(role.id, { signature: sig, job, refills });
  void job.finally(() => { if (automatic.get(role.id)?.job === job) automatic.delete(role.id); }).catch(() => {});
  return job;
}
/** Persist intent before the local setting changes. If this journal cannot be
 * confirmed, the calling settings action must keep its previous local value. */
export function preparePrimaryMaintenanceSettingsChange(before: Settings, after: Settings): (() => void) & { rollback: () => void } {
  const starts: Array<() => void> = [];
  const rollbacks: Array<() => void> = []; let started = false;
  const rollbackPrepared = () => {
    const errors: unknown[] = [];
    for (const rollback of [...rollbacks].reverse()) { try { rollback(); } catch (error) { errors.push(error); } }
    if (errors.length) throw new AggregateError(errors, 'maintenance-rollback-unconfirmed');
  };
  try { for (const oldRole of before.roles) {
    const nextRole = after.roles.find(role => role.id === oldRole.id);
    const previous = primaryMaintenanceConnection(oldRole, before);
    const next = nextRole ? primaryMaintenanceConnection(nextRole, after) : null;
    if (signature(previous) === signature(next)) continue;
    const oldAck = acknowledgements.get(oldRole.id), oldPending = pending.get(oldRole.id);
    acknowledgements.delete(oldRole.id); pending.delete(oldRole.id);
    let tokens: string[];
    const created: string[] = [];
    rollbacks.push(() => {
      for (const token of created) {
        const key = `${INTENTS_KEY}:${token}`;
        const value = localStorage.getItem(key);
        if (value === null) continue;
        if (value !== oldRole.id) throw Error('maintenance-rollback-intent-changed');
        localStorage.removeItem(key);
        if (localStorage.getItem(key) !== null) throw Error('maintenance-rollback-unconfirmed');
      }
      if (!loadIntents()) throw Error('maintenance-rollback-unreadable');
      if (oldAck && !acknowledgements.has(oldRole.id)) acknowledgements.set(oldRole.id, oldAck);
      if (oldPending && !pending.has(oldRole.id)) pending.set(oldRole.id, oldPending);
    });
    try { tokens = beginIntent(oldRole.id, created); } catch (error) { failed(oldRole.id); throw error; }
    starts.push(() => { void enqueue(oldRole.id, async () => {
      try {
        const row = await readAuthority(oldRole.id);
        if (row.status === 'held' || row.revision > 0 && row.configDigest !== await digest(previous)) throw Error('maintenance-settings-conflict');
        return await submit(submission(oldRole.id, row, next, 'change', tokens));
      } catch { failed(oldRole.id); return undefined; }
    }); });
  } } catch (error) { rollbackPrepared(); throw error; }
  return Object.assign(() => { started = true; for (const start of starts) start(); }, {
    rollback() { if (!started) rollbackPrepared(); },
  });
}
/** Explicit action compatibility; production actions prepare before mutation. */
export function notePrimaryMaintenanceSettingsChange(before: Settings, after: Settings): void {
  try { preparePrimaryMaintenanceSettingsChange(before, after)(); } catch { /* visible failure retained */ }
}
/** Cached metadata only: this adds no network wait/model request to ordinary send. */
export function privateMaintenanceRevisionFor(aiId: string, connection: Connection): number | undefined {
  if (!stillSelectedWithoutIntent(aiId, connection)) return undefined;
  const ack = acknowledgements.get(aiId);
  return ack?.signature === signature(connection) ? ack.revision : undefined;
}
/** First-chat bootstrap completes after the server has accepted its snapshot. */
export function ensurePrivateMaintenanceRevision(aiId: string): void {
  const role = useAppStore.getState().roles.find(row => row.id === aiId);
  const connection = role && primaryMaintenanceConnection(role);
  if (role && connection && !pending.has(aiId) && privateMaintenanceRevisionFor(aiId, connection) === undefined)
    void syncPrivateMaintenanceRoute(role, connection);
}
/** Human retry reuses the exact original CAS/op; it never adopts a newer revision. */
export function retryPrivateMaintenanceSync(): void {
  const payload = pending.get(failureRole);
  if (!payload) return;
  const role = useAppStore.getState().roles.find(row => row.id === payload.aiId);
  const current = role ? primaryMaintenanceConnection(role) : null;
  if (signature(current) !== signature(payload.connection)) return;
  void enqueue(payload.aiId, async () => {
    // Selection and pending ownership may change while this retry is queued.
    // A later tab intent is also a new authority, even if its value matches.
    if (!loadIntents() || pending.get(payload.aiId) !== payload) return undefined;
    const latest = useAppStore.getState().roles.find(row => row.id === payload.aiId);
    if (signature(latest ? primaryMaintenanceConnection(latest) : null) !== signature(payload.connection)) return undefined;
    const tokens = intents.get(payload.aiId);
    if (tokens && [...tokens].some(token => !payload.intentTokens?.includes(token))) return undefined;
    try { return await submit(payload); } catch { failed(payload.aiId); return undefined; }
  });
}
/** A separate explicit human confirmation may choose the current local primary
 * after a conflict/restore. Ordinary startup, hydration and retry never do this. */
export function confirmCurrentPrivateMaintenanceConnection(): void {
  const id = failureRole;
  const role = useAppStore.getState().roles.find(row => row.id === id);
  const connection = role ? primaryMaintenanceConnection(role) : null;
  if (!id || !role && !intents.has(id) || canRetryPrivateMaintenanceSync()) return;
  pending.delete(id); // A different current setting requires a new explicit intent.
  let tokens: string[];
  try { tokens = beginIntent(id); } catch { failed(id); return; }
  void enqueue(id, async () => {
    try {
      const row = await readAuthority(id);
      const latest = useAppStore.getState().roles.find(item => item.id === id);
      if (signature(latest ? primaryMaintenanceConnection(latest) : null) !== signature(connection) || row.status === 'held') throw Error('maintenance-settings-conflict');
      return await submit(submission(id, row, connection, 'change', tokens));
    } catch { failed(id); return undefined; }
  });
}
export function installPrivateMaintenanceRouteSync(): () => void {
  if (loadIntents()) for (const id of intents.keys()) failed(id);
  else {
    const first = useAppStore.getState().roles[0];
    if (first) failed(first.id);
  }
  // A return/hide starts a new epoch; an older epoch's retry or report is dropped
  // because the newer return re-reads every role or adopts its in-flight read.
  let epoch = 0, disposed = false;
  let retry: { ids: Set<string>; cancel: () => void } | null = null;
  const cancelRetry = () => { retry?.cancel(); retry = null; };
  const refill = (rows: Array<[Role, Connection]>, at: number, retried: boolean) => {
    if (!rows.length) return;
    const collected: Refill = { unreadable: new Map() };
    void Promise.all(rows.map(([role, connection]) => syncPrivateMaintenanceRoute(role, connection, collected))).then(() => {
      if (disposed || at !== epoch || !collected.unreadable.size) return;
      if (!retried) { scheduleRetry(at, [...collected.unreadable.keys()]); return; }
      const ids: Record<Unreadable, string[]> = { network: [], held: [] };
      for (const [id, kind] of collected.unreadable) ids[kind].push(id);
      reportMaintenanceRefillDiagnostic(ids.network.length, ids.held.length, ids);
    }).catch(() => {});
  };
  // Exactly one bounded re-read per epoch: after `online` (capped) when the
  // device reports offline, then a short delay. Only the same still-selected
  // credential is re-read; any write still needs a fresh successful read.
  const scheduleRetry = (at: number, ids: string[]) => {
    if (retry) { for (const id of ids) retry.ids.add(id); return; }
    const owned = new Set(ids);
    let timer: ReturnType<typeof setTimeout> | undefined, online: (() => void) | undefined;
    const fire = () => {
      cancelRetry();
      if (disposed || at !== epoch || document.hidden) return;
      const rows: Array<[Role, Connection]> = [];
      for (const id of owned) {
        const role = useAppStore.getState().roles.find(row => row.id === id), connection = role && primaryMaintenanceConnection(role);
        if (role && connection && attempted.get(id) === signature(connection)) rows.push([role, connection]);
      }
      refill(rows, at, true);
    };
    const delay = () => {
      if (online) window.removeEventListener('online', online);
      online = undefined; clearTimeout(timer); timer = setTimeout(fire, REFILL_RETRY_MS);
    };
    if (typeof navigator !== 'undefined' && navigator.onLine === false && typeof window !== 'undefined') {
      online = delay; window.addEventListener('online', online); timer = setTimeout(delay, REFILL_ONLINE_WAIT_MS);
    } else delay();
    retry = { ids: owned, cancel() { clearTimeout(timer); if (online) window.removeEventListener('online', online); } };
  };
  const seed = () => {
    const rows: Array<[Role, Connection]> = [];
    for (const role of useAppStore.getState().roles) {
      const connection = primaryMaintenanceConnection(role), sig = signature(connection);
      if (!connection || attempted.get(role.id) === sig) continue;
      attempted.set(role.id, sig); rows.push([role, connection]);
    }
    refill(rows, epoch, false);
  };
  const visible = () => { epoch++; cancelRetry(); if (!document.hidden) { attempted.clear(); seed(); } };
  // Hydration/visibility may refill identical authority. Explicit settings actions
  // own changes; a store subscriber must not race them by seeding the new value.
  const unsubscribe = useAppStore.persist.onFinishHydration(seed);
  document.addEventListener('visibilitychange', visible); seed();
  return () => { disposed = true; cancelRetry(); unsubscribe(); document.removeEventListener('visibilitychange', visible); };
}
