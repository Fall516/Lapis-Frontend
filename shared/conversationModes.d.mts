export const ROTATION_PROFILE_NAMES: readonly ['normal', 'light', 'game', 'minimal'];
export type RotationProfileName = typeof ROTATION_PROFILE_NAMES[number];
export const REQUIRED_ROTATION_PROFILE_NAMES: readonly ['normal', 'light', 'game'];
export type RequiredRotationProfileName = typeof REQUIRED_ROTATION_PROFILE_NAMES[number];
export function isRotationProfileName(value: unknown): value is RotationProfileName;
export function normalizeRotationProfileName(value: unknown): RotationProfileName;

export const QUOTA_MODES: readonly ['normal', 'light', 'minimal'];
export type QuotaMode = typeof QUOTA_MODES[number];
export function isQuotaMode(value: unknown): value is QuotaMode;
export function knownQuotaModeOr<T>(value: unknown, fallback: T): QuotaMode | T;
export function normalizeQuotaMode(value: unknown): QuotaMode;
