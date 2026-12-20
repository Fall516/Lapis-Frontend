/** Profile names and quota modes must be checked through this module; inline copies of either list drift apart. */
export const ROTATION_PROFILE_NAMES = ['normal', 'light', 'game', 'minimal'];

/** Profiles every role keeps; 'minimal' exists only after the role first enables it. */
export const REQUIRED_ROTATION_PROFILE_NAMES = ['normal', 'light', 'game'];

export function isRotationProfileName(value) {
  return ROTATION_PROFILE_NAMES.includes(value);
}

export function normalizeRotationProfileName(value) {
  return isRotationProfileName(value) ? value : 'normal';
}

export const QUOTA_MODES = ['normal', 'light', 'minimal'];

export function isQuotaMode(value) {
  return QUOTA_MODES.includes(value);
}

export function knownQuotaModeOr(value, fallback) {
  return isQuotaMode(value) ? value : fallback;
}

export function normalizeQuotaMode(value) {
  return knownQuotaModeOr(value, 'normal');
}
