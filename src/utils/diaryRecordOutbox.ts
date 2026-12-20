import { idbAtomicUpdate, idbGet, idbSet } from './idbStore.ts';
import type { PendingDiaryRecord } from './diaryRecordSettlement.ts';
import { parseDiaryRecordProtocols } from '../../shared/diaryRecordProtocol.mjs';

const INDEX = 'diary-original-outbox:v1:index';
const keyFor = (id: number) => 'diary-original-outbox:v1:' + id;
const revokeKey = (requestId: string) => 'diary-original-outbox:v1:revoked:' + requestId;
const revokedDiaryRequests = new Set<string>();
export function diaryReplyLocallyRevoked(requestId: unknown): boolean {
  const id = String(requestId ?? '').trim();
  if (!id) return false;
  if (revokedDiaryRequests.has(id)) return true;
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(revokeKey(id)) === '1'; }
  catch { return true; } // Unreadable cancellation journal cannot authorize a write.
}
/** The original stays intact. Revocation outlives the chat's bounded UI ledger. */
export async function revokeDiaryReply(requestId: string): Promise<void> {
  const id = requestId.trim();
  if (!id) return;
  revokedDiaryRequests.add(id);
  // A tiny independent write-ahead marker survives an aborted IDB transaction.
  // If both stores fail, retain the runtime revocation and report failure.
  let journaled = false;
  try { if (typeof localStorage !== 'undefined') { localStorage.setItem(revokeKey(id), '1'); journaled = true; } } catch { /* IDB may still commit. */ }
  try { await idbSet(revokeKey(id), true); }
  catch (error) { if (!journaled) throw error; }
}
export async function diaryReplyPersistentlyRevoked(requestId: unknown): Promise<boolean> {
  const id = String(requestId ?? '').trim();
  if (!id) return false;
  return diaryReplyLocallyRevoked(id) || await idbGet(revokeKey(id)) === true;
}
const same = (a: unknown, b: PendingDiaryRecord) => JSON.stringify(a) === JSON.stringify(b);

function withDiaryRevocationEvidence(existing: unknown, incoming: PendingDiaryRecord): PendingDiaryRecord {
  if (existing === undefined || same(existing, incoming)) return incoming;
  if (!valid(existing)) throw new Error('日记待存原件冲突，未覆盖');
  const oldCid = String(existing.identity.cid ?? '').trim();
  const newCid = String(incoming.identity.cid ?? '').trim();
  // Upgrade old request-keyed originals without changing their bytes or key.
  // An omitted/conflicting CID cannot erase a previously recorded revocation ID.
  if (!existing.identity.requestId || !newCid || oldCid && oldCid !== newCid
    || !same({ ...existing, identity: { ...existing.identity, cid: newCid } }, incoming)) {
    throw new Error('日记待存原件冲突，未覆盖');
  }
  return incoming;
}

function valid(value: unknown): value is PendingDiaryRecord {
  const row = value as PendingDiaryRecord | undefined;
  if (!row || row.version !== 1 || typeof row.aiId !== 'string' || !row.aiId.trim()
    || !Number.isSafeInteger(row.id) || row.id >= 0 || !row.identity
    || !Number.isSafeInteger(row.identity.ordinal) || row.identity.ordinal < 0
    || !(typeof row.identity.requestId === 'string' && row.identity.requestId.trim())
      && !(typeof row.identity.cid === 'string' && row.identity.cid.trim())
    || !(row.identity.roomId === null || typeof row.identity.roomId === 'string')) return false;
  const entry = row.entry;
  if (!entry) return false;
  const parsed = parseDiaryRecordProtocols('[日记原件:' + JSON.stringify({
    date: entry.date, importance: entry.importance, title: entry.title, content: entry.content,
  }) + ']')[0]?.entry;
  return !!parsed && Object.keys(entry).length === Object.keys(parsed).length
    && Object.entries(parsed).every(([key, value]) => (entry as Record<string, unknown>)[key] === value);
}

export async function prepareDiaryRecord(record: PendingDiaryRecord): Promise<void> {
  if (!valid(record)) throw new Error('日记待存原件无效');
  const key = keyFor(record.id);
  const requestId = String(record.identity.requestId ?? '').trim();
  if (diaryReplyLocallyRevoked(requestId)) throw new Error('原回复已撤销，原件停止自动保存');
  const revoked = revokeKey(requestId);
  await idbAtomicUpdate([INDEX, key, revoked], values => {
    if (values[revoked] === true || diaryReplyLocallyRevoked(requestId)) throw new Error('原回复已撤销，原件停止自动保存');
    const original = withDiaryRevocationEvidence(values[key], record);
    const ids = Array.isArray(values[INDEX]) ? values[INDEX] as number[] : [];
    if (values[INDEX] !== undefined && !Array.isArray(values[INDEX])) throw new Error('日记待存索引未确认');
    return { set: { [INDEX]: [...new Set([...ids, record.id])], [key]: original }, result: undefined };
  });
}

export async function finishDiaryRecord(record: PendingDiaryRecord): Promise<void> {
  const key = keyFor(record.id);
  await idbAtomicUpdate([INDEX, key], values => {
    if (!same(values[key], record)) return { result: undefined };
    if (!Array.isArray(values[INDEX])) throw new Error('日记待存索引未确认');
    return { set: { [INDEX]: (values[INDEX] as number[]).filter(id => id !== record.id) }, del: [key], result: undefined };
  });
}

export async function pendingDiaryRecords(): Promise<PendingDiaryRecord[]> {
  const index = await idbGet<unknown>(INDEX);
  if (index === undefined) return [];
  if (!Array.isArray(index)) throw new Error('日记待存索引未确认');
  const records: PendingDiaryRecord[] = [];
  for (const id of index) {
    if (!Number.isSafeInteger(id) || id >= 0) continue;
    const record = await idbGet<unknown>(keyFor(id));
    if (valid(record) && record.id === id && !await diaryReplyPersistentlyRevoked(record.identity.requestId)) records.push(record);
  }
  return records;
}
