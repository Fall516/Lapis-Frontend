// 一〇二七批·无状态通道 @depth 贴末修正（酒馆 depth=0 语义）。
// 订阅桥接（Claude/GPT）有 Provider 会话历史承接"动态尾在原话之前也贴末"的效果；
// 自定义 API 每轮从零重建请求，worldbook-live（卡内/世界书 position=4 @depth 条目）与
// preset-depth（预设 injection_position=1）放在用户原话之前 = 离生成位置最远，
// 弱模型容易忽略这些格式/输出条例。这里把装配后实际下发的这两块拆到原话之后；
// 只动位置不动量：预算、去重账、usageParts 各分项口径与旧版一致。有状态通道不调用本文件。
import type { DynamicTailPart } from './dynamicTailBudget';

/** 私聊动态尾中按酒馆 depth=0 语义应贴到用户原话之后的块。 */
export const STATELESS_DEPTH_TAIL_IDS = new Set(['worldbook-live', 'preset-depth']);

/**
 * 把装配结果中实际下发的 worldbook-live/preset-depth 拆出来作为 afterUserTail。
 * parts/items 一一同序对应（items[i].chars>0 即该块经预算/去重后本轮仍下发）。
 * trailingReminder（预设对话后段指针）跟在挪位块之后、压在最末。
 * 返回 null = 无可挪块且无指针，调用方保持逐字节旧输出。
 */
export function splitStatelessDepthTail(
  parts: ReadonlyArray<DynamicTailPart>,
  items: ReadonlyArray<{ id?: string; chars: number }>,
  trailingReminder = '',
): { front: string; after: string } | null {
  const front: string[] = [];
  const moved: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const item = items[i];
    if (!item || item.chars <= 0) continue;
    const text = String(parts[i]?.text || '').trim();
    if (!text) continue;
    (item.id && STATELESS_DEPTH_TAIL_IDS.has(item.id) ? moved : front).push(text);
  }
  if (!moved.length && !trailingReminder) return null;
  const after = trailingReminder ? [...moved, trailingReminder].join('\n\n') : moved.join('\n\n');
  return { front: front.join('\n\n'), after };
}

/**
 * 把动态块环绕到末条 user 正文：front 在原话之前（旧 prepend 语义），after 在原话之后。
 * after 为空时与旧版 `${dynBlock}\n\n${content}` / 数组前置 text 部件逐字节一致。
 */
export function placeDynamicTailAroundUser(content: unknown, dynBlock: string, afterTail: string): unknown {
  const front = String(dynBlock || '');
  const after = String(afterTail || '');
  if (typeof content === 'string') {
    // after 为空时沿用旧模板（含空发送时的尾随空行），有状态通道逐字节不变。
    if (!after) return front ? `${front}\n\n${content}` : content;
    return [front, content, after].filter(Boolean).join('\n\n');
  }
  if (Array.isArray(content)) {
    return [
      ...(front ? [{ type: 'text', text: front }] : []),
      ...content,
      ...(after ? [{ type: 'text', text: after }] : []),
    ];
  }
  return content;
}
