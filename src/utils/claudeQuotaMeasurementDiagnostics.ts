import type { ClaudeQuotaMeasurement, MeasurementPayload } from './claudeQuotaMeasurement.ts';
import { measurementReadEvidence, safeMeasurementReadEvidence } from './claudeQuotaMeasurementReadEvidence.ts';

const events = ['begin', 'established', 'progress', 'zero-after-success', 'read-error', 'interrupted', 'recovered', 'restarted'] as const;
export type MeasurementDiagnosticEvent = typeof events[number];
const reasons: Record<string, string> = {
  '其他角色': 'other-role', '缺少角色归属': 'missing-role', '缺少请求开始证据': 'missing-start',
  '起点前已发起的请求': 'before-boundary', '后台或其他用途': 'background', '请求未成功': 'failed',
  '缺少成功证据': 'missing-success', '缺少请求归属': 'missing-request',
  '看图或图片回灌': 'vision', '行囊（维护首轮）': 'bag-carry', '用量回执未齐': 'incomplete-usage', '首轮或全量轮': 'full',
  '冷缓存或用量不足': 'cold-or-insufficient',
};
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  ? Math.max(0, Math.min(3, Math.floor(value))) : 0;

/** Fixed enums, booleans and capped counts only; no identifiers or clock values. */
export function measurementDiagnostic(event: MeasurementDiagnosticEvent, next: ClaudeQuotaMeasurement, payload?: MeasurementPayload) {
  if (!events.includes(event)) return null;
  const rows = Array.isArray(payload?.stats?.live?.turns) ? payload.stats.live.turns : [];
  const success = rows.filter(row => row.p === 'chat' && row.status === 'succeeded');
  const same = success.filter(row => row.roleId === next.roleId);
  const after = same.filter(row => row.at > next.startAt);
  const attempts = [...(payload?.requestAttempts || []), ...(payload?.usageAttempts || [])];
  const newStarts = after.filter(row => attempts.some(attempt => attempt.roleId === next.roleId
    && ((row.attemptId && row.attemptId === attempt.attemptId) || (row.jobId && row.jobId === attempt.jobId))
    && Number(attempt.startedAt) > next.startAt));
  const status = ['starting', 'collecting', 'ready', 'interrupted'].includes(next.status) ? next.status : 'unknown';
  const excluded = Object.entries(reasons).filter(([key]) => count(next.excluded?.[key]) > 0).slice(0, 6)
    .map(([key, code]) => `${code}:${count(next.excluded[key])}`).join(',');
  const read = safeMeasurementReadEvidence(payload?.measurementReadEvidence) || measurementReadEvidence(payload);
  return {
    m: `quota-measurement event=${event} status=${status} replies=${count(next.replySamples?.length)} warm=${count(next.samples?.length)} established=${next.startAt > 0 ? 1 : 0} success=${count(success.length)} sameRole=${count(same.length)} after=${count(after.length)} new=${count(newStarts.length)} error=${next.error ? 1 : 0}`,
    s: `reason=${measurementBoundaryReason(next)} prior=${measurementBoundaryReason({ ...next, error: undefined })} read=${read.reason} fields=${read.fields} backoff=${read.backoff ? 1 : 0} excluded=${excluded || 'none'}`,
  };
}

function measurementBoundaryReason(value: ClaudeQuotaMeasurement): string {
  const text = value.error || value.note || '';
  if (text.includes('账号身份已变化')) return 'identity-changed';
  if (text.includes('5小时窗口已变化')) return 'window-changed';
  if (text.includes('账号身份') || text.includes('账号或5小时窗口')) return 'identity-or-window';
  if (text.includes('服务已重启')) return 'bridge-restart';
  if (text.includes('5小时窗口已结束')) return 'window-ended';
  if (text.includes('会话已换代')) return 'conversation-changed';
  if (text.includes('可见') || text.includes('最先3条')) return 'ledger-gap';
  if (text.includes('请求开始回执')) return 'missing-start';
  if (value.error) return 'read-incomplete';
  return 'none';
}

export function measurementDiagnosticEvent(previous: ClaudeQuotaMeasurement | undefined, next: ClaudeQuotaMeasurement, payload?: MeasurementPayload): MeasurementDiagnosticEvent | undefined {
  if (next.previousRuns?.length && previous?.id !== next.id) return 'restarted';
  if (next.status === 'interrupted' && previous?.status !== 'interrupted') return 'interrupted';
  // Repeated failures remain observable through the existing 60s dedupe and
  // eight-per-ten-minute gate. The old text-change-only rule hid every retry.
  if (next.error) return 'read-error';
  if (previous?.error || previous?.status === 'interrupted') return 'recovered';
  if ((next.replySamples?.length || 0) !== (previous?.replySamples?.length || 0)) return 'progress';
  if (previous?.status === 'starting' && next.status === 'collecting') return 'established';
  if (next.status === 'collecting' && next.replySamples.length === 0 && (previous?.checkedAt || 0) > 0
    && payload?.stats?.live?.turns?.some(row => row.p === 'chat' && row.status === 'succeeded')) return 'zero-after-success';
  return undefined;
}

export function measurementWaitingReason(value: ClaudeQuotaMeasurement): string {
  if (value.replySamples.length) return '等待下一条成功聊天回复并读取回执';
  const excluded = value.excluded;
  if (excluded['缺少请求开始证据']) return '已读到回复账，等待请求开始回执，暂不能计入';
  if (excluded['缺少角色归属']) return '已读到逐轮账，但缺少角色归属，暂不能计入';
  if (excluded['缺少成功证据'] || excluded['缺少请求归属']) return '已读到逐轮账，但成功状态或请求归属尚未核实';
  if (excluded['起点前已发起的请求']) return '已读到的请求早于本次起点，等待新请求完成并读取回执';
  if (excluded['其他角色']) return '已读到其他角色的记录，等待本角色新请求完成并读取回执';
  if (excluded['后台或其他用途']) return '已读到后台记录，等待本角色新聊天完成并读取回执';
  if (excluded['请求未成功']) return '已读到的聊天尚未成功，等待新请求完成并读取回执';
  return '起点已建立，等待下一条成功聊天回复并读取回执';
}
