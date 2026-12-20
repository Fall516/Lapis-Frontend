import type { ClaudeQuotaMeasurement } from './claudeQuotaMeasurement.ts';

/** Waiting for receipts is not a new zero-sample run. Keep the original count
 * visible without using an interrupted run to estimate remaining capacity. */
export function measurementPendingDisplay(value?: ClaudeQuotaMeasurement) {
  if (!value || (value.status !== 'interrupted' && !(value.error && value.status !== 'ready'))) return;
  const count = Math.min(3, Math.max(0, value.replySamples?.length || 0));
  const starting = value.status === 'starting';
  return {
    label: starting ? '起点待同步' : '等待实账',
    detail: starting ? '0/3 · 暂未开始' : `原进度 ${count}/3 保留`,
    compact: starting ? '1%起点待同步' : `1%待实账·${count}/3保留`,
  };
}
