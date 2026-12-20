/** User-configurable automatic night window, expressed as Beijing minutes. */
export const DEFAULT_NIGHT_START_MINUTE = 20 * 60;
export const DEFAULT_NIGHT_END_MINUTE = 7 * 60;

export function normalizeNightMinute(value: unknown, fallback: number): number {
  // Settings contain minute values, with numeric strings supported for older
  // archives. Treat other types and empty text as malformed;
  // coercing those values to 0 silently moved the night window to midnight
  // after a partial or corrupt settings restore.
  if ((typeof value !== 'number' && typeof value !== 'string')
    || (typeof value === 'string' && value.trim() === '')) return fallback;
  const n = typeof value === 'string' ? Number(value.trim()) : Number(value);
  const minute = Math.round(n);
  return Number.isFinite(n) && n >= 0 && minute < 24 * 60 ? minute : fallback;
}

/**
 * Returns whether a minute-of-day is inside the configured night window.
 * A window with the same start and end is treated as the default window so a
 * malformed/old archive can never turn the whole app permanently dark.
 */
export function isNightAtMinute(minuteOfDay: number, start = DEFAULT_NIGHT_START_MINUTE, end = DEFAULT_NIGHT_END_MINUTE): boolean {
  const rawMinute = Number(minuteOfDay);
  // No time can be inferred from a malformed clock reading, regardless of the
  // configured interval (which may also cover the default daytime edge).
  if (!Number.isFinite(rawMinute)) return false;
  const minute = ((Math.round(rawMinute) % 1440) + 1440) % 1440;
  const from = normalizeNightMinute(start, DEFAULT_NIGHT_START_MINUTE);
  const to = normalizeNightMinute(end, DEFAULT_NIGHT_END_MINUTE);
  if (from === to) return minute >= DEFAULT_NIGHT_START_MINUTE || minute < DEFAULT_NIGHT_END_MINUTE;
  return from > to ? minute >= from || minute < to : minute >= from && minute < to;
}
