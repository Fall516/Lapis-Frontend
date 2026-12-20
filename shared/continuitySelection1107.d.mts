export type ContinuityRef = { kind: 'diary' | 'memory'; id: string };
export type ContinuitySource = 'standing' | 'user' | 'role' | 'algorithm';
export type ContinuitySourceBudget = { minTokens: number; targetTokens: number | null; maxTokens: number | null };
export type StandingContinuityNote = { id: string; roleId: string; revision: number; sha256: string; date: string; text: string };
export type ContinuityOrder = 'combined' | 'fixed' | 'blend' | 'timeline' | 'recent' | 'importance';
export interface ContinuityPolicy {
  version: 1 | 2 | 3; enabled: boolean; targetTokens: number; diaryCount: number | null; memoryCount: number | null;
  includeRoleChoices: boolean; pinned: ContinuityRef[]; fixedDates: string[];
  /** Extra diary recommendations only; includes today in Asia/Shanghai.
   * Absent/null is unlimited, zero disables extra diaries. */
  recentDiaryDays?: number | null;
  /** blend: entries at CONTINUITY_BLEND_IMPORTANCE or above first, each group in timeline order.
   * combined (v3): the user's picks, then important entries, then timeline.
   * fixed (v3): the user's picks in the order they were picked, then the role's, then recommendations. */
  order: ContinuityOrder;
  sourceBudgets?: Record<ContinuitySource, ContinuitySourceBudget>;
  /** v3: a stateless API route carries only when true (standing note + user picks). */
  apiEnabled?: boolean;
  /** v3: API bag limit; the effective limit is min(targetTokens, apiMaxTokens). */
  apiMaxTokens?: number;
}
export interface ContinuityRow extends ContinuityRef {
  roleId: string; authorId: string; date: string; title: string; text: string; importance: number;
  sourceRef?: string; sourceCalibration?: number; openLoop?: boolean; isPrivate?: boolean; temporalLabel?: string;
}
export type ContinuityEntryRef = ContinuityRef | { kind: 'standing-note'; id: string };
export interface ContinuityNotice {
  code: 'pinned-unavailable' | 'fixed-date-unavailable' | 'role-choice-unavailable' | 'fixed-over-budget';
  source: ContinuitySource; ref?: ContinuityEntryRef; date?: string; tokens?: number;
  reason?: 'source-entry-over-budget' | 'whole-entry-over-budget';
}
export interface ContinuityPlan {
  status: 'ready' | 'disabled' | 'conflict'; targetTokens: number; baseTokens: number;
  materialTokens: number; totalTokens: number; accounting: 'local-estimate'; material: string;
  selected: Array<{ ref: ContinuityEntryRef; date: string; title: string; sources: ContinuitySource[]; tokens: number }>;
  omitted: Array<{ ref: ContinuityEntryRef; reason: string; source?: ContinuitySource }>;
  conflicts: Array<{ code: string; ref?: ContinuityRef; date?: string; source?: ContinuitySource; requiredTokens?: number; overByTokens?: number }>;
  requiredTokens?: number;
  sourceUsage?: Record<ContinuitySource, number>;
  goalShortfalls?: Array<{ source: ContinuitySource; requestedTokens: number; selectedTokens: number }>;
  diaryDateRange?: { from: string; through: string; days: number; calendar: 'Asia/Shanghai' };
  /** v3: the bag itself (default rendering), compared with bagLimitTokens. */
  bagTokens?: number;
  bagLimitTokens?: number;
  /** v3: fixed entries that were unavailable or skipped whole this time. */
  notices?: ContinuityNotice[];
}
export const CONTINUITY_POLICY_VERSION: 3;
export const CONTINUITY_DEFAULT_TARGET_TOKENS: 55000;
export const CONTINUITY_BLEND_IMPORTANCE: 8;
export const CONTINUITY_API_DEFAULT_MAX_TOKENS: 15000;
export const CONTINUITY_ORDERS: readonly ContinuityOrder[];
export const CONTINUITY_MAINTENANCE_KINDS: readonly ['manual-compact', 'auto-compact', 'manual-window', 'auto-window'];
export type ContinuityPolicyInput = Omit<Partial<ContinuityPolicy>, 'sourceBudgets'> & {
  sourceBudgets?: Partial<Record<ContinuitySource, Partial<ContinuitySourceBudget>>>;
};
export function normalizeContinuityPolicy(value?: ContinuityPolicyInput): ContinuityPolicy;
export function continuityPolicyAsV3(policy: ContinuityPolicy): ContinuityPolicy;
export function editContinuityPolicy(current: ContinuityPolicy, part: Partial<ContinuityPolicy>): ContinuityPolicy;
export function continuityPolicyCarries(policy: ContinuityPolicy, provider: string | null | undefined): boolean;
export function estimateContinuityTokens(text: string): number;
export function renderContinuityEntry(entry: ContinuityRow | (StandingContinuityNote & { kind: 'standing-note' })): string;
export function renderContinuityMaterial(entries: Array<ContinuityRow | (StandingContinuityNote & { kind: 'standing-note' })>): string;
export function planContinuitySelection(input: {
  roleId: string; policy?: ContinuityPolicyInput; rows: ContinuityRow[];
  roleSelected?: ContinuityRef[]; baseText?: string; query?: string; now?: number; standingNote?: StandingContinuityNote;
  measure?: (text: string) => number;
  /** v3: the stateless API route (standing note + user picks only). */
  route?: 'api';
  /** Pure trusted final composition; originals may already be present in baseText. */
  renderMaterial?: (entries: Array<ContinuityRow | (StandingContinuityNote & { kind: 'standing-note' })>) => string;
  /** Measures the actual complete caller input, including serialization envelopes. */
  measureTotal?: (renderedMaterial: string) => number;
}): ContinuityPlan;
