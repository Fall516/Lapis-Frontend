import { RECALL_MEMORY_BLOCK_END, RECALL_MEMORY_BLOCK_START, RECALL_MEMORY_DIRECT_HIT_MARK } from './escortMarks.ts';
import { spokenTextOfUserVoiceLine } from '../../shared/userVoiceLine.mjs';

export const RECALL_EXPLICIT_TOPIC_MATCH_MARK = '【本次所问线索在现有记忆中有明确记录】';

export function recallAnswerEvidencePrefix(meta: {
  explicitTopicMatch?: boolean;
  semanticAnswerMatch?: boolean;
  knowledgeGap?: boolean;
}): string {
  return !meta.knowledgeGap && (meta.explicitTopicMatch || meta.semanticAnswerMatch)
    ? RECALL_EXPLICIT_TOPIC_MATCH_MARK
    : '';
}

export function resolveRecallIntentText(retrievalText: string, currentTurnText?: string): string {
  // 1110：追忆意图只看用户语音条的转写，不看「[我的语音 N秒｜…]」头。
  const retrieval = spokenTextOfUserVoiceLine(String(retrievalText || '')).trim();
  return spokenTextOfUserVoiceLine(String(currentTurnText ?? retrieval)).trim() || retrieval;
}

export function partitionRecallEvidenceLines(
  lines: string[],
  isEvidence: (line: string) => boolean,
): { ambient: string[]; evidence: string[] } {
  const ambient: string[] = [];
  const evidence: string[] = [];
  for (const line of lines.map((value) => String(value || '').trim()).filter(Boolean)) {
    (isEvidence(line) ? evidence : ambient).push(line);
  }
  return { ambient, evidence };
}

/**
 * 检索器只在本轮主题词确实命中、且内容不是“待确认/没想起”记录时添加这个标签。
 * 它允许别名或语义支持证据进入保护框，但不会把同批弱相关候选一并升级。
 */
export function hasExplicitRecallAnswerEvidence(line: string): boolean {
  return String(line || '').includes(RECALL_EXPLICIT_TOPIC_MATCH_MARK);
}

/**
 * 明确追忆轮只把真正命中的原文/定义框进质量护送区。
 * 其余环境资料仍保留在同一动态尾里，但允许桥接对同一角色原窗口已见内容做逐行增量。
 */
export function frameRecallEvidenceBlocks(
  blocks: string[],
  evidenceBlocks: Iterable<string>,
  options?: { directHit?: boolean },
): string {
  const clean = blocks.map((block) => String(block || '').trim()).filter(Boolean);
  const evidenceSet = new Set([...evidenceBlocks].map((block) => String(block || '').trim()).filter(Boolean));
  const evidence = clean.filter((block) => evidenceSet.has(block));
  if (!evidence.length) return clean.join('\n\n');
  const ambient = clean.filter((block) => !evidenceSet.has(block));
  return [
    ...ambient,
    RECALL_MEMORY_BLOCK_START,
    ...(options?.directHit ? [RECALL_MEMORY_DIRECT_HIT_MARK] : []),
    ...evidence,
    RECALL_MEMORY_BLOCK_END,
  ].join('\n\n');
}

export function hasRecallEvidenceFrame(value: string): boolean {
  const text = String(value || '');
  return text.includes(RECALL_MEMORY_BLOCK_START)
    && text.includes(RECALL_MEMORY_DIRECT_HIT_MARK)
    && text.includes(RECALL_MEMORY_BLOCK_END);
}

export function hasProtectedRecallEvidenceFrame(value: string): boolean {
  const text = String(value || '');
  return text.includes(RECALL_MEMORY_BLOCK_START) && text.includes(RECALL_MEMORY_BLOCK_END);
}
