// Entrance side of the held-message contract. The exit stays decided only by
// roleCompactRecoveryAction/parseRoleCompactDeferred; nothing exit-related is
// stored here, roleHoldEntry derives it. This table declares, for every reason
// a role-context hold can carry, which irreversible risk it guards, how it heals
// without the user or another held task, and how long it may hold.
// frontend/tests/holdEntranceRegistry1111.test.ts scans the sources: a reason
// missing here, a stale entry, or a new non-literal construction fails the suite.
// `enforced: false` marks a foreground hold whose self-heal/deadline the code
// does not guarantee yet; that list is pinned by the same test.
// 1112 I3: the deadline is enforced for every held private message (server
// heldDeadline1112.ts turns it into an explicit terminal at roleHoldDeadlineMs).
// `enforced: true` additionally needs the declared self-heal to exist in code.
import { parseRoleCompactDeferred, roleCompactRecoveryAction } from './roleCompactDeferred.mjs';

export const ROLE_HOLD_CLASSES = Object.freeze({
  C1: { label: 'concurrency', risk: 'native-fork', selfHeal: 'owner-finishes', maxHoldMs: 60_000, backgroundMayCause: true },
  C2: { label: 'persistence-race', risk: 'stale-overwrite', selfHeal: 'reread', maxHoldMs: 5_000, backgroundMayCause: true },
  C3: { label: 'identity-authority', risk: 'stale-authority', selfHeal: 'authority-resync', maxHoldMs: 30_000, backgroundMayCause: false },
  C4: { label: 'physical-evidence', risk: 'native-fork', selfHeal: 'zero-model-settle', maxHoldMs: 10_000, backgroundMayCause: true },
  C5: { label: 'paid-maintenance', risk: 'repeat-paid-maintenance', selfHeal: 'maintenance-retry-or-send', maxHoldMs: 180_000, backgroundMayCause: true, decisionPending: 'I8' },
  C6: { label: 'dispatch-uncertain', risk: 'duplicate-dispatch', selfHeal: 'user-decision', maxHoldMs: 0, backgroundMayCause: false },
  C7: { label: 'caller-or-permit', risk: 'none', selfHeal: 'reread', maxHoldMs: 15_000, backgroundMayCause: false },
  C8: { label: 'preparation', risk: 'missing-mandatory-input', selfHeal: 'reprepare', maxHoldMs: 30_000, backgroundMayCause: true },
  C9: { label: 'not-foreground', risk: 'none', selfHeal: 'terminal', maxHoldMs: 0, backgroundMayCause: false },
});
export const ROLE_HOLD_RISKS = Object.freeze(['native-fork', 'stale-overwrite', 'stale-authority', 'wrong-window',
  'missing-mandatory-input', 'repeat-paid-maintenance', 'duplicate-dispatch', 'reversible', 'none']);
export const ROLE_HOLD_SELF_HEALS = Object.freeze(['owner-finishes', 'reread', 'zero-model-settle', 'conservative-estimate',
  'authority-resync', 'reprepare', 'maintenance-retry-or-send', 'user-decision', 'terminal']);
export const ROLE_HOLD_MAX_FOREGROUND_MS = 180_000;
// Conditions every self-heal above silently depends on; each has a read-only audit that goes red when it fails.
export const ROLE_HOLD_PREREQUISITES = Object.freeze([Object.freeze({
  id: 'guarded-resume', invariant: 'I2', selfHeals: Object.freeze(['zero-model-settle']),
  requires: 'the claude binary the bridge spawns prints a version guardedClaudeResumeSupported() accepts',
  audit: 'scripts/held-message-audit.mjs bridgeResumeRed',
})]);

const table = {};
function define(cls, reasons, patch = {}) {
  for (const reason of reasons) {
    if (Object.hasOwn(table, reason)) throw Error(`role hold registered twice: ${reason}`);
    const { label: _label, ...defaults } = ROLE_HOLD_CLASSES[cls];
    const foreground = cls !== 'C9';
    table[reason] = Object.freeze({ reason, class: cls, ...defaults, foreground,
      ...(foreground ? { enforced: false } : {}), ...patch });
  }
}
const sizeOnly = { risk: 'reversible', selfHeal: 'conservative-estimate', maxHoldMs: 0 };
const window = { risk: 'wrong-window' };
const terminal = { selfHeal: 'terminal', maxHoldMs: 0, enforced: true };

// 1112: enforced = deadline (all held private messages) + a self-heal that exists in code:
// C1 wait-owner readiness exit; C2 the I6 single re-read (claudeRoleContextRuntime withOriginal);
// pbi the I2 zero-model settle in hydrate for a failed dispatch and the 1112 B1 conservative settle for a completed
// reply without usage (closedNativeSettle.mjs, U1 cells of deliveryProofMatrix1106); C6 the immediate terminal card
// (user-decision, maxHoldMs 0).
define('C1', ['root-context-busy', 'runway-deferred'], { enforced: true });
define('C1', ['business-credit-deferred', 'native-guarded-view-pending'], { enforced: true });

define('C2', ['authority-reader-not-synchronous', 'clock-unconfirmed', 'completed-handoff-primary-changed',
  'context-state-changed', 'context-state-not-saved', 'continuity-native-input-link-changed',
  'control-preflight-not-synchronous', 'credit-return-not-saved', 'credit-return-state-changed',
  'delivery-proof-admission-changed', 'delivery-proof-mutation-unconfirmed', 'delivery-proof-preparer-not-synchronous',
  'delivery-proof-preparer-unconfirmed', 'delivery-proof-primary-changed', 'dispatch-rollback-not-saved',
  'dispatch-start-readback-unconfirmed', 'dispatch-state-not-saved', 'failed-dispatch-readback-unconfirmed',
  'failed-dispatch-rollback-unconfirmed', 'failed-native-resume-closure-changed', 'failed-native-resume-dispatch-changed',
  'failed-native-resume-readback-unconfirmed', 'maintenance-primary-unconfirmed', 'maintenance-save-unconfirmed',
  'maintenance-source-changed', 'manual-snapshot-unconfirmed', 'model-evidence-owner-unconfirmed',
  'native-preflight-not-synchronous', 'ordinary-dispatch-state-unconfirmed', 'original-recovery-dispatch-changed',
  'original-recovery-save-unconfirmed', 'original-recovery-state-changed', 'original-window-changed',
  'post-compact-parent-changed', 'post-compact-parent-readback-unconfirmed', 'post-compact-parent-rollback-unconfirmed',
  'snapshot-writer-not-synchronous', 'delivery-proof-owner-changed', 'automatic-boundary-readback-unconfirmed',
  'automatic-boundary-rollback-unconfirmed', 'automatic-boundary-source-changed', 'full-snapshot-other-provider-changed',
  'full-snapshot-owner-changed', 'full-snapshot-readback-unconfirmed'], { enforced: true });

define('C3', ['authority-changed-after-reservation', 'authority-changed-before-dispatch', 'authority-changed-before-transport',
  'compact-active-authority-conflict', 'compact-authority-incomplete', 'compact-authority-unconfirmed',
  'compact-context-authority-changed', 'compact-foreground-authority-changed', 'compact-original-authority-unavailable',
  'compact-policy-authority-changed', 'compact-profile-changed', 'compact-profile-unavailable',
  'compact-saved-authority-unconfirmed', 'original-recovery-authority-changed', 'original-recovery-authority-unavailable',
  'original-recovery-request-prefix-changed']);
define('C3', ['caller-role-identity-unconfirmed', 'original-recovery-window-change-denied', 'original-recovery-window-unavailable',
  'original-window-retired', 'original-window-unavailable', 'role-authority-not-unique'], window);

define('C4', ['compact-boundary-unconfirmed', 'context-generation-conflict', 'context-generation-unconfirmed',
  'failed-native-resume-point-changed', 'native-context-unconfirmed', 'original-recovery-native-unconfirmed',
  'physical-context-unconfirmed', 'physical-dispatch-unconfirmed', 'unknown-fork-fence-ledger-full']);
define('C4', ['physical-burden-incomplete'], { enforced: true });
define('C4', ['no-new-physical-growth', 'physical-burden-unconfirmed', 'post-compact-headroom-not-confirmed',
  'post-compact-burden-unconfirmed'], sizeOnly);

define('C5', ['compact-not-confirmed', 'completed-handoff-authority-changed', 'maintenance-model-or-system-unconfirmed',
  'model-transition-authority-changed', 'model-transition-evidence-owner-changed', 'model-transition-handoff-unconfirmed',
  'model-transition-native-changed', 'model-transition-primary-changed', 'model-transition-save-unconfirmed',
  'model-transition-source-unconfirmed', 'model-transition-stage-unconfirmed', 'native-compact-boundary-unconfirmed',
  'new-growth-cycle-unconfirmed', 'saved-threshold-requires-maintenance', 'selected-parent-dispatch-unconfirmed',
  'selected-parent-handoff-unconfirmed', 'selected-parent-maintenance-audit-only', 'selected-parent-maintenance-changed',
  'selected-parent-maintenance-readback-unconfirmed', 'selected-parent-maintenance-reservation-changed',
  'selected-parent-maintenance-source-changed', 'selected-parent-maintenance-stage-unconfirmed',
  'selected-parent-maintenance-unconfirmed', 'paid-compact-opportunity-consumed']);

define('C6', ['closed-native-task-already-dispatched', 'completed-fork-task-already-dispatched',
  'failed-native-task-already-dispatched', 'fork-parent-native-changed', 'fork-parent-state-unconfirmed',
  'fork-receipt-persistence-unconfirmed', 'original-recovery-task-already-dispatched', 'physical-receipt-already-settled',
  'physical-receipt-owner-changed', 'physical-receipt-persistence-unconfirmed', 'physical-usage-unconfirmed'], { enforced: true });

define('C7', ['caller-cancelled', 'pending-task-no-longer-active'], terminal);
define('C7', ['automatic-original-recovery-not-ready', 'original-recovery-already-authorized', 'original-recovery-ledger-full',
  'original-recovery-request-unconfirmed', 'original-recovery-state-unconfirmed', 'original-recovery-ticket-unconfirmed']);

define('C8', ['background-continuity-preparation-failed', 'compact-continuity-proof-unconfirmed', 'preparation-zero-dispatch',
  'root-rotation-transfer-changed', 'root-rotation-transfer-unconfirmed', 'unplanned-continuity-maintenance-held',
  'unplanned-continuity-source-unconfirmed', 'unplanned-continuity-zero-stage-unconfirmed', 'continuity-source-hold']);

define('C9', ['authority-changed-before-maintenance', 'compact-disabled', 'completed-handoff-source-unconfirmed',
  'completed-native-already-settled', 'completed-native-delivery-unconfirmed', 'completed-native-generation-overflow',
  'completed-native-owner-unconfirmed', 'completed-native-proof-unconfirmed', 'completed-native-readback-unconfirmed',
  'completed-native-request-unconfirmed', 'completed-native-rollback-unconfirmed', 'completed-native-source-changed',
  'completed-native-usage-unconfirmed', 'interrupted-compact-source-unconfirmed', 'manual-attempt-owner-changed',
  'manual-fresh-cycle-unconfirmed', 'manual-primary-changed', 'manual-source-version-changed',
  'native-boundary-changed-before-maintenance', 'original-window-awaiting-recovery', 'pending-business-context-held',
  'recovery-receipt-unconfirmed', 'reported-handoff-source-unconfirmed']);

// server/src RoamPreparedHold: pauses only a roam/day-plan/auto-wake job (the test pins
// its importers), never a private message; the job re-runs on its own schedule.
define('C9', ['roam-source-unconfirmed', 'roam-source-not-saved', 'roam-cancellation-not-saved',
  'dayplan-original-unreadable', 'dayplan-state-not-saved'], { risk: 'stale-overwrite', selfHeal: 'reread' });
define('C9', ['roam-owner-identity-changed', 'roam-owner-identity-unconfirmed', 'roam-cycle-identity-unconfirmed',
  'roam-prepared-identity-unconfirmed', 'roam-source-identity-changed', 'roam-source-state-changed',
  'roam-original-identity-changed'], { risk: 'stale-authority', selfHeal: 'authority-resync' });
define('C9', ['roam-original-attempt-already-recorded', 'roam-original-attempt-unconfirmed', 'roam-prepared-proof-unconfirmed',
  'roam-original-resume-unconfirmed'], { risk: 'duplicate-dispatch' });
define('C9', ['roam-root-request-pending', 'roam-original-context-waiting', 'roam-original-reserve-waiting'],
  { risk: 'native-fork', selfHeal: 'owner-finishes' });

export const ROLE_HOLD_REGISTRY = Object.freeze(table);

export function roleHoldEntry(reason) {
  if (typeof reason !== 'string' || !Object.hasOwn(ROLE_HOLD_REGISTRY, reason)) return null;
  const exitReason = parseRoleCompactDeferred(`PGY_ROLE_COMPACT_DEFERRED:${reason}`, 'claude')?.reason ?? reason;
  return { ...ROLE_HOLD_REGISTRY[reason], exitReason, zeroDispatchExit: roleCompactRecoveryAction(exitReason, false) };
}

export const ROLE_HOLD_TERMINAL_PREFIX = 'PGY_HOLD_DEADLINE_EXPIRED:';
/** The reason as the root produced it (before the exit renames it), read from the held error text. */
export function roleHoldEntranceReason(message) {
  return parseRoleCompactDeferred(message, 'claude') ? message.slice(message.indexOf(':') + 1) : '';
}
/** How long a held private message may stay held. Possibly dispatched (and C6) ends at once: the user decides on
 * a terminal card, nothing waits. Unregistered or background-only reasons get the 3-minute foreground cap. */
export function roleHoldDeadlineMs(message, ordinaryDispatchStarted) {
  if (ordinaryDispatchStarted !== false) return 0;
  const entry = roleHoldEntry(roleHoldEntranceReason(message));
  if (!entry || !entry.foreground) return ROLE_HOLD_MAX_FOREGROUND_MS;
  return Math.min(entry.maxHoldMs, ROLE_HOLD_MAX_FOREGROUND_MS);
}
/** A C6 reason means an earlier dispatch already happened even under the zero-dispatch prefix. */
export function roleHoldPossiblyDispatched(message, ordinaryDispatchStarted) {
  return ordinaryDispatchStarted !== false || roleHoldEntry(roleHoldEntranceReason(message))?.class === 'C6';
}

// 1112 B2 (user-approved 2026-11-12 17:58 UTC): a positive zero-dispatch message whose hold expired is sent once
// by itself when its original window is really ready within this window; after it, only the user re-sends.
export const ROLE_HOLD_AUTO_RESEND_WINDOW_MS = 30 * 60_000;
/** May this expiry (ledger holdExpired) still be sent automatically? Never C6, never after 知道了/开新窗口 or a claim. */
export function roleHoldAutoResendOpen(expired, now) {
  return !!expired && expired.version === 1 && expired.ordinaryDispatchStarted === false
    && Number.isSafeInteger(expired.expiredAt) && Number.isSafeInteger(now)
    && now >= expired.expiredAt && now < expired.expiredAt + ROLE_HOLD_AUTO_RESEND_WINDOW_MS
    && !expired.dismissedAt && !expired.autoResendClaimedAt
    && roleHoldEntry(expired.entranceReason)?.class !== 'C6' && roleHoldEntry(expired.reason)?.class !== 'C6'
    && roleCompactRecoveryAction(expired.reason, false, true) !== 'inspect-original';
}
