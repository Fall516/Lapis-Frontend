import { isOriginalContextReadyReason } from '../../shared/roleCompactDeferred.mjs';

export function matchesAutomaticOriginalReadiness(row: any, proof: any,
  expected: { requestId: string; aiId: string; conversationKey: string }): boolean {
  return !!row && row.id === expected.requestId && row.aiId === expected.aiId
    && row.conversationKey === expected.conversationKey && row.state === 'deferred'
    && row.compactDeferred?.ordinaryDispatchStarted === false
    && Number.isSafeInteger(row.attempts) && row.attempts >= 1
    && !!proof && proof.requestId === row.id && proof.aiId === row.aiId
    && proof.conversationKey === row.conversationKey && proof.attempt === row.attempts
    && typeof proof.sessionId === 'string' && !!proof.sessionId.trim() && proof.sessionId.length <= 256
    && isOriginalContextReadyReason(proof.reason);
}
