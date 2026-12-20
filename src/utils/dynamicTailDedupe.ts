/**
 * 临时尾巴的保守跨源去重。
 *
 * 只处理不会改变召回候选集合的辅助块：memory/worldbook/continuity 永远保留，
 * 显式点名召回时也完全关闭。其余来源若在同一轮重复携带同一段事实，保留更长
 * 的版本并放回较早的位置；不做摘要、不截断、不改变角色回复。
 */
import type { DynamicTailPart, DynamicTailSource } from './dynamicTailBudget';

const PRESERVED_SOURCES = new Set<DynamicTailSource>(['memory', 'worldbook', 'continuity']);
const MIN_CONTAINMENT_CHARS = 28;

function normalize(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/[“”"'「」『』（）()【】\[\]，。！？、,.!?；;：:~～—\-…]+/gu, '')
    .toLowerCase();
}

function duplicate(a: string, b: string): boolean {
  const left = normalize(a);
  const right = normalize(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const short = left.length <= right.length ? left : right;
  const long = left.length <= right.length ? right : left;
  // 很短的词（角色名、状态词）不能作为“包含重复”的依据。
  return short.length >= MIN_CONTAINMENT_CHARS && long.includes(short) && short.length / long.length >= 0.78;
}

export interface DynamicTailDedupeOptions {
  /** 点名/明确追忆轮必须整包保留，避免任何“省 token”逻辑碰召回证据。 */
  explicitRecall?: boolean;
}

export function dedupeDynamicTailParts(
  parts: DynamicTailPart[],
  options: DynamicTailDedupeOptions = {},
): DynamicTailPart[] {
  if (options.explicitRecall) return parts;
  const kept: DynamicTailPart[] = [];
  for (const original of parts) {
    const part = { ...original, text: String(original.text || '').trim() };
    if (!part.text || PRESERVED_SOURCES.has(part.source)) {
      kept.push(part);
      continue;
    }
    const duplicateIndex = kept.findIndex((candidate) =>
      candidate.text && !PRESERVED_SOURCES.has(candidate.source) && duplicate(candidate.text, part.text),
    );
    if (duplicateIndex < 0) {
      kept.push(part);
      continue;
    }
    // 保留更完整的块，但维持第一处在尾巴中的位置，避免改变提示层顺序。
    if (part.text.length > kept[duplicateIndex].text.length) {
      kept[duplicateIndex] = { ...part };
    }
  }
  return kept;
}
