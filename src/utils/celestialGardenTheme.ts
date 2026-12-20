/**
 * 「月相花庭」完整主题。
 * 用户提供的同构昼夜长图承担纸张、珍珠、花枝、月相与星轨；界面配色只取图中
 * 月白 / 石墨蓝 / 旧金三组颜色，让磨砂组件融进画面而不额外盖一层滤镜。
 */

export const CELESTIAL_GARDEN_DAY_WALLPAPER = '/theme-assets/korean-dot-day-v4.svg';
export const CELESTIAL_GARDEN_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

export const CELESTIAL_GARDEN_SCHEME_DATA: Record<string, any> = {
  themeSkin: 'celestial',
  themeColors: {
    cream: '#EEEAE2', 'cream-dark': '#E3DED3', 'subpage-bg': '#EEEAE2', 'tavern-bg': '#EEEAE2',
    'card-bg': '#F7F4ED', 'tile-bg': '#F7F4ED', 'tile-border': '#D8D0C0', 'tile-label': '#686976',
    'dock-bg': '#F2EEE6', 'dock-border': '#D6CDBE', 'modal-bg': '#F4F0E8', 'modal-border': '#CFC4B1',
    'chat-page-bg': '#EEEAE2', 'chat-top-bg': '#E3DED3', 'chat-bottom-bg': '#F3EFE7',
    'chat-drawer-bg': '#EDE8DF', 'chat-input-bg': '#F8F5EF', 'status-bar-bg': '#E3DED3',
    'bar-top-bg': '#E3DED3', 'theme-tab-bg': '#E7E1D7', 'floating-action': '#52566D',
    'roam-main': '#52566D', 'settings-main': '#52566D', 'send-btn': '#3F435B', 'nav-orb': '#ECE7DE',
    'orb-ring': '#A68E62', 'orb-inner-ring': '#7B6A4E', 'roam-cta': '#555A74',
    'star-decor': '#A68E62', brown: '#393A45', 'brown-light': '#696A75', 'text-bright': '#2F303A',
    accent: '#575B73', 'accent-dim': '#3F435B',
    'rose-warm': '#9A8585', 'rose-deep': '#756365', lavender: '#858298', 'lavender-light': '#DDD9E1',
    mint: '#7E918B', peach: '#B4957C', sky: '#7F8D9C', gold: '#A68E62', 'gold-light': '#E4D8C2',
    amber: '#A88655', maple: '#8B756B', sage: '#858E80', rust: '#8D6758', autumn: '#957A68', 'warm-gray': '#95908A',
  },
  textColors: { 'page-title': '#393A45' },
  bubbleColors: {
    userBg: '#E2DDD7', userText: '#34353F', userBorder: 'rgba(255, 255, 255, 0.58)',
    assistantBg: '#F7F4ED', assistantText: '#34353F', assistantBorder: 'rgba(168, 144, 100, 0.26)',
  },
  themeColorsNight: {
    cream: '#111114', 'cream-dark': '#0B0B0E', 'subpage-bg': '#121217', 'tavern-bg': '#121217',
    'card-bg': '#1D1D27', 'tile-bg': '#222232', 'tile-border': '#454352', 'tile-label': '#CAC5D0',
    'dock-bg': '#0E0E13', 'dock-border': '#3F3C49', 'modal-bg': '#191921', 'modal-border': '#4B4752',
    'chat-page-bg': '#111114', 'chat-top-bg': '#0B0B0E', 'chat-bottom-bg': '#181820',
    'chat-drawer-bg': '#141419', 'chat-input-bg': '#242430', 'status-bar-bg': '#0B0B0E',
    'bar-top-bg': '#0B0B0E', 'theme-tab-bg': '#1D1D27', 'floating-action': '#C1A777',
    'roam-main': '#C5AE83', 'settings-main': '#C5AE83', 'send-btn': '#AE9466', 'nav-orb': '#222232',
    'orb-ring': '#D8C6A2', 'orb-inner-ring': '#B79B6B', 'roam-cta': '#CFB783',
    'star-decor': '#E2D4B7', brown: '#E8E3E7', 'brown-light': '#B0A9B3', 'text-bright': '#F4F0F1',
    accent: '#C5AE83', 'accent-dim': '#9D855D',
    'rose-warm': '#B69B9D', 'rose-deep': '#8F747A', lavender: '#A7A1BC', 'lavender-light': '#373544',
    mint: '#98AAA4', peach: '#C5A187', sky: '#98A4B5', gold: '#C5AE83', 'gold-light': '#4B4438',
    amber: '#BE9C68', maple: '#A18479', sage: '#9AA394', rust: '#A97967', autumn: '#AA8C79', 'warm-gray': '#AAA4A2',
  },
  textColorsNight: { 'page-title': '#E8E3E7' },
  bubbleColorsNight: {
    userBg: '#2B2A38', userText: '#F1EDF1', userBorder: 'rgba(216, 198, 162, 0.28)',
    assistantBg: '#1D1D27', assistantText: '#E8E3E7', assistantBorder: 'rgba(203, 194, 207, 0.22)',
  },
  cardBorderColorDay: 'rgba(137, 119, 86, 0.3)',
  cardBorderColorNight: 'rgba(207, 183, 131, 0.3)',
  cardBorderWidth: 1,
  cardOpacity: 0.62, cardBgOpacity: 0.27, tileOpacity: 0.64, tileLabelOpacity: 0.96, dockOpacity: 0.62,
  bubbleAlpha: 0.5, barAlpha: 0.56, chatInputAlpha: 0.48,
  bubbleBlurPx: 14, barBlurPx: 19, chatInputBlurPx: 15, tileBlurPx: 17, cardBlurPx: 19,
  spaceCardMixPct: 0.48, spaceCardBlurPx: null,
  spaceBgBlurHomePx: 7, spaceBgBlurDetailPx: 22,
  bubbleShadowStrength: 0.72, cardShadowStrength: 0.72,
  watermarkDayOpacity: 0.22, watermarkNightOpacity: 0.16,
  imageBlurDay: {}, imageBlurNight: {}, pageBgOpacity: 1,
  chatBackground: CELESTIAL_GARDEN_DAY_WALLPAPER,
  pageBackgrounds: {
    'page-bg-home': CELESTIAL_GARDEN_DAY_WALLPAPER,
    'page-bg-space': CELESTIAL_GARDEN_DAY_WALLPAPER,
    'page-bg-roaming': CELESTIAL_GARDEN_DAY_WALLPAPER,
    'page-bg-settings': CELESTIAL_GARDEN_DAY_WALLPAPER,
  },
  cardBackgrounds: {}, topBarBackground: '', bottomBarBackground: '',
  imagesNight: {
    'chat-bg': CELESTIAL_GARDEN_NIGHT_WALLPAPER,
    'page-bg-home': CELESTIAL_GARDEN_NIGHT_WALLPAPER,
    'page-bg-space': CELESTIAL_GARDEN_NIGHT_WALLPAPER,
    'page-bg-roaming': CELESTIAL_GARDEN_NIGHT_WALLPAPER,
    'page-bg-settings': CELESTIAL_GARDEN_NIGHT_WALLPAPER,
  },
  chatTopBarImg: '', chatTopBarOpacity: 1, chatBottomBarImg: '', chatBottomBarOpacity: 1,
};
