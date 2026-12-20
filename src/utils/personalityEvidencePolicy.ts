/**
 * 人格证据进入动态上下文时的硬边界。
 * 这些常量保护的是“软资料、非扮演命令”和token预算，不定义TA应该是什么性格。
 */
export const PERSONALITY_EVIDENCE_MAX_ITEMS = 2;
export const PERSONALITY_EVIDENCE_MAX_CHARS = 560;
// 极简只给轻量的一半；其它模式仍用上面两个上限。
export const PERSONALITY_EVIDENCE_MINIMAL_MAX_ITEMS = 1;
export const PERSONALITY_EVIDENCE_MINIMAL_MAX_CHARS = 280;

export function personalityEvidenceBudget(quotaMode?: string): { maxItems: number; maxChars: number } {
  return quotaMode === 'minimal'
    ? { maxItems: PERSONALITY_EVIDENCE_MINIMAL_MAX_ITEMS, maxChars: PERSONALITY_EVIDENCE_MINIMAL_MAX_CHARS }
    : { maxItems: PERSONALITY_EVIDENCE_MAX_ITEMS, maxChars: PERSONALITY_EVIDENCE_MAX_CHARS };
}

// B19·D-1 #5：原约 60 字的免责说明缩成标签——身份书/记忆帧/能力总纲已多处讲过“资料不是脚本”，
// 这里只保留三层语义：是过去原件、不是现在的规定、不必照搬当时说法。
export const PERSONALITY_EVIDENCE_SOFT_INTRO =
  '〔过去原件·非规定〕与此刻相关的几段过去，不必照搬';

export function wrapPersonalityEvidence(body: string, maxChars = PERSONALITY_EVIDENCE_MAX_CHARS): string {
  const compact = String(body || '').trim().slice(0, maxChars);
  return compact ? `（${PERSONALITY_EVIDENCE_SOFT_INTRO}：\n${compact}）` : '';
}
