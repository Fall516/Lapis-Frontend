import type { RotationProfileName } from './conversationModes.mjs';
export type QuotaProfileName = RotationProfileName;
export interface QuotaProfileSwitchDefaults { readonly stickerMenuOff: boolean; readonly smartHomeOff: boolean }
export const QUOTA_PROFILE_SWITCH_DEFAULTS: Readonly<Record<QuotaProfileName, QuotaProfileSwitchDefaults>>;
export function quotaProfileSwitchDefaults(profile?: unknown): QuotaProfileSwitchDefaults;
