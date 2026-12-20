export const DYNAMIC_TAIL_SOFT_TARGET_CHARS = 2600;
// normal/light 使用同一质量预算；light 的省额来自已成功送达材料的更长复用期，
// 不能靠本轮少送人格、偏好或连续性辅助来制造差额。
export const LIGHT_DYNAMIC_TAIL_SOFT_TARGET_CHARS = DYNAMIC_TAIL_SOFT_TARGET_CHARS;
export const DYNAMIC_TAIL_HARD_LIMIT_CHARS = 7600;

export function dynamicTailSoftTargetForQuotaMode(value: unknown): number {
  void value;
  return DYNAMIC_TAIL_SOFT_TARGET_CHARS;
}

export type DynamicTailSource = 'memory' | 'worldbook' | 'persona' | 'continuity' | 'state' | 'rules' | 'other';

export type DynamicTailPart = {
  id?: string;
  components?: Array<{ id: string; category: 'smartHome' | 'state' | 'rules' | 'separators'; chars: number }>;
  text: string;
  source: DynamicTailSource;
  /**
   * 只有可再检索、不是本轮直接事实的材料才允许设置 softDefer。
   * 数字越小越先让位。未设置的块永远不会为了柔性目标被删掉。
   */
  softDefer?: number;
  /** 旧的 7600 字事故护栏。只给原本就允许让位的可再生块设置。 */
  hardDrop?: number;
};

export type DynamicTailAssembly = {
  text: string;
  /** Actual post-budget parts; diagnostic only, including measured empty parts. */
  items: Array<{ id?: string; source: DynamicTailSource; chars: number; components?: DynamicTailPart['components'] }>;
  sourceChars: Record<DynamicTailSource, number>;
  originalChars: number;
  deferredChars: number;
  hardDroppedChars: number;
  deferredIds: string[];
  hardDroppedIds: string[];
};

export type QuotaModeDynamicTailAssembly = DynamicTailAssembly & {
  /** 兼容旧额度账字段；质量预算一致后这里固定为 0。 */
  frontLightSavedChars: number;
};

const emptySourceChars = (): Record<DynamicTailSource, number> => ({
  memory: 0,
  worldbook: 0,
  persona: 0,
  continuity: 0,
  state: 0,
  rules: 0,
  other: 0,
});

function joined(parts: DynamicTailPart[]): string {
  return parts.filter((part) => part.text).map((part) => part.text).join('\n\n');
}

/**
 * 柔性目标只让“可再取回的辅助材料”延后一轮，不截断、不摘要任何块。
 * 如果受保护的新事实/当前状态本身就超过目标，整包照常放行；7600 字硬护栏也只沿用
 * 调用方原先明确标记为可丢的块。角色回复、用户原话和稳定 system 从不进入本函数。
 */
export function assembleDynamicTail(
  input: DynamicTailPart[],
  softTarget = DYNAMIC_TAIL_SOFT_TARGET_CHARS,
  hardLimit = DYNAMIC_TAIL_HARD_LIMIT_CHARS,
): DynamicTailAssembly {
  const parts = input.map((part) => ({ ...part, text: String(part.text || '').trim() }));
  const originalChars = joined(parts).length;
  let deferredChars = 0;
  let hardDroppedChars = 0;
  const deferredIds: string[] = [];
  const hardDroppedIds: string[] = [];

  if (joined(parts).length > Math.max(0, softTarget)) {
    for (const part of parts
      .filter((item) => item.text && Number.isFinite(item.softDefer))
      .sort((a, b) => Number(a.softDefer) - Number(b.softDefer))) {
      const before = part.text.length;
      if (part.id) deferredIds.push(part.id);
      part.text = '';
      deferredChars += before;
      if (joined(parts).length <= Math.max(0, softTarget)) break;
    }
  }

  if (joined(parts).length > Math.max(0, hardLimit)) {
    for (const part of parts
      .filter((item) => item.text && Number.isFinite(item.hardDrop))
      .sort((a, b) => Number(a.hardDrop) - Number(b.hardDrop))) {
      const before = part.text.length;
      if (part.id) hardDroppedIds.push(part.id);
      part.text = '';
      hardDroppedChars += before;
      if (joined(parts).length <= Math.max(0, hardLimit)) break;
    }
  }

  const sourceChars = emptySourceChars();
  for (const part of parts) {
    if (part.text) sourceChars[part.source] += part.text.length;
  }
  const items = parts.map((part) => ({ id: part.id, source: part.source, chars: part.text.length,
    ...(part.text && part.components ? { components: part.components } : {}),
  }));
  return { text: joined(parts), items, sourceChars, originalChars, deferredChars, hardDroppedChars, deferredIds, hardDroppedIds };
}

/**
 * normal/light 使用同一候选和质量预算。light 的节省由成功送达指纹账统计，
 * 不在这里通过减少本轮材料制造差额。
 */
export function assembleDynamicTailForQuotaMode(
  input: DynamicTailPart[],
  quotaMode: unknown,
  hardLimit = DYNAMIC_TAIL_HARD_LIMIT_CHARS,
): QuotaModeDynamicTailAssembly {
  const actual = assembleDynamicTail(input, dynamicTailSoftTargetForQuotaMode(quotaMode), hardLimit);
  return { ...actual, frontLightSavedChars: 0 };
}
