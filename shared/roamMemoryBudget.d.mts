import type { MemoryTemporalRecord } from './memoryTime.mjs';
export const ROAM_MEMORY_TIME_LEGEND: string;
export interface BudgetRoamMemoryRecord extends MemoryTemporalRecord {
  content?: unknown; category?: unknown; kind?: unknown; importance?: unknown;
}
export interface BudgetRoamMemoryCandidate { content: string; line: string; pending?: boolean }
export function resolveRoamMemoryChars(...values: unknown[]): number;
export function packWholeMemoryText(lines: string[], maxChars: number, frame?: { prefix?: string; suffix?: string; separator?: string }): string;
export function compactRoamMemoryTime(row?: MemoryTemporalRecord | null): string;
export function toBudgetRoamMemoryCandidate(row?: BudgetRoamMemoryRecord): BudgetRoamMemoryCandidate;
export function packRoamMemoryBudget(core: BudgetRoamMemoryCandidate[], recent: BudgetRoamMemoryCandidate[], maxChars?: number, pendingPool?: BudgetRoamMemoryCandidate[]): string;
export interface RoamMemoryBudgetReport {
  text: string; maxChars: number; appliedChars: number; sourceCount: number; selectedCount: number;
  reason: 'disabled' | 'empty' | 'budget' | 'complete';
  entrySpans: Array<{ start: number; chars: number }>;
}
export function packRoamMemoryBudgetReport(core: BudgetRoamMemoryCandidate[], recent: BudgetRoamMemoryCandidate[], maxChars?: number, pendingPool?: BudgetRoamMemoryCandidate[]): RoamMemoryBudgetReport;
