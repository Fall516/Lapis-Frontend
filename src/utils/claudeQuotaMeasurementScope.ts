import { advanceClaudeMeasurement, isStaleClaudeMeasurementResponse, readClaudeMeasurement, readClaudeMeasurementScopes,
  type ClaudeQuotaMeasurement, type MeasurementPayload } from './claudeQuotaMeasurement.ts';
import { hasCompleteMeasurementBoundary, recoverClaudeMeasurement } from './claudeQuotaMeasurementRecovery.ts';

type ScopeState = { measurement?: ClaudeQuotaMeasurement; notice?: string; recovered?: true };
const pending = '找到本角色原窗口的旧测算，正在核对账号与实账；尚未重新开始或清零。';

function internalScopeParts(scope: string): unknown[] | undefined {
  try {
    const parts = JSON.parse(scope);
    return Array.isArray(parts) && parts.length === 7 && parts[2] === 'A' && parts[5] === 'sub'
      && typeof parts[0] === 'string' && !!parts[0] && typeof parts[1] === 'string' && !!parts[1]
      && typeof parts[4] === 'string' && !!parts[4] ? parts : undefined;
  } catch { return undefined; }
}

/** A uses the internal bridge, regardless of dormant B connection or stored base URL.
 * Legacy evidence is never displayed or copied until the existing fresh quota read
 * verifies its account/window/generation. B scopes remain strictly unchanged. */
export function resolveClaudeMeasurementScope(scope: string, payload?: MeasurementPayload, autoRecover = false): ScopeState {
  const exact = readClaudeMeasurement(scope);
  if (exact) return { measurement: exact };
  const target = internalScopeParts(scope);
  if (!target || target[3] !== null || target[6] !== 'internal-bridge') return {};
  const candidates = readClaudeMeasurementScopes().filter(value => {
    const old = internalScopeParts(value.scope);
    return old && value.roleId === target[0] && old[0] === target[0] && old[1] === target[1] && old[4] === target[4];
  });
  if (!candidates.length) return {};
  if (candidates.length !== 1) return { notice: '找到多份旧测算，无法确认应继续哪一份；原记录保留，未合并或清零。可重新开始一次测算。' };
  const previous = candidates[0];
  if (!autoRecover && (previous.status === 'starting' || !previous.startAt)) return {
    notice: '旧测算尚未建立可核实起点，原记录保留；请重新开始，成功建立起点后才采集未来三条。',
  };
  if (!autoRecover && previous.status === 'interrupted') return { notice: '原窗口的旧测算已中断，原记录保留；请重新开始一次测算。' };
  if (!payload) return { notice: pending };
  if (!Number.isFinite(payload.claude5h?.remainPct) || (autoRecover && !hasCompleteMeasurementBoundary(payload))
    || isStaleClaudeMeasurementResponse(previous, payload, autoRecover)) return {
    notice: '旧测算尚未取得新鲜完整实账，原进度保留；请重试读取。',
  };
  const next = autoRecover ? recoverClaudeMeasurement(previous, payload, true) : advanceClaudeMeasurement(previous, payload);
  if (next.error) return { notice: '旧测算的账号或实账证据尚未齐全，原进度保留；请重试读取。' };
  if (next.status === 'interrupted') return { notice: `旧测算不能安全恢复：${next.note || '实账边界已变化'}原记录保留。` };
  return { measurement: { ...next, scope }, recovered: true };
}
