export const DIARY_METADATA_INSTRUCTION: string;
export const DIARY_CONTINUITY_METADATA_INSTRUCTION: string;
export function validDiaryCalendarDate(value: unknown): boolean;
export function readDiaryMetadata(raw: unknown, options?: { legacy1105?: boolean }): { text: string; importance: number | null; date: string | null; state: 'legacy' | 'invalid' | 'rated'; continuityKeep?: boolean };
export function readDiaryDocument(raw: unknown, options?: { legacy1105?: boolean }): ReturnType<typeof readDiaryMetadata> & { titleLine: string; body: string };
export function diaryImportance(row: unknown): { value: number; source: 'role' | 'user' | 'default'; explicit: boolean };
