export type OfficialWaitChannel = 'claude' | 'gpt';
export interface OfficialWaitPlan { channel: OfficialWaitChannel; queueMs: number; runMs: number; runs: number; maintenanceMs: number; directMs: number; backoffMs: number }
export const OFFICIAL_WAIT_VERSION: number;
export const OFFICIAL_WAIT_HEADER: string;
export const OFFICIAL_WAIT_RESPONSE_HEADER: string;
export const OFFICIAL_WAIT_GRACE_MS: number;
export const OFFICIAL_WAIT_SETUP_MS: number;
export function officialWaitChannel(baseUrl: string, model: string): OfficialWaitChannel | null;
export function validWaitNonce(value: unknown): boolean;
export function officialWaitPlan(input: { channel: OfficialWaitChannel; background?: boolean; vision?: boolean; singleRound?: boolean; heartbeat?: boolean; allowDirect?: boolean; protectedWindow?: boolean; claudeRunMs?: number; claudeTextMs?: number; codexRunMs?: number; maintenanceMs?: number; requiredCompact?: boolean }): OfficialWaitPlan | null;
export function officialWaitBudget(plan: unknown): number | null;
export function officialWaitFrame(plan: OfficialWaitPlan, nonce: string, phase: string, sequence: number, elapsedMs: number): unknown;
export function acceptOfficialWaitFrame(json: unknown, options: { channel: OfficialWaitChannel | null; nonce: string; accepted?: boolean }): number | null;
