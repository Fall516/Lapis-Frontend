// 八二五用户定稿：昼夜使用同一幅清透圆形水纹构图，只做确定性裁边与高清化，不重绘。
// active 文件统一为 1536×3328 的手机壁纸比例；所有旧内置路径继续留档并迁移到新正本。
export const MINT_FROST_DAY_WALLPAPER = '/theme-assets/korean-dot-day-v4.svg';
export const MINT_FROST_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

// v1 与 v2 画面完全相同；v2 只用于绕开手机端已经缓存的旧夜景文件。
export const PREVIOUS_CHENGLAN_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

export const PREVIOUS_MINT_FROST_DAY_WALLPAPER = '/theme-assets/korean-dot-day-v4.svg';
export const PREVIOUS_MINT_FROST_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

export const ORIGINAL_MINT_FROST_DAY_WALLPAPER = '/theme-assets/korean-dot-day-v4.svg';
export const ORIGINAL_MINT_FROST_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

export const ARCHIVED_MINT_FROST_HD_DAY_WALLPAPER = '/theme-assets/korean-dot-day-v4.svg';
export const ARCHIVED_MINT_FROST_HD_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

export const LEGACY_MINT_FROST_DAY_WALLPAPER = '/theme-assets/korean-dot-day-v4.svg';
export const LEGACY_MINT_FROST_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

/**
 * 内置主题路径升级表。澄澜水镜升级到用户定稿的昼夜高清手机壁纸；像素农场保持同画面轻量版；
 * 极地记录换成原创极地测绘档案构图。这里只升级精确命中的
 * 内置路径，data URL、用户上传图和其它自定义主题图片一律原样保留。
 */
const BUILT_IN_THEME_WALLPAPER_UPGRADES = new Map<unknown, string>([
  [PREVIOUS_CHENGLAN_NIGHT_WALLPAPER, MINT_FROST_NIGHT_WALLPAPER],
  [PREVIOUS_MINT_FROST_DAY_WALLPAPER, MINT_FROST_DAY_WALLPAPER],
  [PREVIOUS_MINT_FROST_NIGHT_WALLPAPER, MINT_FROST_NIGHT_WALLPAPER],
  [ARCHIVED_MINT_FROST_HD_DAY_WALLPAPER, MINT_FROST_DAY_WALLPAPER],
  [ARCHIVED_MINT_FROST_HD_NIGHT_WALLPAPER, MINT_FROST_NIGHT_WALLPAPER],
  [ORIGINAL_MINT_FROST_DAY_WALLPAPER, MINT_FROST_DAY_WALLPAPER],
  [ORIGINAL_MINT_FROST_NIGHT_WALLPAPER, MINT_FROST_NIGHT_WALLPAPER],
  [LEGACY_MINT_FROST_DAY_WALLPAPER, MINT_FROST_DAY_WALLPAPER],
  [LEGACY_MINT_FROST_NIGHT_WALLPAPER, MINT_FROST_NIGHT_WALLPAPER],
  ['/theme-assets/korean-dot-day-v4.svg', '/theme-assets/korean-dot-day-v4.svg'],
  ['/theme-assets/korean-dot-night-v5.svg', '/theme-assets/korean-dot-night-v5.svg'],
  ['/theme-assets/korean-dot-day-v4.svg', '/theme-assets/korean-dot-day-v4.svg'],
  ['/theme-assets/korean-dot-night-v5.svg', '/theme-assets/korean-dot-night-v5.svg'],
  ['/theme-assets/korean-dot-day-v4.svg', '/theme-assets/korean-dot-day-v4.svg'],
  ['/theme-assets/korean-dot-night-v5.svg', '/theme-assets/korean-dot-night-v5.svg'],
  ['/theme-assets/korean-dot-day-v4.svg', '/theme-assets/korean-dot-day-v4.svg'],
  ['/theme-assets/korean-dot-night-v5.svg', '/theme-assets/korean-dot-night-v5.svg'],
  ['/theme-assets/korean-dot-day-v4.svg', '/theme-assets/korean-dot-day-v4.svg'],
  ['/theme-assets/korean-dot-night-v5.svg', '/theme-assets/korean-dot-night-v5.svg'],
  ['/theme-assets/korean-dot-night-v5.svg', '/theme-assets/korean-dot-night-v5.svg'],
  ['/theme-assets/polar-record-day-v19.webp', '/theme-assets/polar-record-day-v19.webp'],
  ['/theme-assets/polar-record-night-v19.webp', '/theme-assets/polar-record-night-v19.webp'],
  ['/theme-assets/polar-record-day-v19.webp', '/theme-assets/polar-record-day-v19.webp'],
  ['/theme-assets/polar-record-night-v19.webp', '/theme-assets/polar-record-night-v19.webp'],
  ['/theme-assets/polar-record-day-v19.webp', '/theme-assets/polar-record-day-v19.webp'],
  ['/theme-assets/polar-record-night-v19.webp', '/theme-assets/polar-record-night-v19.webp'],
  ['/theme-assets/polar-record-day-v19.webp', '/theme-assets/polar-record-day-v19.webp'],
  ['/theme-assets/polar-record-night-v19.webp', '/theme-assets/polar-record-night-v19.webp'],
  ['/theme-assets/polar-record-day-v19.webp', '/theme-assets/polar-record-day-v19.webp'],
  ['/theme-assets/polar-record-night-v19.webp', '/theme-assets/polar-record-night-v19.webp'],
]);

export function upgradeBuiltInThemeWallpaper(value: unknown): unknown {
  return BUILT_IN_THEME_WALLPAPER_UPGRADES.get(value) ?? value;
}

/** The dot pattern is already quiet enough for cards. Blurring its phone-size
 * circles would erase the wallpaper on Space and inherited detail pages. */
export function isKoreanDotWallpaper(value: unknown): boolean {
  const image = upgradeBuiltInThemeWallpaper(value);
  return image === '/theme-assets/korean-dot-day-v4.svg'
    || image === '/theme-assets/korean-dot-night-v5.svg';
}

export function isMintFrostDayWallpaper(path: string): boolean {
  return path === MINT_FROST_DAY_WALLPAPER
    || path === PREVIOUS_MINT_FROST_DAY_WALLPAPER
    || path === ORIGINAL_MINT_FROST_DAY_WALLPAPER
    || path === ARCHIVED_MINT_FROST_HD_DAY_WALLPAPER
    || path === LEGACY_MINT_FROST_DAY_WALLPAPER;
}

export function isMintFrostNightWallpaper(path: string): boolean {
  return path === MINT_FROST_NIGHT_WALLPAPER
    || path === PREVIOUS_CHENGLAN_NIGHT_WALLPAPER
    || path === PREVIOUS_MINT_FROST_NIGHT_WALLPAPER
    || path === ORIGINAL_MINT_FROST_NIGHT_WALLPAPER
    || path === ARCHIVED_MINT_FROST_HD_NIGHT_WALLPAPER
    || path === LEGACY_MINT_FROST_NIGHT_WALLPAPER;
}
