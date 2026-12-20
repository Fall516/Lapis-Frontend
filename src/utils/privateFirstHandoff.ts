/** Positive, local custody of an unattempted private-chat request. It is not a receipt. */
export type PrivateFirstHandoffIdentity = Readonly<{
  requestId: string;
  aiId: string;
  chatSurface: 'private-chat' | 'private-game-assistant';
  timestamp: number;
}>;

// One compact, bounded cache row. No message text, attachment, prompt, or connection data.
export const PRIVATE_FIRST_HANDOFF_KEY = 'private-chat-first-handoff:v1';
const MAX_AGE_MS = 72 * 60 * 60_000;
const MAX_PROOFS = 128;

type RecordBook = { version: 1; pending: PrivateFirstHandoffIdentity[] };

function valid(value: unknown, now: number): value is PrivateFirstHandoffIdentity {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<PrivateFirstHandoffIdentity>;
  return typeof row.requestId === 'string' && !!row.requestId && typeof row.aiId === 'string' && !!row.aiId
    && (row.chatSurface === 'private-chat' || row.chatSurface === 'private-game-assistant')
    && typeof row.timestamp === 'number' && Number.isSafeInteger(row.timestamp)
    && now >= row.timestamp && now - row.timestamp < MAX_AGE_MS;
}

function pending(book: unknown, now: number): PrivateFirstHandoffIdentity[] {
  const row = book as Partial<RecordBook> | null;
  return row?.version === 1 && Array.isArray(row.pending) ? row.pending.filter(proof => valid(proof, now)) : [];
}

function same(a: PrivateFirstHandoffIdentity, b: PrivateFirstHandoffIdentity): boolean {
  return a.requestId === b.requestId && a.aiId === b.aiId && a.chatSurface === b.chatSurface && a.timestamp === b.timestamp;
}

export function hasPrivateFirstHandoff(book: unknown, identity: PrivateFirstHandoffIdentity, now: number): boolean {
  return valid(identity, now) && pending(book, now).some(proof => same(proof, identity));
}

/** Only the new-click path may issue. Restore/requeue must never invoke `issue`. */
export function updatePrivateFirstHandoff(book: unknown, action: 'issue' | 'consume',
  identity: PrivateFirstHandoffIdentity, now: number): RecordBook | undefined {
  if (!valid(identity, now)) return undefined;
  const rows = pending(book, now);
  if (action === 'issue') {
    if (rows.some(proof => proof.requestId === identity.requestId)) return undefined;
    const { requestId, aiId, chatSurface, timestamp } = identity;
    return { version: 1, pending: [...rows, { requestId, aiId, chatSurface, timestamp }].slice(-MAX_PROOFS) };
  }
  if (!rows.some(proof => same(proof, identity))) return undefined;
  return { version: 1, pending: rows.filter(proof => proof.requestId !== identity.requestId) };
}

/** Queue IDB operations synchronously on the transaction: only oncomplete grants authority. */
export function updatePrivateFirstHandoffTransaction(tx: IDBTransaction, action: 'issue' | 'consume',
  identity: PrivateFirstHandoffIdentity, resolve: (ok: boolean) => void, reject: (reason: unknown) => void,
  wal?: { value: unknown }): void {
  const store = tx.objectStore('cache');
  const read = store.get(PRIVATE_FIRST_HANDOFF_KEY);
  let committed = false;
  tx.oncomplete = () => resolve(committed);
  tx.onabort = () => reject(tx.error || new Error('Private chat custody transaction aborted'));
  tx.onerror = () => reject(tx.error || new Error('Private chat custody transaction failed'));
  const fail = (error: unknown) => {
    reject(error);
    try { tx.abort(); } catch { /* the shared lifecycle may already have aborted it */ }
  };
  read.onsuccess = () => {
    try {
      const next = updatePrivateFirstHandoff(read.result?.value, action, identity, Date.now());
      if (!next) return;
      if (action === 'issue') {
        store.put({ key: PRIVATE_FIRST_HANDOFF_KEY, value: next });
        committed = true;
        return;
      }
      const walKey = `pending-chat-payload:${identity.requestId}`;
      const original = store.get(walKey);
      original.onsuccess = () => {
        try {
          // Even the light/direct path must yield to an original already in custody.
          if (original.result !== undefined) return;
          if (wal) store.add({ key: walKey, value: wal.value });
          store.put({ key: PRIVATE_FIRST_HANDOFF_KEY, value: next });
          committed = true;
        } catch (error) { fail(error); }
      };
    } catch (error) { fail(error); }
  };
}

export type PrivatePreparationGuard = <T>(run: () => T) => Promise<{ started: false } | { started: true; value: T }>;

/** One preparation may offer light and then full, but not two independent first attempts. */
export function createPrivateFirstHandoffSession(
  consume: (wal?: { value: unknown }) => Promise<boolean>,
  canHandoff: () => boolean,
  decoratePayload: (payload: any) => any = payload => payload,
) {
  type Edge = 'light' | 'direct' | 'full';
  let edge: Edge | undefined;
  let claim: Promise<boolean> | undefined;
  let writing = false;
  const begin = (wal?: { value: unknown }) => {
    // Assign the latch before running any possibly asynchronous storage code.
    claim = Promise.resolve().then(() => canHandoff() && consume(wal));
    return claim;
  };
  const stillOwns = async (pending: Promise<boolean>) => await pending && canHandoff();
  return {
    canHandoff,
    decoratePayload,
    async runAuxiliary<T>(run: () => T): Promise<{ started: false } | { started: true; value: T }> {
      // Capabilities and paid recall may precede the final payload. They share
      // custody with this preparation but cannot authorize delivery on their own.
      if (!canHandoff() || edge === 'direct' || !await stillOwns(claim ?? begin()) || !canHandoff()) return { started: false };
      return { started: true, value: run() };
    },
    async runExternal<T>(next: 'light' | 'direct', run: () => T): Promise<{ started: false } | { started: true; value: T }> {
      if (edge || !canHandoff()) return { started: false };
      edge = next;
      if (!await stillOwns(claim ?? begin()) || !canHandoff()) return { started: false };
      return { started: true, value: run() };
    },
    async writeOriginal<T>(value: T, afterClaim: (value: T) => Promise<void>): Promise<void> {
      if (writing || edge === 'direct' || !canHandoff()) throw new Error('private-first-handoff-not-owned');
      writing = true;
      edge = 'full'; // Suppress any late light callback after full has started.
      if (!claim) {
        if (!await begin({ value })) throw new Error('private-first-handoff-not-owned');
        // After the atomic write, PreparedChatTransport still has to check whether
        // network handoff is allowed. Don't discard a committed original on cancel.
      } else {
        if (!await stillOwns(claim) || !canHandoff()) throw new Error('private-first-handoff-not-owned');
        // Transport-only receipt binding is applied after the shared claim.
        if (value && typeof value === 'object' && 'body' in value && typeof value.body === 'string') {
          const envelope = JSON.parse(value.body);
          value.body = JSON.stringify({ ...envelope, payload: decoratePayload(envelope.payload) });
        }
        await afterClaim(value);
      }
    },
  };
}
