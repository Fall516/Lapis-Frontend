export const AMBIENT_MEMORY_START: string;
export const AMBIENT_MEMORY_END: string;
export function frameAmbientMemory(text: string): string;
export function ambientMemorySpan(prompt: string, rawUserChars: number): { start: number; chars: number } | null;
