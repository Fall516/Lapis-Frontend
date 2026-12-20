export const DEFAULT_MEMORY_MAINTENANCE_START_HOUR = 3;
export const DEFAULT_MEMORY_MAINTENANCE_END_HOUR = 7;

export function normalizeMaintenanceHour(value: unknown, fallback: number): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? ((n % 24) + 24) % 24 : fallback;
}

export function beijingHour(now: number = Date.now()): number {
  return new Date(now + 8 * 60 * 60_000).getUTCHours();
}

export function beijingDayKey(now: number = Date.now()): string {
  return new Date(now + 8 * 60 * 60_000).toISOString().slice(0, 10);
}

/** start===end means a full-day window; overnight ranges such as 22→6 are supported. */
export function inMemoryMaintenanceWindow(
  now: number = Date.now(),
  startHour: unknown = DEFAULT_MEMORY_MAINTENANCE_START_HOUR,
  endHour: unknown = DEFAULT_MEMORY_MAINTENANCE_END_HOUR,
): boolean {
  const start = normalizeMaintenanceHour(startHour, DEFAULT_MEMORY_MAINTENANCE_START_HOUR);
  const end = normalizeMaintenanceHour(endHour, DEFAULT_MEMORY_MAINTENANCE_END_HOUR);
  if (start === end) return true;
  const hour = beijingHour(now);
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export function msUntilNextMaintenanceWindow(
  now: number = Date.now(),
  startHour: unknown = DEFAULT_MEMORY_MAINTENANCE_START_HOUR,
  endHour: unknown = DEFAULT_MEMORY_MAINTENANCE_END_HOUR,
): number {
  if (inMemoryMaintenanceWindow(now, startHour, endHour)) return 0;
  const start = normalizeMaintenanceHour(startHour, DEFAULT_MEMORY_MAINTENANCE_START_HOUR);
  const shifted = new Date(now + 8 * 60 * 60_000);
  const target = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), start, 0, 0, 0) - 8 * 60 * 60_000;
  return Math.max(1_000, (target <= now ? target + 24 * 60 * 60_000 : target) - now);
}
