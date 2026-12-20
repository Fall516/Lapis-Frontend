import { isClaudeMillionContextModel } from '../../shared/claudeContextWindow.mjs';

export { isClaudeMillionContextModel };

// 历史容量提示仅供说明，不能成为改写用户设置或提前维护的权威。
// 产品的同窗压缩始终使用用户保存的阈值；模型服务自身的限制另行生效。
export const CLAUDE_KERNEL_COMPACT_CAP = 165000;

/** 历史容量提示（token），不是用户可设置或实际运行阈值的上限。 */
export function claudeCompactCapForModel(model?: string | null): number | undefined {
  return isClaudeMillionContextModel(model) ? undefined : CLAUDE_KERNEL_COMPACT_CAP;
}

/** 兼容旧调用名：原样保留用户数值，不因模型变化另设更低的运行阈值。 */
export function effectiveClaudeCompactTokens(tokens: number, _model?: string | null): number {
  return tokens;
}

/** 设置卡输入（单位万）→ 保存值（token）。非法或不安全数字不覆盖旧值；0 保留关闭语义。 */
export function claudeCompactTokensFromInput(wan: number, _model?: string | null): number | undefined {
  if (!Number.isFinite(wan) || wan < 0) return undefined;
  const tokens = Math.round(wan * 10000);
  return Number.isSafeInteger(tokens) ? tokens : undefined;
}
