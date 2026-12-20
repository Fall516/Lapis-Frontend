export interface ChatActivityVisibility {
  state: string;
  startedAt: number;
}

const TERMINAL_STATES = new Set(['completed', 'failed', 'interrupted']);

/**
 * Keep an activity from the previous window visible only while it is still
 * running. A late terminal update must not put that old card back on screen.
 */
export function isChatActivityVisibleAfterBoundary(
  activity: ChatActivityVisibility,
  hiddenBefore: number,
): boolean {
  if (!TERMINAL_STATES.has(String(activity?.state || ''))) return true;
  return Number(activity?.startedAt || 0) > Number(hiddenBefore || 0);
}
