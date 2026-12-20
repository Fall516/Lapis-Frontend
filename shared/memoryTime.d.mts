export interface MemoryTemporalRecord {
  source_id?: unknown;
  source_ref?: unknown;
  legacy_id?: unknown;
  derived_kind?: unknown;
  created_at?: unknown;
  event_at?: unknown;
  occurred_at?: unknown;
}

export function stableAbsoluteTime(value: unknown): string;
export function formatSourceMessageTime(value: unknown, actorRole?: string): string;
export function memoryTemporalLabel(row?: MemoryTemporalRecord | null): string;
