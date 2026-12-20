// Only an explicit original-text checkpoint uses this budget. Ordinary memory IO stays at 6s.
export const ACTIVITY_CHECKPOINT_REQUEST_MS = 30_000;
export const ACTIVITY_CHECKPOINT_OPERATION_MS = 90_000;
export interface ActivityCheckpointBudget { readonly deadlineAt: number }
export const createActivityCheckpointBudget = (): ActivityCheckpointBudget => ({
  deadlineAt: Date.now() + ACTIVITY_CHECKPOINT_OPERATION_MS,
});

function withinDeadline<T>(budget: ActivityCheckpointBudget, capMs: number, work: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const requestDeadlineAt = Math.min(budget.deadlineAt, Date.now() + capMs);
  const remaining = requestDeadlineAt - Date.now();
  const timeout = () => new DOMException('Activity checkpoint deadline exceeded', 'TimeoutError');
  if (remaining <= 0) return Promise.reject(timeout());
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const error = timeout();
      // The same signal reaches PostgREST even when its accessToken promise resolves late.
      controller.abort(error);
      reject(error);
    }, remaining);
    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (Date.now() >= requestDeadlineAt) {
        const error = timeout(); controller.abort(error); reject(error); return;
      }
      complete();
    };
    try {
      Promise.resolve(work(controller.signal)).then(
        value => finish(() => resolve(value)), error => finish(() => reject(error)),
      );
    } catch (error) { finish(() => reject(error)); }
  });
}

export const runActivityCheckpointRequest = <T>(budget: ActivityCheckpointBudget, work: (signal: AbortSignal) => PromiseLike<T>): Promise<T> =>
  withinDeadline(budget, ACTIVITY_CHECKPOINT_REQUEST_MS, work);

/** Includes local pending-game work; nested write/read batches share this same absolute deadline. */
export const runActivityCheckpointOperation = <T>(budget: ActivityCheckpointBudget, work: () => PromiseLike<T>): Promise<T> =>
  withinDeadline(budget, ACTIVITY_CHECKPOINT_OPERATION_MS, work);

/** Only uncertain transport completion may be reconciled by an exact read; an explicit rejection cannot. */
export function checkpointWriteCommitUnknown(error: unknown, status = 0): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: unknown; message?: unknown; code?: unknown; error?: unknown };
  if (status === 504 && e.code === 'PGY504') return true;
  if (status === 502 && e.error === 'dbProxy' && e.message === 'timeout') return true;
  if (status > 0) return false;
  if (typeof e.code === 'string' && e.code) return false;
  if (e.name === 'TimeoutError' || e.name === 'NetworkError') return true;
  const message = typeof e.message === 'string' ? e.message : '';
  return /^(?:TimeoutError:|NetworkError:|(?:TypeError: )?(?:Failed to fetch|Load failed|fetch failed)(?:$|\s))/i.test(message);
}
