import { formatSourceMessageTime } from '../../shared/memoryTime.mjs';
import { fetchRelayCompletion } from './relayCompletionTransport.ts';

export interface DistillSourceMessage {
  id: string; timestamp: number; role: string; content: string; aiId?: string; images?: unknown[];
  distillEventSpeakerAiId?: string | null;
}
export function buildDistillSource(messages: DistillSourceMessage[], roomId: string | undefined,
  userName: string, roleId: string, roleName: string, nameOf: (id?: string) => string) {
  return { version: 1, roomId: roomId || null, rows: messages.map(message => ({
    id: message.id, timestamp: message.timestamp, role: message.role,
    aiId: Object.hasOwn(message, 'distillEventSpeakerAiId') ? message.distillEventSpeakerAiId ?? null : message.aiId || null,
    content: message.content, imagesCount: Array.isArray(message.images) ? message.images.length : 0,
    speaker: message.role === 'user' ? userName : (message.aiId || 'companion') === roleId ? roleName : nameOf(message.aiId),
  })) };
}
export function renderDistillSource(source: ReturnType<typeof buildDistillSource>): string {
  return source.rows.map(row => `${formatSourceMessageTime(row.timestamp, row.role)} ${row.speaker}：${row.content}`).join('\n');
}
export interface PaidDistillClientReceipt { key: string; raw: string }
const RECEIPT_PREFIX = 'pgy-distill-paid-receipt-v1:';
const receiptKey = (roleId: string, requestId: string) => `${RECEIPT_PREFIX}${encodeURIComponent(roleId)}:${encodeURIComponent(requestId)}`;
function sameSourceIdentity(before: any, current: any): boolean {
  if (before?.version !== 1 || current?.version !== 1 || before.roomId !== current.roomId
    || !Array.isArray(before.rows) || !Array.isArray(current.rows) || !before.rows.length
    || before.rows.length !== current.rows.length || before.rows.length > 60) return false;
  const identity = (source: any) => source.rows.map((row: any) => ({
    id: row.id, timestamp: row.timestamp, role: row.role, aiId: row.aiId,
    content: row.content, imagesCount: row.imagesCount,
  }));
  return JSON.stringify(identity(before)) === JSON.stringify(identity(current));
}
export function paidDistillReceiptRequest(payload: any, storage: Pick<Storage, 'getItem'>): { payload: any; existing: boolean; raw?: string } {
  // An unreadable or incompatible paid receipt must never be treated as a brand-new task.
  const raw = storage.getItem(receiptKey(payload.roleId, payload.jobId));
  if (raw === null) return { payload, existing: false };
  const stored = JSON.parse(raw);
  if (stored?.version !== 1 || stored.roleId !== payload.roleId || stored.requestId !== payload.jobId
    || stored.conversationKey !== payload.conversationKey || stored.baseUrl !== payload.baseUrl || stored.model !== payload.model
    || !sameSourceIdentity(stored.sources, payload.distillSource)
    || !Array.isArray(stored.messages) || stored.messages.length !== 1 || stored.messages[0]?.role !== 'user'
    || typeof stored.messages[0]?.content !== 'string') throw new Error('paid distill receipt identity unconfirmed');
  return { existing: true, raw, payload: { ...payload, messages: stored.messages, distillSource: stored.sources } };
}
export function exactRecoveredRowsConfirmed(rows: Array<{ content: string; source_id: string }>, stored: any[] | null, sourceId: string): boolean {
  if (!rows.length || !stored || rows.some(row => row.source_id !== sourceId)) return false;
  const present = new Set(stored.filter(row => row?.archived === false && row.source_id === sourceId && typeof row.content === 'string').map(row => row.content));
  return rows.every(row => present.has(row.content));
}
export function exactRecoveredCursorConfirmed(cursor: number, cursorRef: string, stored: any): boolean {
  return Number(stored?.stats?.cursor_ts) === cursor && String(stored?.stats?.cursor_ref || '') === cursorRef;
}
export function completePaidNoneResponse(data: any): boolean {
  return typeof data?.text === 'string' && data.text.trim() === '无' && data.finishReason !== 'length'
    && !!data.usage && data.usage.partial !== true && Number.isFinite(data.usage.prompt_tokens)
    && Number.isFinite(data.usage.completion_tokens) && data.usage.prompt_tokens >= 0 && data.usage.completion_tokens >= 0;
}
export function capturePaidDistillClientReceipt(payload: any, data: any, storage: Pick<Storage, 'getItem' | 'setItem'>): PaidDistillClientReceipt | null {
  try {
    const key = receiptKey(payload.roleId, payload.jobId);
    const raw = JSON.stringify({ version: 1, roleId: payload.roleId, requestId: payload.jobId,
      conversationKey: payload.conversationKey, baseUrl: payload.baseUrl, model: payload.model,
      sources: payload.distillSource, messages: payload.messages,
      response: { text: data.text, usage: data.usage ?? null, finishReason: data.finishReason ?? '',
        ...(typeof data.paidResultId === 'string' ? { paidResultId: data.paidResultId } : {}) },
    });
    if (raw.length > 2 * 1024 * 1024) return null;
    if ('length' in storage && 'key' in storage) {
      const disk = storage as Storage;
      let bytes = 0, count = 0;
      for (let i = 0; i < disk.length; i++) {
        const name = disk.key(i);
        if (name?.startsWith(RECEIPT_PREFIX) && name !== key) { count++; bytes += (disk.getItem(name) || '').length; }
      }
      if (count >= 200 || bytes + raw.length > 4 * 1024 * 1024) return null;
    }
    storage.setItem(key, raw);
    return storage.getItem(key) === raw ? { key, raw } : null;
  } catch { return null; }
}
export function invalidatePaidDistillClientReceipts(roleId: string, storage: Pick<Storage, 'key' | 'length' | 'removeItem'>): void {
  try {
    const prefix = `${RECEIPT_PREFIX}${encodeURIComponent(roleId)}:`;
    const names: string[] = [];
    for (let i = 0; i < storage.length; i++) { const key = storage.key(i); if (key?.startsWith(prefix)) names.push(key); }
    for (const name of names) storage.removeItem(name);
  } catch { /* Server forget invalidation remains authoritative. */ }
}
export function clearPaidDistillClientReceipt(receipt: PaidDistillClientReceipt | null, storage: Pick<Storage, 'getItem' | 'removeItem'>): void {
  if (!receipt) return;
  try { if (storage.getItem(receipt.key) === receipt.raw) storage.removeItem(receipt.key); } catch { /* Keep the server's paid-result copy. */ }
}
export async function acknowledgePaidDistillNone(payload: any, paidResultId: string, fetcher: typeof fetch, signal: AbortSignal,
  isStillCurrent: () => boolean, storage: Pick<Storage, 'getItem'>): Promise<boolean> {
  try {
    if (!isStillCurrent() || signal.aborted || !/^[a-f0-9]{64}$/.test(paidResultId)) return false;
    const prior = paidDistillReceiptRequest(payload, storage);
    if (!prior.existing) return false;
    const original = prior.payload;
    const response = await fetcher('/api/distill/paid-result/ack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ roleId: original.roleId, requestId: original.jobId, baseUrl: original.baseUrl, model: original.model,
        conversationKey: original.conversationKey, messages: original.messages, distillSource: original.distillSource, paidResultId }),
    });
    const result = await response.json().catch(() => null);
    return response.ok && result?.completed === true && result.kind === 'none' && result.paidResultId === paidResultId
      && isStillCurrent() && !signal.aborted && storage.getItem(receiptKey(payload.roleId, payload.jobId)) === prior.raw;
  } catch { return false; }
}
export async function drainPendingPaidNoneAcks(roleId: string, scope: { baseUrl: string; model: string; conversationKey: string },
  fetcher: typeof fetch, signal: AbortSignal, isStillCurrent: () => boolean, storage: Storage): Promise<{ completed: number; blocked: boolean }> {
  let completed = 0;
  try {
    if (!isStillCurrent() || signal.aborted) return { completed, blocked: true };
    const prefix = `${RECEIPT_PREFIX}${encodeURIComponent(roleId)}:`;
    const names: string[] = [];
    for (let i = 0; i < storage.length; i++) { const key = storage.key(i); if (key?.startsWith(prefix)) names.push(key); }
    if (names.length > 200) return { completed, blocked: true };
    for (const key of names) {
      const raw = storage.getItem(key);
      if (raw === null) return { completed, blocked: true };
      const stored = JSON.parse(raw);
      if (stored?.version !== 1 || stored.roleId !== roleId || typeof stored.response?.text !== 'string') return { completed, blocked: true };
      if (stored.response.text.trim() !== '无') continue;
      if (stored.baseUrl !== scope.baseUrl || stored.model !== scope.model || stored.conversationKey !== scope.conversationKey
        || typeof stored.requestId !== 'string' || key !== receiptKey(roleId, stored.requestId)) return { completed, blocked: true };
      const payload = { roleId, jobId: stored.requestId, ...scope, messages: stored.messages, distillSource: stored.sources };
      let paidResultId = stored.response.paidResultId;
      let currentRaw = raw;
      if (typeof paidResultId !== 'string') {
        // A legacy local receipt may predate capture identity markers. Query only the paid result,
        // using its existing receipt so missing/denied retrieval can never dispatch a new model.
        const recovered = await recoverOrDispatchDistill(payload, fetcher, signal, isStillCurrent, storage);
        if (!recovered.response.ok || recovered.data.text?.trim() !== '无' || !recovered.receipt) return { completed, blocked: true };
        paidResultId = recovered.data.paidResultId;
        currentRaw = recovered.receipt.raw;
      }
      if (!(await acknowledgePaidDistillNone(payload, paidResultId, fetcher, signal, isStillCurrent, storage))) {
        return { completed, blocked: true };
      }
      clearPaidDistillClientReceipt({ key, raw: currentRaw }, storage);
      if (storage.getItem(key) !== null) return { completed, blocked: true };
      completed++;
    }
    return { completed, blocked: false };
  } catch { return { completed, blocked: true }; }
}
export async function recoverOrDispatchDistill(payload: any, fetcher: typeof fetch, signal: AbortSignal,
  isStillCurrent: () => boolean, storage: Pick<Storage, 'getItem' | 'setItem'>, relayTimeoutMs?: number) {
  if (!isStillCurrent() || signal.aborted) throw new Error('distill context changed before recovery');
  const prior = paidDistillReceiptRequest(payload, storage);
  const original = prior.payload;
  const headers = { 'Content-Type': 'application/json' };
  const recoverySignal = relayTimeoutMs && relayTimeoutMs > 0 ? AbortSignal.any([signal, AbortSignal.timeout(relayTimeoutMs)]) : signal;
  const recovery = await fetcher('/api/distill/paid-result', { method: 'POST', headers, signal: recoverySignal,
    body: JSON.stringify({ roleId: original.roleId, requestId: original.jobId, baseUrl: original.baseUrl, model: original.model,
      conversationKey: original.conversationKey, messages: original.messages, distillSource: original.distillSource }),
  });
  let response = recovery;
  // Old servers and unkeyed self-funded API clients retain the original dispatch contract.
  // Existing server admission still rejects every already-paid identical task/source.
  if (recovery.status === 404 || recovery.status === 401) {
    if (prior.existing) throw new Error('existing paid distill result unavailable; no repurchase');
    if (!isStillCurrent() || signal.aborted) throw new Error('distill context changed before dispatch');
    response = await fetchRelayCompletion('/api/relay-complete', { method: 'POST', headers, signal,
      relayTimeoutMs, body: JSON.stringify(payload) }, { fetcher, isStillValid: isStillCurrent });
  }
  const data = await response.json().catch(() => ({}));
  if (response === recovery && response.ok && (!isStillCurrent() || signal.aborted)) throw new Error('distill context changed after recovery');
  if (response === recovery && response.ok && (data.recovered !== true || typeof data.text !== 'string')) {
    throw new Error('unconfirmed paid distill retrieval');
  }
  if (prior.existing && response.ok && storage.getItem(receiptKey(payload.roleId, payload.jobId)) !== prior.raw) {
    throw new Error('paid distill receipt changed during recovery');
  }
  // Persist before any asynchronous parsing/database write; the normal response never stores credentials.
  const receipt = response.ok && isStillCurrent() ? capturePaidDistillClientReceipt(original, data, storage) : null;
  if (response === recovery && response.ok && !receipt) throw new Error('paid distill recovery receipt was not durably confirmed');
  return { response, data, receipt };
}
