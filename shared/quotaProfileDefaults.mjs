// Per-mode switch defaults. Only used when neither the mode profile nor the role's legacy scalar
// holds a saved value; never written back or migrated over a saved choice.
export const QUOTA_PROFILE_SWITCH_DEFAULTS = Object.freeze({
  normal: Object.freeze({ stickerMenuOff: false, smartHomeOff: false }),
  light: Object.freeze({ stickerMenuOff: true, smartHomeOff: true }),
  game: Object.freeze({ stickerMenuOff: false, smartHomeOff: true }),
});

export function quotaProfileSwitchDefaults(profile) {
  // Minimal starts from light's switches until the role saves its own.
  return QUOTA_PROFILE_SWITCH_DEFAULTS[profile === 'light' || profile === 'game' ? profile : profile === 'minimal' ? 'light' : 'normal'];
}
