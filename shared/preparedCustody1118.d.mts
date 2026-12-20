export type PreparedCustodyDisposition = 'terminal-delete' | 'retain-paused' | 'insufficient-inspect';
export type PreparedCustodyIdentity = { requestId: string; aiId: string; roomId?: string | null;
  conversationKey: string; attempt: number };
export type PreparedCustodyReceipt = PreparedCustodyIdentity & { version: 1; roomId: string | null;
  state: string; disposition: PreparedCustodyDisposition };
export type PreparedCustodyEvidence = { clientRequestId: string; requestState?: unknown;
  attemptNo?: unknown; preparedCustody?: unknown };
export function classifyPreparedCustody(evidence: PreparedCustodyEvidence, expected: PreparedCustodyIdentity): PreparedCustodyDisposition | null;
