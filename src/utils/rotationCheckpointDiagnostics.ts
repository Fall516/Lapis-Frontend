import { CLIENT_ERROR_ENDPOINT, createClientErrorGate, type ClientErrorPayload } from './clientErrorReport.ts';

export type RotationCheckpointFailureStage = 'prepare' | 'write' | 'readback'
  | 'readback-missing' | 'readback-mismatch' | 'forget-revision';
export interface RotationCheckpointFailureDetail {
  rows: number;
  elapsedMs: number;
  error?: unknown;
  status?: number;
  found?: number;
}

const stages = new Set(['prepare', 'write', 'readback', 'readback-missing', 'readback-mismatch', 'forget-revision']);
// Only recognized protocol codes may leave the device. Never send error text,
// IDs, role names, row payloads, query strings, credentials or checkpoint permits.
const codes = new Set(['21000', '22001', '22007', '23502', '23503', '23505', '23P01', '42501', '42703', '42P01',
  'PGRST116', 'PGRST200', 'PGRST204', 'PGRST205', 'PGRST301', 'PGRST302', 'PGY504']);
function failureCode(error: unknown): string {
  if (!error || typeof error !== 'object') return 'unknown';
  const value = error as { code?: unknown; name?: unknown; message?: unknown };
  if (typeof value.code === 'string' && codes.has(value.code)) return value.code;
  if (value.name === 'TimeoutError') return 'timeout';
  if (value.name === 'AbortError') return 'aborted';
  // Supabase sometimes wraps a transport exception into its message field.
  // Inspect it only to choose a fixed enum; no substring is ever retained.
  const message = typeof value.message === 'string' ? value.message : '';
  if (/TimeoutError|timed? ?out|timeout/i.test(message)) return 'timeout';
  if (/AbortError|signal is aborted|operation was aborted/i.test(message)) return 'aborted';
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message)) return 'network';
  return 'unknown';
}
function bounded(value: unknown, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : 0;
}

export function buildRotationCheckpointFailurePayload(
  stage: unknown, detail: RotationCheckpointFailureDetail, version: unknown,
): ClientErrorPayload | null {
  if (typeof stage !== 'string' || !stages.has(stage)) return null;
  const status = typeof detail.status === 'number' && Number.isInteger(detail.status)
    && detail.status >= 400 && detail.status <= 599 ? detail.status : 0;
  return {
    // These are real failed checkpoints, not passive storage/paint observations;
    // keep them visible in the existing server's actual failure statistics.
    k: 'error', m: `rotation-checkpoint-failed stage=${stage} code=${failureCode(detail.error)} status=${status}`,
    s: `rows=${bounded(detail.rows, 1_000_000)} found=${bounded(detail.found, 1_000_000)} elapsedMs=${bounded(detail.elapsedMs, 900_000)}`,
    p: 'rotation-checkpoint',
    v: typeof version === 'string' && /^index-[A-Za-z0-9_-]+\.js$/.test(version) ? version : 'dev',
  };
}

let gate: ReturnType<typeof createClientErrorGate> | undefined;
function entryVersion(): string {
  try {
    for (const script of document.querySelectorAll('script[src]')) {
      const match = (script as HTMLScriptElement).src.match(/index-[A-Za-z0-9_-]+\.js/);
      if (match) return match[0];
    }
  } catch { /* The diagnostic remains valid without a production entry. */ }
  return 'dev';
}

/** Failure-only, bounded telemetry; it never changes a checkpoint verdict. */
export function reportRotationCheckpointFailure(stage: RotationCheckpointFailureStage, detail: RotationCheckpointFailureDetail): void {
  try {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    const payload = buildRotationCheckpointFailurePayload(stage, detail, entryVersion());
    if (!payload) return;
    gate ??= createClientErrorGate({ dedupeMs: 60_000, windowMs: 10 * 60_000, maxPerWindow: 6 });
    // Counts and duration must not let the same failure bypass the gate.
    if (!gate.admit(payload.m)) return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true }).catch(() => {});
  } catch { /* Diagnostic serialization, storage or network failure is never a checkpoint failure. */ }
}
