import {
  isMintFrostDayWallpaper,
  isMintFrostNightWallpaper,
} from './themeAssets.ts';

export type ThemeRippleMode = 'day' | 'night';

export interface ThemeRippleAsset {
  image: string;
  mode: ThemeRippleMode;
}

const MINT_FROST_DAY_RIPPLE = '/theme-assets/korean-dot-day-v4.svg';
const MINT_FROST_NIGHT_RIPPLE = '/theme-assets/korean-dot-night-v5.svg';

function assetPath(source: string): string {
  const value = String(source || '').trim();
  if (!value) return '';
  try {
    return new URL(value, 'https://fall.local').pathname;
  } catch {
    return value.split(/[?#]/, 1)[0];
  }
}

/**
 * 只给「澄澜水镜」自带的昼夜壁纸增加同源水波层。用户后来上传的照片/底图保持原样，
 * 即使仍沿用本方案的冰玻璃配色，也不会被擅自加动画或多占一层合成面。
 */
export function resolveThemeRipple(source: string): ThemeRippleAsset | null {
  const path = assetPath(source);
  if (isMintFrostDayWallpaper(path)) return { image: MINT_FROST_DAY_RIPPLE, mode: 'day' };
  if (isMintFrostNightWallpaper(path)) return { image: MINT_FROST_NIGHT_RIPPLE, mode: 'night' };
  return null;
}
