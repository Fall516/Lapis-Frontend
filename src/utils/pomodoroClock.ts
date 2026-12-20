export interface PomodoroClockState {
  isRunning: boolean;
  remaining: number;
  elapsed: number;
  lastTickAt: number | null;
}

/** 统计只采用真正完成的整分钟；不足一分钟不会凭空补成一分。 */
export function completedPomodoroMinutes(elapsedSeconds: unknown): number {
  const seconds = Number(elapsedSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.floor(seconds / 60);
}

/**
 * tick、回前台、暂停和结束共用墙钟差值。
 * 只结算完整秒，并把未满一秒的尾数留在 lastTickAt，避免重复扣时。
 */
export function advancePomodoroClock<T extends PomodoroClockState>(state: T, now = Date.now()): T {
  if (!state.isRunning || !state.lastTickAt || state.remaining <= 0) return state;
  const delta = Math.max(0, Math.floor((now - state.lastTickAt) / 1000));
  if (delta <= 0) return state;
  const applied = Math.min(delta, state.remaining);
  return {
    ...state,
    isRunning: state.remaining - applied > 0,
    remaining: Math.max(0, state.remaining - applied),
    elapsed: state.elapsed + applied,
    lastTickAt: state.lastTickAt + applied * 1000,
  };
}
