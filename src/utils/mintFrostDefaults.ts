import { KOREAN_DOT_SCHEME_DATA } from './koreanDotTheme.ts';

export const MINT_FROST_SCHEME_DATA: Record<string, any> = KOREAN_DOT_SCHEME_DATA;

export function upgradeChenglanNightPaletteV2(state: Record<string, any>): Record<string, any> {
  return state;
}

export function upgradeChenglanNightPaletteV3(state: Record<string, any>): Record<string, any> {
  return state;
}

export const MINT_FROST_IMAGE_FIELDS = [
  'chatBackground', 'pageBackgrounds', 'cardBackgrounds', 'topBarBackground',
  'bottomBarBackground', 'chatTopBarImg', 'chatBottomBarImg', 'imagesNight',
] as const;

export function cloneMintFrostDefaultState(): Record<string, any> {
  return JSON.parse(JSON.stringify(KOREAN_DOT_SCHEME_DATA));
}

export function cloneMintFrostColorOnlyState(): Record<string, any> {
  const next = cloneMintFrostDefaultState();
  for (const field of MINT_FROST_IMAGE_FIELDS) delete next[field];
  return next;
}
