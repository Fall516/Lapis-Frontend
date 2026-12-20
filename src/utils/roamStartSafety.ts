export type RoamStartSource = 'page' | 'chat-command';

export function requiresRapidRoamConfirmation(intervalMin: unknown): boolean {
  const interval = Number(intervalMin);
  return Number.isFinite(interval) && interval > 0 && interval <= 2;
}

export function rapidRoamStartWarning(intervalMin: unknown): string {
  const interval = Math.max(1, Math.round(Number(intervalMin) || 1));
  return `当前设置为每 ${interval} 分钟进行一次真实模型漫游。高频漫游会连续消耗 Claude 额度，即使退出 App 也会继续。\n\n确认现在开始吗？`;
}
