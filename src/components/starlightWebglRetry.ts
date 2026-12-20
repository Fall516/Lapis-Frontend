export const WEBGL_RETRY_LIMIT = 2;

/**
 * Returns the next retry number, or null once this component lifetime has
 * already spent its bounded retry budget.
 */
export function nextWebglRetryAttempt(completedRetries: number): number | null {
  const safeCount = Number.isInteger(completedRetries) && completedRetries > 0 ? completedRetries : 0;
  return safeCount >= WEBGL_RETRY_LIMIT ? null : safeCount + 1;
}
