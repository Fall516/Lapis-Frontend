export type RoleHoldClass = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9';
export type RoleHoldRisk = 'native-fork' | 'stale-overwrite' | 'stale-authority' | 'wrong-window' | 'missing-mandatory-input'
  | 'repeat-paid-maintenance' | 'duplicate-dispatch' | 'reversible' | 'none';
export type RoleHoldSelfHeal = 'owner-finishes' | 'reread' | 'zero-model-settle' | 'conservative-estimate' | 'authority-resync'
  | 'reprepare' | 'maintenance-retry-or-send' | 'user-decision' | 'terminal';
export interface RoleHoldRegistryEntry {
  reason: string;
  class: RoleHoldClass;
  risk: RoleHoldRisk;
  selfHeal: RoleHoldSelfHeal;
  maxHoldMs: number;
  backgroundMayCause: boolean;
  foreground: boolean;
  enforced?: boolean;
  decisionPending?: 'I8';
}
export interface RoleHoldEntry extends RoleHoldRegistryEntry {
  exitReason: string;
  zeroDispatchExit: 'inspect-original' | 'confirm-original' | 'confirm-maintenance' | 'wait-owner';
}
export const ROLE_HOLD_CLASSES: Readonly<Record<RoleHoldClass, Omit<RoleHoldRegistryEntry, 'reason' | 'class' | 'foreground' | 'enforced'> & { label: string }>>;
export const ROLE_HOLD_RISKS: readonly RoleHoldRisk[];
export const ROLE_HOLD_SELF_HEALS: readonly RoleHoldSelfHeal[];
export const ROLE_HOLD_MAX_FOREGROUND_MS: number;
export const ROLE_HOLD_PREREQUISITES: readonly Readonly<{ id: string; invariant: string; selfHeals: readonly RoleHoldSelfHeal[];
  requires: string; audit: string }>[];
export const ROLE_HOLD_REGISTRY: Readonly<Record<string, Readonly<RoleHoldRegistryEntry>>>;
export function roleHoldEntry(reason: unknown): RoleHoldEntry | null;
export const ROLE_HOLD_TERMINAL_PREFIX: 'PGY_HOLD_DEADLINE_EXPIRED:';
export function roleHoldEntranceReason(message: unknown): string;
export function roleHoldDeadlineMs(message: unknown, ordinaryDispatchStarted: unknown): number;
export function roleHoldPossiblyDispatched(message: unknown, ordinaryDispatchStarted: unknown): boolean;
export const ROLE_HOLD_AUTO_RESEND_WINDOW_MS: number;
export function roleHoldAutoResendOpen(expired: unknown, now: number): boolean;
