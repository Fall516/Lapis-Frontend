/** Keep the frame deadline's fractional remainder across display refreshes. */
export function createFallFrameClock(intervalMs: number, maxDeltaMs = 100) {
  let lastRendered = 0;
  let nextDeadline = 0;
  return {
    reset(now: number) {
      lastRendered = now;
      nextDeadline = now;
    },
    advance(now: number): number | null {
      if (now + .1 < nextDeadline) return null;
      const elapsed = Math.min(maxDeltaMs, Math.max(0, now - lastRendered));
      lastRendered = now;
      nextDeadline = intervalMs > 0
        ? nextDeadline + (Math.floor(Math.max(0, now + .1 - nextDeadline) / intervalMs) + 1) * intervalMs
        : now;
      return elapsed;
    },
  };
}
