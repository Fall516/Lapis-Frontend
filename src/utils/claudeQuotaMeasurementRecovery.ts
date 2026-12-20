import { advanceClaudeMeasurement, isStaleClaudeMeasurementResponse,
  readClaudeMeasurementScopes, type ClaudeQuotaMeasurement, type MeasurementPayload } from './claudeQuotaMeasurement.ts';

export function hasCompleteMeasurementBoundary(payload: MeasurementPayload): boolean {
  const readAt = Number(payload.quotaReadStartedAt) || 0;
  const resetMs = Date.parse(payload.claude5h?.resetAt || '');
  return readAt > 0 && payload.claudeAuth?.method === 'oauth' && Number.isFinite(payload.claude5h?.remainPct)
    && Number.isFinite(resetMs) && resetMs > readAt && Number(payload.stats?.live?.sinceMs) > 0
    && Array.isArray(payload.stats?.live?.turns);
}

/** Recovery only reads receipts. A new measurement never starts a model turn. */
export function recoverClaudeMeasurement(previous: ClaudeQuotaMeasurement, payload: MeasurementPayload, establish = false): ClaudeQuotaMeasurement {
  if (isStaleClaudeMeasurementResponse(previous, payload, establish)) return previous;
  if (!hasCompleteMeasurementBoundary(payload)) {
    const retrySec = Math.min(600, Math.max(0, Number(payload.usageDebug?.nextRetrySec) || 0));
    return { ...previous, error: '账号或完整实账暂未同步，进度已保留，恢复后会自动继续。',
      nextReadAfter: retrySec ? Date.now() + retrySec * 1000 : undefined };
  }
  // A one-off unreadable identity used to poison the state forever. Recheck
  // every original boundary before resuming these legacy interruptions.
  const transient = previous.status === 'interrupted'
    && previous.note?.startsWith('当前账号身份与官方额度不可核实');
  const baseline: ClaudeQuotaMeasurement = transient ? { ...previous,
    status: previous.replySamples.length === 3 ? 'ready' : previous.startAt ? 'collecting' : 'starting',
    note: undefined, error: undefined } : previous;
  const next = advanceClaudeMeasurement(baseline, payload, establish || baseline.status === 'starting');
  if (next.status !== 'interrupted') return next;
  return restartClaudeMeasurement(next, previous.scope, payload);
}

/** Preserve a bounded receipt of old runs; never mix any of their samples into
 * the next three requests. The server read time is the only new boundary. */
export function restartClaudeMeasurement(previous: ClaudeQuotaMeasurement, scope: string, payload: MeasurementPayload): ClaudeQuotaMeasurement {
  if (!hasCompleteMeasurementBoundary(payload)) return previous;
  const reason = previous.note || '物理窗口已变化';
  const readAt = Number(payload.quotaReadStartedAt) || 0;
  const next: ClaudeQuotaMeasurement = {
    id: `${readAt}-${Math.random().toString(36).slice(2)}`, scope, roleId: previous.roleId,
    requestedAt: readAt, status: 'starting', startAt: 0, checkedAt: 0,
    bridgeSinceMs: 0, resetAt: '', identity: '', samples: [], replySamples: [],
    seen: [], observed: 0, excluded: {},
    previousRuns: [...(previous.previousRuns || []), {
      id: previous.id, startAt: previous.startAt, checkedAt: previous.checkedAt,
      samples: previous.samples, replySamples: previous.replySamples, reason,
    }].slice(-3),
  };
  const established = advanceClaudeMeasurement(next, payload, true);
  return { ...established, note: `已自动建立新起点，从接下来的3条成功回复重新测算。${reason.replace(/请.*$/, '').replace(/；.*$/, '')}` };
}

/** A changed physical key inherits only the user's request to measure, never
 * results. Other roles, channels, models, connections and endpoints stay out. */
export function restartRequestedMeasurementScope(scope: string, payload: MeasurementPayload): ClaudeQuotaMeasurement | undefined {
  if (!hasCompleteMeasurementBoundary(payload)) return;
  let target: unknown[];
  try { target = JSON.parse(scope); } catch { return; }
  if (!Array.isArray(target) || target.length !== 7 || !target[0] || !target[1] || target[5] !== 'sub') return;
  const candidates = readClaudeMeasurementScopes().filter(value => {
    try {
      const old = JSON.parse(value.scope);
      return value.roleId === target[0] && Array.isArray(old) && old.length === 7 && !!old[1] && old[1] !== target[1]
        && old.every((part, index) => index === 1 || part === target[index]);
    } catch { return false; }
  }).sort((a, b) => b.requestedAt - a.requestedAt);
  const previous = candidates[0];
  if (!previous) return;
  return restartClaudeMeasurement({ ...previous, note: '物理窗口已变化，旧窗口的样本单独保留。' }, scope, payload);
}
