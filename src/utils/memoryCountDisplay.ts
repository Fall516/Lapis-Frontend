export type MemoryCountBasis = 'v2-active' | 'legacy-active';

export interface MemoryCountPreview {
  count: number;
  countBasis?: MemoryCountBasis;
}

/** 读取失败不能冒充成 0；legacy 兜底也要如实标出仍待 V2 口径复核。 */
export function memoryCountText(preview?: MemoryCountPreview): string {
  if (!preview || !Number.isFinite(preview.count)) return '记忆数待核对';
  const count = new Intl.NumberFormat('zh-CN').format(Math.max(0, Math.floor(preview.count)));
  return preview.countBasis === 'v2-active'
    ? `${count} 条在用记忆`
    : `${count} 条在用（待核对）`;
}
