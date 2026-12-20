const terminalStates = new Set(['completed', 'cancelled', 'failed', 'interrupted']);
const dispositions = new Set(['terminal-delete', 'retain-paused', 'insufficient-inspect']);
const nonemptyString = value => typeof value === 'string' && value.length > 0;
const completeIdentity = value => value && nonemptyString(value.requestId) && nonemptyString(value.aiId)
  && nonemptyString(value.conversationKey) && (value.roomId === null || nonemptyString(value.roomId))
  && Number.isSafeInteger(value.attempt) && value.attempt >= 1;
const identityMatches = (actual, expected) => actual?.requestId === expected.requestId
  && actual.aiId === expected.aiId && actual.conversationKey === expected.conversationKey
  && actual.roomId === (expected.roomId ?? null) && actual.attempt === expected.attempt;

/** Custody only. null means positively foreign, never incomplete evidence or permission to dispatch. */
export function classifyPreparedCustody(evidence, expected) {
  if (!expected || !completeIdentity({ ...expected, roomId: expected.roomId ?? null })) return 'insufficient-inspect';
  if (evidence?.clientRequestId !== expected.requestId) return nonemptyString(evidence?.clientRequestId) ? null : 'insufficient-inspect';
  const attempt = evidence.attemptNo === undefined ? 1 : evidence.attemptNo;
  if (!Number.isSafeInteger(attempt) || attempt < 1) return 'insufficient-inspect';
  if (attempt !== expected.attempt) return null;
  const proof = evidence.preparedCustody;
  // Only a genuinely unprojected legacy completion has the old finality rule.
  // An explicit uncertain/malformed projection must never be hidden by its state.
  if (proof === undefined) return evidence.requestState === 'completed' || evidence.requestState === 'cancelled'
    ? 'terminal-delete' : 'insufficient-inspect';
  if (!proof || typeof proof !== 'object' || proof.version !== 1 || !dispositions.has(proof.disposition)) return 'insufficient-inspect';
  if (!completeIdentity(proof)) return 'insufficient-inspect';
  if (!identityMatches(proof, expected)) return null;
  // State is not owner identity. A partial/inconsistent same-owner receipt
  // must preserve custody through later ordinary completion acknowledgements.
  if (!nonemptyString(proof.state) || proof.state !== evidence.requestState) return 'insufficient-inspect';
  if (proof.disposition === 'terminal-delete' && !terminalStates.has(proof.state)) return 'insufficient-inspect';
  return proof.disposition;
}
