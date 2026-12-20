export interface RoleCompactDeferredEvidence {
  version: 1;
  reason: string;
  ordinaryDispatchStarted: boolean;
  maintenanceCharge: 'possible';
  wake: 'root-state-change';
}
export function parseRoleCompactDeferred(message: unknown, channel: unknown): RoleCompactDeferredEvidence | null;
export function roleCompactRecoveryAction(reason: unknown, ordinaryDispatchStarted?: boolean, automatic?: boolean): 'inspect-original' | 'confirm-original' | 'confirm-maintenance' | 'wait-owner';
export function isOriginalContextReadyReason(reason: unknown): boolean;
