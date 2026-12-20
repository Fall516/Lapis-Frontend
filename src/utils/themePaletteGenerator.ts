import {
  DislikeAnalyzer,
  Hct,
  TemperatureCache,
  TonalPalette,
  argbFromHex,
  hexFromArgb,
} from '@material/material-color-utilities';

/**
 * Material 3 HCT palette adapter for the app's existing semantic tokens.
 *
 * Role discipline:
 * - material is not color by default: frosted cards, app tiles, quota panels,
 *   composer surfaces and small glass controls stay neutral glass;
 *   an explicit opt-in may add only a restrained low-chroma tint;
 * - chat bubbles keep the same frosted material, but they are color roles of
 *   their own: the player bubble, role bubble and composer never share a fill;
 * - primary: top chrome, identity marks and the main call to action;
 * - emphasis: selected/committing actions such as send and the CTA end stop;
 * - decoration: the center seal, rings, icons, stars and quoted speech.
 *
 * Keeping these families separate is essential because `--color-accent` is a
 * legacy app-wide foreground token. In a three-color pastel scheme it uses the
 * decoration family's readable ink, while the actual primary remains visible
 * on structural fills instead of being crushed into a muddy text color.
 */

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));

function normalizeHex(value: string, fallback = '#7A6F9C'): string {
  const text = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    return `#${text.slice(1).split('').map((char) => char + char).join('')}`.toUpperCase();
  }
  return fallback;
}

function hexToRgb(value: string): Rgb {
  const hex = normalizeHex(value).slice(1);
  return {
    r: parseInt(hex.slice(0, 2), 16) / 255,
    g: parseInt(hex.slice(2, 4), 16) / 255,
    b: parseInt(hex.slice(4, 6), 16) / 255,
  };
}

function hexWithAlpha(value: string, alpha: number): string {
  const rgb = hexToRgb(value);
  return `rgba(${Math.round(rgb.r * 255)}, ${Math.round(rgb.g * 255)}, ${Math.round(rgb.b * 255)}, ${clamp(alpha)})`;
}

const srgbToLinear = (value: number) => value <= 0.04045
  ? value / 12.92
  : Math.pow((value + 0.055) / 1.055, 2.4);

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  return 0.2126 * srgbToLinear(rgb.r) + 0.7152 * srgbToLinear(rgb.g) + 0.0722 * srgbToLinear(rgb.b);
}

export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const materialHex = (argb: number) => hexFromArgb(argb).toUpperCase();
const tone = (palette: TonalPalette, value: number) => materialHex(palette.tone(value));
const hctFromHex = (value: string) => Hct.fromInt(argbFromHex(normalizeHex(value)));

function roleColor(seed: Hct, toneValue: number, hueOffset = 0, chromaScale = 0.7): string {
  return materialHex(Hct.from(seed.hue + hueOffset, Math.max(8, seed.chroma * chromaScale), toneValue).toInt());
}

function actionColor(seed: Hct, palette: TonalPalette, minTone: number, maxTone: number): string {
  return tone(palette, clamp(seed.tone, minTone, maxTone));
}

function glassTint(seed: Hct, toneValue: number, chromaMax = 32, chromaMin = 16, chromaScale = 0.5): string {
  // Glass keeps the existing alpha/blur pipeline, but its substrate must carry
  // enough chroma to remain visible after those alpha layers are composited.
  // The old 5..10 range disappeared almost completely in bubbles and space
  // cards; 16..32 stays soft while making the explicit opt-in unmistakable.
  const glassChroma = Math.min(chromaMax, Math.max(chromaMin, seed.chroma * chromaScale));
  return materialHex(Hct.from(seed.hue, glassChroma, toneValue).toInt());
}

function contrastColor(palette: TonalPalette, background: string, preferredTone: number, target = 4.5): string {
  const preferred = tone(palette, preferredTone);
  if (contrastRatio(preferred, background) >= target) return preferred;
  let best = preferred;
  let distance = Infinity;
  for (let candidateTone = 0; candidateTone <= 100; candidateTone += 1) {
    const candidate = tone(palette, candidateTone);
    if (contrastRatio(candidate, background) < target) continue;
    const nextDistance = Math.abs(candidateTone - preferredTone);
    if (nextDistance < distance) {
      best = candidate;
      distance = nextDistance;
    }
  }
  return best;
}

const SEMANTIC_SOLID_ROLES = [
  'rose-warm', 'lavender', 'mint', 'peach', 'sky', 'gold',
  'amber', 'maple', 'sage', 'rust', 'autumn',
] as const;

/**
 * Give legacy/manual palettes the same day-light/night-dark solid-button rule
 * as generated palettes without changing their foreground accent colors.
 */
export function normalizePaletteActionRoles(data: Record<string, any>): Record<string, any> {
  const normalizeMode = (source: unknown, night: boolean): Record<string, any> => {
    if (!source || typeof source !== 'object') return {};
    const colors = { ...(source as Record<string, any>) };
    const neutral = TonalPalette.fromHueAndChroma(260, 4);
    const minTone = night ? 34 : 82;
    const maxTone = night ? 46 : 90;
    const inkTone = night ? 96 : 16;
    const normalizeFill = (value: unknown): string | null => {
      if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim())) return null;
      const seed = hctFromHex(value);
      return actionColor(seed, TonalPalette.fromHct(seed), minTone, maxTone);
    };
    const setAction = (role: string, inkRole: string) => {
      const fill = normalizeFill(colors[role]);
      if (!fill) return;
      colors[role] = fill;
      colors[inkRole] = contrastColor(neutral, fill, inkTone);
    };

    setAction('send-btn', 'send-btn-ink');
    setAction('roam-cta', 'on-roam-cta');
    setAction('roam-cta-end', 'on-roam-cta-end');

    const accentFill = normalizeFill(colors['accent-fill'] ?? colors.accent);
    if (accentFill) {
      colors['accent-fill'] = accentFill;
      colors['accent-fill-ink'] = contrastColor(neutral, accentFill, inkTone);
    }
    for (const role of SEMANTIC_SOLID_ROLES) {
      const fill = normalizeFill(colors[`${role}-fill`] ?? colors[role]);
      if (!fill) continue;
      colors[`${role}-fill`] = fill;
      colors[`${role}-ink`] = contrastColor(neutral, fill, inkTone);
    }
    return colors;
  };

  return {
    ...data,
    themeColors: normalizeMode(data?.themeColors, false),
    themeColorsNight: normalizeMode(data?.themeColorsNight, true),
  };
}

function deriveEmphasis(primary: Hct): Hct {
  return Hct.from(primary.hue, Math.max(20, primary.chroma - 32, primary.chroma * 0.5), primary.tone);
}

function deriveDecoration(primary: Hct): Hct {
  return DislikeAnalyzer.fixIfDisliked(new TemperatureCache(primary).analogous(3, 6)[2]);
}

export const PALETTE_ROLE_OWNERSHIP = {
  surface: ['cream', 'cream-dark', 'subpage-bg', 'tavern-bg', 'chat-page-bg'],
  material: ['card-bg', 'tile-bg', 'dock-bg', 'modal-bg', 'chat-bottom-bg', 'theme-tab-bg', 'floating-surface', 'chat-drawer-bg', 'chat-input-bg', 'glass-bg'],
  primary: ['chat-top-bg', 'status-bar-bg', 'bar-top-bg', 'primary-display', 'roam-main', 'roam-cta', 'mint', 'sky'],
  emphasis: ['emphasis-display', 'send-btn', 'roam-cta-end', 'orb-inner-ring', 'gold', 'amber', 'peach', 'sage', 'userBg'],
  decoration: ['decoration-display', 'accent', 'accent-fill', 'accent-fill-ink', 'settings-main', 'nav-orb', 'orb-ring', 'star-decor', 'rose-warm', 'lavender', 'maple', 'rust', 'quoteText', 'assistantBg'],
} as const;

export const MATERIAL_PALETTE_GENERATOR_VERSION = 12;

export interface PaletteGenerationOptions {
  tintGlass?: boolean;
}

/** Generate a complete day/night scheme without changing wallpapers or icons. */
export function generatePaletteSchemeData(
  primaryHex: string,
  secondaryHex?: string,
  decorativeHex?: string,
  options: PaletteGenerationOptions = {},
): Record<string, any> {
  const tintGlass = options.tintGlass === true;
  const primarySeed = hctFromHex(primaryHex);
  const emphasisSeed = secondaryHex ? hctFromHex(secondaryHex) : deriveEmphasis(primarySeed);
  const decorationSeed = decorativeHex ? hctFromHex(decorativeHex) : deriveDecoration(primarySeed);

  const primary = TonalPalette.fromHct(primarySeed);
  const emphasis = TonalPalette.fromHct(emphasisSeed);
  const decoration = TonalPalette.fromHct(decorationSeed);
  // A fixed cool-neutral axis is deliberate. Deriving neutrals from a pastel lime
  // produced olive-beige by day and green-brown by night. The selected colors now
  // stay intact in semantic surfaces while base/elevated surfaces remain clean.
  const neutral = TonalPalette.fromHueAndChroma(260, 4);
  const neutralVariant = TonalPalette.fromHueAndChroma(260, 4);

  // Seed pickers express hue/chroma; applied background/display roles must also
  // obey the mode's luminance direction. Keeping a dark seed verbatim by day
  // and lifting it to tone 80 at night made the same palette visibly invert.
  // Foreground accents are derived separately below, so dark-mode text/icons
  // can remain readable without turning their containers into bright lamps.
  const dayPrimaryDisplay = actionColor(primarySeed, primary, 84, 92);
  const dayEmphasisDisplay = actionColor(emphasisSeed, emphasis, 84, 92);
  const dayDecorationDisplay = actionColor(decorationSeed, decoration, 84, 92);
  const nightPrimaryDisplay = actionColor(primarySeed, primary, 28, 42);
  const nightEmphasisDisplay = actionColor(emphasisSeed, emphasis, 28, 42);
  const nightDecorationDisplay = actionColor(decorationSeed, decoration, 28, 42);

  // Day: keep the user's hue/chroma intent visible while lifting background
  // roles into a daylight range. Readable foreground roles are derived separately.
  const dayPage = tone(neutral, 98);
  const daySurface = tone(neutral, 100);
  const daySurfaceLow = tone(neutralVariant, 96);
  const dayInk = contrastColor(neutral, dayPage, 20);
  const dayMuted = contrastColor(neutralVariant, dayPage, 40);
  const dayPrimaryInk = contrastColor(primary, daySurface, 42, 3);
  const dayEmphasisInk = contrastColor(emphasis, daySurface, 42, 3);
  const dayDecorInk = contrastColor(decoration, daySurface, 42, 3);
  // Legacy `accent` is used as foreground all over the app, while exact
  // `bg-accent` fills need a separate role. Day text no longer drops to the
  // overly heavy old tone 42; light solid fills receive their own dark ink.
  const dayAccentInk = decorativeHex ? tone(decoration, 50) : tone(primary, 50);
  const dayAccentFill = decorativeHex
    ? actionColor(decorationSeed, decoration, 82, 90)
    : actionColor(primarySeed, primary, 82, 90);
  // Day actions must read as airy pastel controls, including switches and the
  // settings save/apply buttons. Tone 70 still looked like a night control on
  // saturated purple seeds, so every solid day container now starts at 80+.
  const dayPrimaryAction = actionColor(primarySeed, primary, 82, 90);
  const dayEmphasisAction = actionColor(emphasisSeed, emphasis, 82, 90);
  const dayDecorationAction = actionColor(decorationSeed, decoration, 80, 90);
  const dayOnPrimary = contrastColor(neutral, dayPrimaryDisplay, 16);
  const dayOnEmphasis = contrastColor(neutral, dayEmphasisDisplay, 16);
  const dayOnDecoration = contrastColor(neutral, dayDecorationDisplay, 16);
  const dayOnPrimaryAction = contrastColor(neutral, dayPrimaryAction, 16);
  const dayOnEmphasisAction = contrastColor(neutral, dayEmphasisAction, 16);
  const dayOnDecorationAction = contrastColor(neutral, dayDecorationAction, 16);
  const dayOnAccentFill = contrastColor(neutral, dayAccentFill, 16);
  const dayDecorSoft = tone(decoration, 96);
  const dayGlassBorder = hexWithAlpha(dayInk, 0.12);
  const dayAmber = dayEmphasisInk;
  const dayMaple = tone(decoration, 64);
  const daySage = roleColor(emphasisSeed, 68, 18, 0.72);
  const dayRust = dayDecorInk;
  const dayAutumn = roleColor(emphasisSeed, 62, -12, 0.76);

  // Night: base/elevated surfaces and colored containers stay dark. Foreground
  // accent roles remain separately readable on those dark surfaces.
  const nightPage = tone(neutral, 6);
  const nightSurface = tone(neutral, 10);
  const nightSurfaceHigh = tone(neutralVariant, 16);
  const nightChrome = tone(neutral, 8);
  const nightChromeSoft = tone(neutralVariant, 14);
  const nightInk = contrastColor(neutral, nightPage, 92);
  const nightMuted = contrastColor(neutralVariant, nightPage, 72);
  const nightPrimaryInk = tone(primary, 80);
  const nightEmphasisInk = tone(emphasis, 80);
  const nightDecorInk = tone(decoration, 80);
  // Dark mode uses moderate action containers instead of putting pastel tone
  // 90+ directly onto every button. Foreground accent remains a calmer tone 70.
  const nightAccent = decorativeHex ? tone(decoration, 70) : tone(primary, 70);
  const nightAccentFill = decorativeHex ? tone(decoration, 38) : tone(primary, 38);
  // Night actions are true dark containers, not pastel lamps. Keep enough
  // chroma to recognize the palette and use near-white ink for readability.
  const nightPrimaryAction = actionColor(primarySeed, primary, 34, 46);
  const nightEmphasisAction = actionColor(emphasisSeed, emphasis, 34, 46);
  const nightDecorationAction = actionColor(decorationSeed, decoration, 34, 46);
  const nightOnPrimary = contrastColor(neutral, nightPrimaryDisplay, 96);
  const nightOnEmphasis = contrastColor(neutral, nightEmphasisDisplay, 96);
  const nightOnDecoration = contrastColor(neutral, nightDecorationDisplay, 96);
  const nightOnPrimaryAction = contrastColor(neutral, nightPrimaryAction, 96);
  const nightOnEmphasisAction = contrastColor(neutral, nightEmphasisAction, 96);
  const nightOnDecorationAction = contrastColor(neutral, nightDecorationAction, 96);
  const nightOnAccentFill = contrastColor(neutral, nightAccentFill, 96);
  const nightWhiteGlass = tone(neutral, 100);
  const nightGlassBorder = hexWithAlpha(nightInk, 0.16);
  const nightSage = roleColor(emphasisSeed, 62, 18, 0.72);
  const nightAutumn = roleColor(emphasisSeed, 60, -12, 0.76);

  // Neutral glass is the default. When tinting is explicitly enabled, every
  // ordinary frosted surface receives exactly one primary-owned substrate.
  // The chat composer belongs to this ordinary glass family; chat bubbles do
  // not. They keep separate player/role colors below while retaining the same
  // alpha, blur, highlight and shadow material pipeline.
  const dayUnifiedGlassTint = glassTint(primarySeed, 94);
  // A very dark, high-chroma substrate turns warm/lime seeds into brown/olive
  // mud once it is composited over the night wallpaper. Night glass is already
  // made dark by the wallpaper plus its own alpha; keep the substrate in a
  // clean mid-dark range and soften chroma instead of manufacturing soot.
  // It remains far darker than the day tone 94 and still carries the chosen hue.
  const nightUnifiedGlassTint = glassTint(primarySeed, 44, 20, 10, 0.35);
  const dayPrimaryGlass = tintGlass ? dayUnifiedGlassTint : daySurface;
  const dayEmphasisGlass = tintGlass ? dayUnifiedGlassTint : daySurface;
  const dayDecorationGlass = tintGlass ? dayUnifiedGlassTint : daySurface;
  const nightPrimaryGlass = tintGlass ? nightUnifiedGlassTint : nightSurfaceHigh;
  const nightEmphasisGlass = tintGlass ? nightUnifiedGlassTint : nightSurfaceHigh;
  const nightDecorationGlass = tintGlass ? nightUnifiedGlassTint : nightSurfaceHigh;
  const nightDecorationLightGlass = tintGlass ? nightUnifiedGlassTint : nightWhiteGlass;
  // Player = emphasis family; role = decoration family. These are deliberately
  // independent of tintGlass so enabling "glass follows palette" can never
  // collapse either bubble into the composer/global glass color. Different
  // tones also keep the three fills distinct when users pick identical seeds.
  const dayUserBubble = glassTint(emphasisSeed, 88, 36);
  const dayAssistantBubble = glassTint(decorationSeed, 84, 36);
  const nightUserBubble = glassTint(emphasisSeed, 30, 36);
  const nightAssistantBubble = glassTint(decorationSeed, 24, 36);
  const dayUserText = dayInk;
  const nightUserText = nightInk;
  const dayQuote = dayAccentInk;
  const nightQuote = nightAccent;

  return {
    themeColors: {
      cream: dayPage, 'cream-dark': daySurfaceLow, 'subpage-bg': dayPage, 'tavern-bg': dayPage,
      'card-bg': dayPrimaryGlass, 'tile-bg': dayDecorationGlass, 'tile-border': dayGlassBorder, 'tile-label': dayMuted,
      'dock-bg': dayEmphasisGlass, 'dock-border': dayGlassBorder,
      'modal-bg': dayPrimaryGlass, 'modal-border': dayGlassBorder,
      'chat-page-bg': dayPage, 'chat-top-bg': dayPrimaryDisplay, 'chat-bottom-bg': dayEmphasisGlass,
      'chat-drawer-bg': dayPrimaryGlass, 'chat-input-bg': dayEmphasisGlass, 'status-bar-bg': dayPrimaryDisplay,
      'bar-top-bg': dayPrimaryDisplay, 'theme-tab-bg': dayDecorationGlass,
      'primary-display': dayPrimaryDisplay, 'emphasis-display': dayEmphasisDisplay, 'decoration-display': dayDecorationDisplay,
      'on-primary': dayOnPrimary, 'on-emphasis': dayOnEmphasis, 'on-decoration': dayOnDecoration,
      'floating-surface': dayDecorationGlass, 'floating-action': dayAccentInk,
      'roam-main': dayPrimaryInk, 'settings-main': dayAccentInk, 'send-btn': dayEmphasisAction, 'send-btn-ink': dayOnEmphasisAction,
      'nav-orb': dayDecorationAction, 'orb-ring': dayDecorInk, 'orb-inner-ring': dayEmphasisInk,
      'roam-cta': dayPrimaryAction, 'roam-cta-end': dayEmphasisAction, 'on-roam-cta': dayOnPrimaryAction, 'star-decor': dayDecorInk,
      'focus-ring': dayAccentInk, 'glass-bg': dayPrimaryGlass, 'glass-border': dayGlassBorder,
      'surface-shadow': hexWithAlpha('#000000', 0.12), 'frost-highlight': hexWithAlpha(daySurface, 0.72),
      'ambient-a': hexWithAlpha(dayPrimaryDisplay, 0.055), 'ambient-b': hexWithAlpha(dayEmphasisDisplay, 0.05), 'ambient-c': hexWithAlpha(dayDecorationDisplay, 0.055),
      brown: dayInk, 'brown-light': dayMuted, 'text-bright': dayInk,
      accent: dayAccentInk, 'accent-fill': dayAccentFill, 'accent-fill-ink': dayOnAccentFill, 'accent-dim': contrastColor(decoration, daySurface, 32, 4.5),
      'rose-warm': dayDecorInk, 'rose-warm-fill': dayAccentFill, 'rose-warm-ink': dayOnAccentFill, 'rose-deep': dayDecorInk,
      lavender: dayDecorInk, 'lavender-fill': dayDecorationAction, 'lavender-ink': dayOnDecorationAction, 'lavender-light': dayDecorSoft,
      mint: dayPrimaryInk, 'mint-fill': dayPrimaryAction, 'mint-ink': dayOnPrimaryAction,
      peach: dayEmphasisInk, 'peach-fill': dayEmphasisAction, 'peach-ink': dayOnEmphasisAction,
      sky: dayPrimaryInk, 'sky-fill': dayPrimaryAction, 'sky-ink': dayOnPrimaryAction,
      gold: dayEmphasisInk, 'gold-fill': dayEmphasisAction, 'gold-ink': dayOnEmphasisAction, 'gold-light': tone(emphasis, 94),
      amber: dayAmber, 'amber-fill': dayEmphasisAction, 'amber-ink': dayOnEmphasisAction,
      maple: dayMaple, 'maple-fill': dayDecorationAction, 'maple-ink': dayOnDecorationAction,
      sage: daySage, 'sage-fill': dayEmphasisAction, 'sage-ink': dayOnEmphasisAction,
      rust: dayRust, 'rust-fill': dayDecorationAction, 'rust-ink': dayOnDecorationAction,
      autumn: dayAutumn, 'autumn-fill': dayEmphasisAction, 'autumn-ink': dayOnEmphasisAction, 'warm-gray': tone(neutralVariant, 56),
    },
    textColors: { 'page-title': dayInk },
    bubbleColors: {
      userBg: dayUserBubble, userText: dayUserText,
      assistantBg: dayAssistantBubble, assistantText: dayInk,
      actionText: dayMuted, quoteText: dayQuote,
      userBorder: dayGlassBorder, assistantBorder: dayGlassBorder,
    },
    themeColorsNight: {
      cream: nightPage, 'cream-dark': nightSurface, 'subpage-bg': nightPage, 'tavern-bg': nightPage,
      'card-bg': tintGlass ? nightPrimaryGlass : nightSurface, 'tile-bg': nightDecorationLightGlass, 'tile-border': nightGlassBorder, 'tile-label': nightMuted,
      'dock-bg': nightEmphasisGlass, 'dock-border': nightGlassBorder,
      'modal-bg': nightPrimaryGlass, 'modal-border': nightGlassBorder,
      'chat-page-bg': nightPage, 'chat-top-bg': nightChrome, 'chat-bottom-bg': tintGlass ? nightEmphasisGlass : nightChromeSoft,
      'chat-drawer-bg': nightPrimaryGlass, 'chat-input-bg': nightEmphasisGlass, 'status-bar-bg': nightChrome,
      'bar-top-bg': nightChrome, 'theme-tab-bg': nightDecorationGlass,
      'primary-display': nightPrimaryDisplay, 'emphasis-display': nightEmphasisDisplay, 'decoration-display': nightDecorationDisplay,
      'on-primary': nightOnPrimary, 'on-emphasis': nightOnEmphasis, 'on-decoration': nightOnDecoration,
      'floating-surface': nightDecorationLightGlass, 'floating-action': nightAccent,
      'roam-main': nightPrimaryAction, 'settings-main': nightAccent, 'send-btn': nightEmphasisAction, 'send-btn-ink': nightOnEmphasisAction,
      'nav-orb': nightDecorationAction, 'orb-ring': nightAccent, 'orb-inner-ring': nightEmphasisAction,
      'roam-cta': nightPrimaryAction, 'roam-cta-end': nightEmphasisAction, 'on-roam-cta': nightOnPrimaryAction, 'star-decor': nightDecorInk,
      'focus-ring': nightAccent, 'glass-bg': tintGlass ? nightPrimaryGlass : nightSurface, 'glass-border': nightGlassBorder,
      'surface-shadow': hexWithAlpha('#000000', 0.4), 'frost-highlight': hexWithAlpha(tone(neutral, 92), 0.22),
      'ambient-a': hexWithAlpha(nightPrimaryDisplay, 0.065), 'ambient-b': hexWithAlpha(nightEmphasisDisplay, 0.05), 'ambient-c': hexWithAlpha(nightDecorationDisplay, 0.06),
      brown: nightInk, 'brown-light': nightMuted, 'text-bright': nightInk,
      accent: nightAccent, 'accent-fill': nightAccentFill, 'accent-fill-ink': nightOnAccentFill, 'accent-dim': nightAccent,
      'rose-warm': nightDecorInk, 'rose-warm-fill': nightAccentFill, 'rose-warm-ink': nightOnAccentFill, 'rose-deep': nightAccent,
      lavender: nightDecorInk, 'lavender-fill': nightDecorationAction, 'lavender-ink': nightOnDecorationAction, 'lavender-light': tone(decoration, 34),
      mint: nightPrimaryInk, 'mint-fill': nightPrimaryAction, 'mint-ink': nightOnPrimaryAction,
      peach: nightEmphasisInk, 'peach-fill': nightEmphasisAction, 'peach-ink': nightOnEmphasisAction,
      sky: nightPrimaryInk, 'sky-fill': nightPrimaryAction, 'sky-ink': nightOnPrimaryAction,
      gold: nightEmphasisInk, 'gold-fill': nightEmphasisAction, 'gold-ink': nightOnEmphasisAction, 'gold-light': tone(emphasis, 38),
      amber: nightEmphasisInk, 'amber-fill': nightEmphasisAction, 'amber-ink': nightOnEmphasisAction,
      maple: nightDecorInk, 'maple-fill': nightDecorationAction, 'maple-ink': nightOnDecorationAction,
      sage: nightSage, 'sage-fill': nightEmphasisAction, 'sage-ink': nightOnEmphasisAction,
      rust: nightDecorInk, 'rust-fill': nightAccentFill, 'rust-ink': nightOnAccentFill,
      autumn: nightAutumn, 'autumn-fill': nightEmphasisAction, 'autumn-ink': nightOnEmphasisAction, 'warm-gray': tone(neutralVariant, 70),
    },
    textColorsNight: { 'page-title': nightInk },
    bubbleColorsNight: {
      userBg: nightUserBubble, userText: nightUserText,
      assistantBg: nightAssistantBubble, assistantText: nightInk,
      actionText: nightMuted, quoteText: nightQuote,
      userBorder: nightGlassBorder, assistantBorder: nightGlassBorder,
    },
    cardBorderColorDay: dayGlassBorder,
    cardBorderColorNight: nightGlassBorder,
  };
}

function hueWord(hue: number): string {
  if (hue < 15 || hue >= 345) return '绯红';
  if (hue < 45) return '暖杏';
  if (hue < 75) return '琥珀';
  if (hue < 105) return '柠檬';
  if (hue < 145) return '青芽';
  if (hue < 190) return '青瓷';
  if (hue < 225) return '湖蓝';
  if (hue < 255) return '雾蓝';
  if (hue < 285) return '鸢尾';
  if (hue < 325) return '暮紫';
  return '玫瑰';
}

/** A short editable suggestion; the user can replace it before saving. */
export function suggestPaletteName(primaryHex: string, secondaryHex?: string, decorativeHex?: string): string {
  const first = hctFromHex(primaryHex);
  const firstName = hueWord(first.hue);
  if (decorativeHex) {
    const second = hctFromHex(secondaryHex || primaryHex);
    const decoration = hctFromHex(decorativeHex);
    return `${firstName} × ${hueWord(second.hue)} · ${hueWord(decoration.hue)}`;
  }
  if (secondaryHex) {
    const second = hctFromHex(secondaryHex);
    return `${firstName} × ${hueWord(second.hue)}`;
  }
  const atmosphere = first.tone < 38 ? '夜航' : first.tone > 78 ? '晨雾' : '柔光';
  return `${firstName}${atmosphere}`;
}
