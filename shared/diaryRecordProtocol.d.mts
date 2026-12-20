export const DIARY_RECORD_PROTOCOL_INSTRUCTION: string;
export interface StructuredDiaryRecord {
  start: number; end: number; raw: string; state: 'valid' | 'invalid';
  entry: { date: string; importance: number; importance_source: 'role'; title: string; content: string; is_locked: boolean } | null;
}
export function parseDiaryRecordProtocols(outsideArtifactsText: unknown): StructuredDiaryRecord[];
export function stripDiaryRecordProtocols(text: unknown): string;
