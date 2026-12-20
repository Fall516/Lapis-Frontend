import { parseDiaryRecordProtocols, type StructuredDiaryRecord } from '../../shared/diaryRecordProtocol.mjs';
import { restoreChatArtifacts } from './chatArtifacts.ts';
import type { NamedArtifactVault } from './markdownFences.ts';

export interface DiaryRecordTransport {
  read(id: number): Promise<{ data: Record<string, unknown> | null; error?: unknown }>;
  insert(row: Record<string, unknown>): Promise<{ error?: unknown }>;
  committed(row: Record<string, unknown>): void;
  prepare?(record: PendingDiaryRecord): Promise<void>;
  finish?(record: PendingDiaryRecord): Promise<void>;
}

type Entry = NonNullable<StructuredDiaryRecord['entry']>;
export interface DiaryRecordIdentity {
  requestId?: unknown;
  cid?: unknown;
  roomId?: string | null;
  ordinal: number;
}
export interface PendingDiaryRecord {
  version: 1;
  aiId: string;
  identity: DiaryRecordIdentity;
  entry: Entry;
  id: number;
}

/** Stable original identity, shared by pre-consumption storage and DB recovery. */
export async function diaryRecordOriginal(aiId: string, identity: DiaryRecordIdentity, entry: Entry): Promise<PendingDiaryRecord> {
  if (!aiId.trim()) throw new Error('日记缺少角色身份');
  const requestId = String(identity.requestId ?? '').trim();
  const cid = String(identity.cid ?? '').trim();
  if (!requestId && !cid) throw new Error('日记缺少稳定回复身份');
  if (!Number.isSafeInteger(identity.ordinal) || identity.ordinal < 0) throw new Error('日记原件序号无效');
  const roomId = typeof identity.roomId === 'string' ? identity.roomId.trim() || null : null;
  const replyKey = requestId ? ['request', requestId] : ['cid', cid];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(['chat-diary-v2', aiId, roomId, replyKey, identity.ordinal])));
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const id = -Number.parseInt(hex.slice(0, 13), 16) - 1;
  // CID remains revocation evidence; it never changes the request-based DB key.
  return { version: 1, aiId, identity: { requestId, cid, roomId, ordinal: identity.ordinal }, entry, id };
}

/** Same response has the same unique DB key across tabs, retries and restarts.
 * A hash collision or subsequent human edit fails exact readback, never UPDATEs. */
export async function commitDiaryRecord(aiId: string, identity: DiaryRecordIdentity, entry: Entry, transport: DiaryRecordTransport): Promise<number> {
  const record = await diaryRecordOriginal(aiId, identity, entry);
  const id = record.id;
  const row = { ...entry, ai_id: aiId, author: aiId, id };
  // The paid original survives page/connection loss before any remote write.
  await transport.prepare?.(record);
  const exact = (data: Record<string, unknown> | null) => !!data && Object.entries(row).every(([key, value]) => data[key] === value);
  const before = await transport.read(id);
  if (before.error) throw new Error('尚未确认日记保存状态');
  if (before.data) {
    if (!exact(before.data)) throw new Error('日记原件已变更，未覆盖');
  } else {
    // Even an uncertain insert is followed only by a read. The next recovery
    // uses this same unique ID; it cannot purchase another model response.
    try { await transport.insert(row); } catch { /* exact readback decides */ }
    const after = await transport.read(id);
    if (after.error || !exact(after.data)) throw new Error('尚未确认日记保存状态');
  }
  transport.committed(row);
  // DB readback is already exact; a local cleanup failure leaves a harmless
  // pending original for the next zero-model readback, never another response.
  try { await transport.finish?.(record); } catch { /* leave durable pending */ }
  return id;
}

/** Called on artifact-vault text before ANY legacy protocol normalisation.
 * Restore artifact tokens inside the JSON before parsing the original bytes. */
export function takeDiaryRecords(text: string, vault: NamedArtifactVault, hide = false): { text: string; entries: Entry[]; invalid: boolean } {
  const spans = parseDiaryRecordProtocols(text);
  const entries: Entry[] = [];
  let out = '', cursor = 0, invalid = false;
  const consumedTokens = new Set<string>();
  for (const span of spans) {
    const nested = vault.entries.filter(item => span.raw.includes(item.token));
    for (const item of nested) consumedTokens.add(item.token);
    const original = parseDiaryRecordProtocols(restoreChatArtifacts(span.raw, { text: span.raw, entries: nested }));
    const entry = original.length === 1 ? original[0].entry : null;
    out += text.slice(cursor, span.start);
    if (entry) {
      entries.push(entry);
      out += hide ? '' : '（日记正在保存，保存结果稍后显示）';
    } else {
      invalid = true;
      out += hide ? '' : '（这篇日记的格式不完整，尚未保存）';
    }
    cursor = span.end;
  }
  // These artifacts were diary body bytes, not chat attachments. The generic
  // artifact restorer otherwise appends every consumed token as a lost file.
  vault.entries = vault.entries.filter(item => !consumedTokens.has(item.token));
  return { text: out + text.slice(cursor), entries, invalid };
}
