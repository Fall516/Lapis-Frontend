import type { MeasurementPayload } from './claudeQuotaMeasurement.ts';

const reasons = ['complete', 'missing-read-time', 'identity-unavailable', 'missing-identity',
  'missing-percent', 'missing-reset', 'expired-reset', 'missing-ledger', 'http', 'timeout', 'network', 'unknown'] as const;
export type MeasurementReadEvidence = {
  reason: typeof reasons[number]; fields: string; backoff: boolean;
};

/** Only fixed categories and six presence/validity bits leave the reader.
 * Their order is read time, OAuth identity, percentage, future reset, bridge
 * generation and turn array. No raw exception or account data is retained. */
export function measurementReadEvidence(payload?: MeasurementPayload): MeasurementReadEvidence {
  const readAt = Number(payload?.quotaReadStartedAt) || 0;
  const resetAt = Date.parse(payload?.claude5h?.resetAt || '');
  const identity = payload?.claudeAuth?.method;
  const bits = [readAt > 0, identity === 'oauth', Number.isFinite(payload?.claude5h?.remainPct),
    Number.isFinite(resetAt) && resetAt > readAt, Number(payload?.stats?.live?.sinceMs) > 0,
    Array.isArray(payload?.stats?.live?.turns)];
  const reason = !payload ? 'unknown' : !bits[0] ? 'missing-read-time'
    : identity === 'none' || identity === 'setup-token' ? 'identity-unavailable'
    : !bits[1] ? 'missing-identity' : !bits[2] ? 'missing-percent'
    : !Number.isFinite(resetAt) ? 'missing-reset' : !bits[3] ? 'expired-reset'
    : !bits[4] || !bits[5] ? 'missing-ledger' : 'complete';
  return { reason, fields: bits.map(Number).join(''), backoff: Number(payload?.usageDebug?.nextRetrySec) > 0 };
}

export function safeMeasurementReadEvidence(value: unknown): MeasurementReadEvidence | undefined {
  if (!value || typeof value !== 'object') return;
  const input = value as MeasurementReadEvidence;
  if (!reasons.includes(input.reason) || !/^[01]{6}$/.test(input.fields) || typeof input.backoff !== 'boolean') return;
  return { reason: input.reason, fields: input.fields, backoff: input.backoff };
}

export function measurementReadFailurePayload(error: unknown): MeasurementPayload {
  const input = error as { measurementReadEvidence?: unknown; name?: unknown; message?: unknown } | null;
  const saved = safeMeasurementReadEvidence(input?.measurementReadEvidence);
  const name = typeof input?.name === 'string' ? input.name : '';
  const message = typeof input?.message === 'string' ? input.message : '';
  const reason = name === 'TimeoutError' || name === 'AbortError' || /timeout|超时/i.test(message) ? 'timeout'
    : message === 'quota-read-failed' || /quota-http-\d{3}/.test(message) ? 'http'
    : /failed to fetch|load failed|network|fetch failed/i.test(message) ? 'network' : 'unknown';
  return { measurementReadEvidence: saved || { reason, fields: '000000', backoff: false } };
}
