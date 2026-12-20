/** One scheme, with the same visual hierarchy in both periods. */
const DAY = {
  canvas: '#F6F2E9', rail: '#F0EBE1', panel: '#FCF9F2', field: '#F9F5EC',
  inset: '#EAE4D9', line: '#8B8478', outline: '#B2A99A',
  ink: '#25231F', muted: '#625B51', accent: '#554838', action: '#27231E',
  actionInk: '#FFF9EE', star: '#887455', user: '#EAE2D3', shadow: '#302820',
} as const;
const NIGHT = {
  canvas: '#0C0C0C', rail: '#111111', panel: '#151515', field: '#171717',
  inset: '#222222', line: '#B5B2AC', outline: '#77736F',
  ink: '#F2EFE9', muted: '#B7B0A5', accent: '#E2D2B9', action: '#EAE2D3',
  actionInk: '#151310', star: '#E9D6B5', user: '#242220', shadow: '#000000',
} as const;

function colors(p: { [K in keyof typeof DAY]: string }) {
  return {
    cream: p.canvas, 'cream-dark': p.rail, 'subpage-bg': p.canvas, 'tavern-bg': p.canvas,
    'card-bg': p.panel, 'tile-bg': p.panel, 'tile-border': p.outline, 'tile-label': p.ink,
    'dock-bg': p.rail, 'dock-border': p.line, 'modal-bg': p.panel, 'modal-border': p.line,
    'chat-page-bg': p.canvas, 'chat-top-bg': p.rail, 'chat-bottom-bg': p.rail,
    'chat-drawer-bg': p.rail, 'chat-input-bg': p.field, 'status-bar-bg': p.rail,
    'bar-top-bg': p.rail, 'theme-tab-bg': p.inset,
    brown: p.ink, 'brown-light': p.muted, 'text-bright': p.ink,
    accent: p.accent, 'accent-dim': p.muted, 'accent-fill': p.action, 'accent-fill-ink': p.actionInk,
    'floating-action': p.accent, 'floating-surface': p.inset, 'roam-main': p.accent,
    'settings-main': p.accent, 'roam-cta': p.accent, 'send-btn': p.action, 'send-btn-ink': p.actionInk,
    'nav-orb': p.panel, 'orb-ring': p.line, 'orb-inner-ring': p.outline,
    'glass-bg': p.panel, 'glass-border': p.outline, 'frost-highlight': p.outline,
    'surface-shadow': p.shadow, 'focus-ring': p.accent, 'star-decor': p.star, 'warm-gray': p.muted,
  };
}

function bubbles(p: { [K in keyof typeof DAY]: string }) {
  return {
    userBg: p.user, userText: p.ink, userBorder: p.outline,
    assistantBg: p.panel, assistantText: p.ink, assistantBorder: p.outline,
    actionText: p.muted, quoteText: p.accent,
  };
}

export const STARLINE_SCHEME_DATA = {
  themeSkin: 'starline',
  themeColors: colors(DAY),
  themeColorsNight: colors(NIGHT),
  textColors: { 'page-title': DAY.ink },
  textColorsNight: { 'page-title': NIGHT.ink },
  bubbleColors: bubbles(DAY),
  bubbleColorsNight: bubbles(NIGHT),
  cardBorderWidth: 1,
  cardBorderColorDay: DAY.outline,
  cardBorderColorNight: NIGHT.outline,
  cardOpacity: 0.85,
  tileOpacity: 0.82,
  dockOpacity: 0.85,
  bubbleAlpha: 0.78,
  barAlpha: 0.88,
  chatInputAlpha: 0.86,
  bubbleShadowStrength: 0.12,
  cardShadowStrength: 0.12,
  watermarkDayOpacity: 0,
  watermarkNightOpacity: 0,
};
