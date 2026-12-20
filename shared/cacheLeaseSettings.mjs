// Settings control data only; never prompt content or a reason to call a model.
export const DEFAULT_CACHE_HEARTBEAT_MAX_HOURS = 4;
// New-device initial values (all modes) before any explicit save; the bridge CAS record still wins.
// The 4-hour constant above stays the fill for legacy policies/requests that never declared a duration.
export const NEW_DEVICE_CACHE_HEARTBEAT_MINS = 52;
export const NEW_DEVICE_CACHE_HEARTBEAT_MAX_HOURS = 9;

export function normalizeCacheHeartbeatMaxHours(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value : DEFAULT_CACHE_HEARTBEAT_MAX_HOURS;
}
