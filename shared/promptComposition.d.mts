export type CompositionCategory = 'memory' | 'worldbook' | 'persona' | 'continuity' | 'sticker' | 'smartHome' | 'skill' | 'role' | 'rules' | 'state' | 'activity' | 'link' | 'other' | 'separators';
export type CompositionItem = { id: string; source: string; category: CompositionCategory; chars: number };
export type CompositionSection = { complete: boolean; totalChars: number; chars: Partial<Record<CompositionCategory, number>>; items: CompositionItem[] };
export type PromptComposition = { v: 1; unit: 'utf16'; stage: 'assembled'; rawUserChars?: number; dynamic?: CompositionSection; system?: CompositionSection };
export const COMPOSITION_CATEGORIES: readonly CompositionCategory[];
export function compositionSection(items: CompositionItem[], totalChars: number): CompositionSection;
export function normalizePromptComposition(value: unknown): PromptComposition | undefined;
export function extendCompositionSection(section: CompositionSection | undefined, totalChars: number, category?: CompositionCategory, itemId?: string): CompositionSection | undefined;
