// Every reason produced behind these prefixes must be registered in
// roleHoldRegistry.mjs (entrance risk, self-heal, deadline); the exit stays here.
const prefixes = ['PGY_ROLE_COMPACT_DEFERRED:', 'PGY_ROLE_CONTEXT_DISPATCH_UNCERTAIN:'];
export function roleCompactRecoveryAction(reason, ordinaryDispatchStarted, automatic = false) {
  if (ordinaryDispatchStarted !== false) return 'inspect-original';
  if (['physical-burden-incomplete', 'post-compact-burden-unconfirmed', 'delivery-proof-owner-changed'].includes(reason)) return 'confirm-original';
  if (reason === 'paid-compact-opportunity-consumed') return 'confirm-maintenance';
  if (['root-context-busy', 'runway-deferred', 'business-credit-deferred'].includes(reason)) return 'wait-owner';
  if (automatic && reason === 'saved-threshold-requires-maintenance') return 'wait-owner';
  // A positive zero-dispatch receipt always has a normal-readiness route,
  // including reasons added in the future. This grants no manual exception:
  // the original root must independently allow the exact retained request.
  return 'wait-owner';
}
// These are explicit ordinary-transport permissions from the current root,
// never a hold, compact request, missing window or a guessed unknown result.
export function isOriginalContextReadyReason(reason) {
  return ['verified-original-resume-point', 'below-user-threshold', 'confirmed-compact-business-credit', 'user-compact-disabled'].includes(reason);
}
export function parseRoleCompactDeferred(message, channel) {
  if (channel !== 'claude' || typeof message !== 'string') return null;
  const prefix = prefixes.find(value => message.startsWith(value));
  if (!prefix) return null;
  const reason = message.slice(prefix.length);
  if (!/^[a-z][a-z0-9-]{0,79}$/.test(reason)) return null;
  // These are failures to confirm the original native boundary transaction,
  // before ordinary dispatch. Use the existing incomplete-context recovery
  // category so a later exact readiness proof can resume the retained message.
  // The ledger still keeps the original error text. Uncertain dispatch never
  // gets this category and must not turn into an automatic paid retry.
  // 1111 I6: write races (automatic-boundary-*, full-snapshot-*) keep their own reason and its
  // automatic readiness exit; the root re-reads once before it ever holds for them.
  const recoverableBoundary = prefix === prefixes[0] && [
    'continuity-source-hold',
  ].includes(reason);
  return { version: 1, reason: recoverableBoundary ? 'physical-burden-incomplete' : reason, ordinaryDispatchStarted: prefix === prefixes[1],
    maintenanceCharge: 'possible', wake: 'root-state-change' };
}
