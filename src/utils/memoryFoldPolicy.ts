// 自动二次折叠的安全边界。
//
// 用户仍可在设置里保存自己想要的阈值/批量；这里只约束“后台自动档”的实际执行：
// - 最近两周的记忆仍处在会频繁被追问、补充和纠正的阶段，不参加自动折叠；
// - 单批最多20条，避免设备历史值过大时一次把几十条当前记忆压成两三句。
// 手动明确触发不套这两条，保留用户主动整理大批旧记忆的能力。
export const AUTO_FOLD_MIN_AGE_DAYS = 14;
export const AUTO_FOLD_MAX_BATCH = 20;
export const AUTO_FOLD_MIN_BATCH = 3;

export function effectiveFoldBatch(configuredBatch: number, force: boolean): number {
  const wanted = Math.max(AUTO_FOLD_MIN_BATCH, Math.round(Number(configuredBatch) || 12));
  return force ? wanted : Math.min(AUTO_FOLD_MAX_BATCH, wanted);
}

export function automaticFoldCutoffIso(nowMs = Date.now()): string {
  return new Date(nowMs - AUTO_FOLD_MIN_AGE_DAYS * 86400000).toISOString();
}
