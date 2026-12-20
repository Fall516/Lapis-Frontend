/** New seeds enter in a paced queue while the previous batch leaves. */
export function createSeedReleaseGate() {
  let activeKey = '';
  let releaseStarted: number | null = null;
  return {
    progress(now: number, _outgoingCount: number, key: string, reducedMotion = false) {
      if (key !== activeKey) { activeKey = key; releaseStarted = null; }
      releaseStarted ??= now;
      // The outgoing count is deliberately not a gate: both queues remain
      // visible together, while the caller offsets each incoming seed by slot.
      const elapsed = Math.max(0, now - releaseStarted - (reducedMotion ? 0 : 220));
      return Math.min(1, elapsed / (reducedMotion ? 180 : 2100));
    },
  };
}

/** Every slot must finish at one, including the last seed in the queue. */
export function seedEntryProgress(progress: number, slot: number, reducedMotion = false) {
  const delay = Math.min(.84, slot * (reducedMotion ? .06 : .14));
  const local = Math.max(0, Math.min(1, (progress - delay) / (1 - delay)));
  return local * local * (3 - 2 * local);
}
