export type CheckpointReplayDecision = 'new' | 'repeat' | 'untracked' | 'overflow';

// Only receipt identities are held: no messages, credentials, settings or window authorization.
// A full live ledger fails closed; it never evicts an active receipt and then replays its effects.
const MAX_ACTIVE_REQUESTS = 256;
const MAX_PERMITS_PER_REQUEST = 16;

export function createRotationCheckpointReplayGuard() {
  const rows = new Map<string, { requestId: string; permits: Set<string> }>();
  return {
    claim(key: string, requestId: string, permit: string, activeRequests: ReadonlyMap<string, string>, channel: string): CheckpointReplayDecision {
      for (const [scope, row] of rows) {
        if (activeRequests.get(scope) !== row.requestId) rows.delete(scope);
      }
      if (!key || !requestId || activeRequests.get(key) !== requestId || (channel !== 'claude' && channel !== 'gpt')
        || !/^[0-9a-f-]{36}$/i.test(permit)) return 'untracked';
      const receipt = `${channel}:${permit}`;
      let row = rows.get(key);
      if (row?.permits.has(receipt)) return 'repeat';
      if (row && row.permits.size >= MAX_PERMITS_PER_REQUEST) return 'overflow';
      if (!row) {
        if (rows.size >= MAX_ACTIVE_REQUESTS) return 'overflow';
        row = { requestId, permits: new Set() };
        rows.set(key, row);
      }
      row.permits.add(receipt);
      return 'new';
    },
  };
}
