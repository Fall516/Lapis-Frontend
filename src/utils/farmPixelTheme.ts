// 五〇三〇批：内置主题「像素农场」——第四套完整方案（任务板N15，用户12:04点名：星露谷物语
// 风格、像素田园农场风致敬；原创绘制，禁直接扒游戏素材）。与极地记录（1220/4750）同一条
// themeSkin 管线加第三席 'farm'：底栏农具图标+空间功能图标农场说法映射+昼夜氛围层
// （昼=飘絮落瓣、夜=萤火虫）都吃这个开关；其余方案「缺键写默认」自动洗回 'default'，切走零残影。
// ⚠️命名避雷：二〇二批下线的旧像素皮肤墓碑正则 /pixel-life|像素日常/ 仍在 SettingsPage 扫方案，
// 本方案 id/名字（builtin-farm-pixel-v1/像素农场）刻意避开命中——契约随批自证。
// 五八四二批重绘壁纸「昼夜成对同故事」：不再把一张写实农场全景直接塞进背景，而用原创的
// 星露谷式像素农耕生活元素（作物、工具、花草、钓鱼浮标、矿石、木径）围住画幅边缘；昼夜保持
// 同一构图，中带留白给正文让路。三段式安全区纪律照守：要件收进画幅中央70%宽。像素画转档
// v3 从同一生成源直接转成 1024×1536 WebP（不重绘、不改构图），避免 2 倍放大后在手机端
// 解码约 25MB；v1/v2 原图留档，随时可回滚。
// 配色「暖米番茄×靛夜萤火」：昼面米纸打底、春苗绿做辅、番茄红只当行动色点睛（农场里红得
// 最正的是熟透的番茄）；夜面深靛紫长夜、萤火金做点睛（夜里最亮的是萤火虫和农舍窗灯）。
// 本模块保持零依赖：契约测试用 node --test 直接加载真数据核形状与对比度门禁。

export const FARM_PIXEL_DAY_WALLPAPER = '/theme-assets/korean-dot-day-v4.svg';
export const FARM_PIXEL_NIGHT_WALLPAPER = '/theme-assets/korean-dot-night-v5.svg';

export const FARM_PIXEL_SCHEME_DATA: Record<string, any> = {
  themeSkin: 'farm',
  themeColors: {
    cream: '#F7F1DE', 'cream-dark': '#EDE4C8', 'subpage-bg': '#F6F0DC', 'tavern-bg': '#F7F1DE',
    'card-bg': '#FCF8EA', 'tile-bg': '#FCF8EA', 'tile-border': '#FFFFFF', 'tile-label': '#5F5537',
    'dock-bg': '#F8F3E2', 'dock-border': '#FFFFFF', 'modal-bg': '#F6F0DD', 'modal-border': '#FFFFFF',
    'chat-page-bg': '#F7F1DE', 'chat-top-bg': '#EDE4C8', 'chat-bottom-bg': '#F8F3E2',
    'chat-drawer-bg': '#F4EEDA', 'chat-input-bg': '#FAF5E6', 'status-bar-bg': '#EDE4C8',
    'bar-top-bg': '#EDE4C8', 'theme-tab-bg': '#F0E9D2', 'floating-action': '#C04B32',
    'roam-main': '#C04B32', 'settings-main': '#C04B32', 'send-btn': '#B84429', 'nav-orb': '#F6F0DC',
    'orb-ring': '#FFFFFF', 'orb-inner-ring': '#E9B98C', 'roam-cta': '#CE5638',
    'star-decor': '#FFF3C4', brown: '#4A3B26', 'brown-light': '#7A6A4C', 'text-bright': '#3E3120',
    accent: '#5E8C3E', 'accent-dim': '#4C7332',
    'rose-warm': '#B98A80', 'rose-deep': '#94625A', lavender: '#9992B8', 'lavender-light': '#EDE8D6',
    mint: '#6FAE7E', peach: '#DCA06A', sky: '#6FA0BC', gold: '#C29B4A', 'gold-light': '#EEE4C0',
    amber: '#C08E44', maple: '#A5714C', sage: '#8CA46E', rust: '#B05E38', autumn: '#AC8352', 'warm-gray': '#9C947E',
  },
  textColors: { 'page-title': '#4A3B26' },
  bubbleColors: {
    userBg: '#E4EFD2', userText: '#3E3120', userBorder: 'rgba(255, 255, 255, 0.5)',
    assistantBg: '#FCF8EC', assistantText: '#3E3120', assistantBorder: 'rgba(255, 255, 255, 0.5)',
  },
  themeColorsNight: {
    cream: '#171523', 'cream-dark': '#100F1B', 'subpage-bg': '#181624', 'tavern-bg': '#181624',
    'card-bg': '#242136', 'tile-bg': '#272441', 'tile-border': '#453F63', 'tile-label': '#C9C2DC',
    'dock-bg': '#131120', 'dock-border': '#3C365A', 'modal-bg': '#1E1B30', 'modal-border': '#4A4368',
    'chat-page-bg': '#171523', 'chat-top-bg': '#100F1B', 'chat-bottom-bg': '#1D1A2E',
    'chat-drawer-bg': '#191627', 'chat-input-bg': '#2A263F', 'status-bar-bg': '#100F1B',
    'bar-top-bg': '#100F1B', 'theme-tab-bg': '#201D33', 'floating-action': '#E5B84E',
    'roam-main': '#D9BC72', 'settings-main': '#D9BC72', 'send-btn': '#D3A644', 'nav-orb': '#272441',
    'orb-ring': '#E2CD92', 'orb-inner-ring': '#D3A644', 'roam-cta': '#EFC65A',
    'star-decor': '#FBF0CE', brown: '#E8E2F0', 'brown-light': '#A79FC0', 'text-bright': '#F4F0FA',
    accent: '#E9C05C', 'accent-dim': '#BC9A46',
    'rose-warm': '#C8A2AC', 'rose-deep': '#A47C86', lavender: '#A89FD0', 'lavender-light': '#3C3756',
    mint: '#85C193', peach: '#DEB081', sky: '#86A9D2', gold: '#D9BC72', 'gold-light': '#4E4838',
    amber: '#CCA65C', maple: '#B08A6A', sage: '#9DB884', rust: '#C27C50', autumn: '#BA9A6C', 'warm-gray': '#A29CB0',
  },
  textColorsNight: { 'page-title': '#E8E2F0' },
  bubbleColorsNight: {
    userBg: '#35304E', userText: '#F2EEF8', userBorder: 'rgba(226, 214, 178, 0.3)',
    assistantBg: '#242136', assistantText: '#EAE5F2', assistantBorder: 'rgba(214, 202, 236, 0.26)',
  },
  cardBorderColorDay: 'rgba(255, 255, 255, 0.75)',
  cardBorderColorNight: 'rgba(216, 200, 150, 0.3)',
  cardBorderWidth: 1,
  cardOpacity: 0.66, cardBgOpacity: 0.3, tileOpacity: 0.68, tileLabelOpacity: 0.96, dockOpacity: 0.66,
  bubbleAlpha: 0.54, barAlpha: 0.6, chatInputAlpha: 0.5,
  bubbleBlurPx: 13, barBlurPx: 18, chatInputBlurPx: 14, tileBlurPx: 16, cardBlurPx: 18,
  spaceCardMixPct: 0.52, spaceCardBlurPx: null, // 空间磨砂两键随正本自带（与薄荷/极地同基线）
  spaceBgBlurHomePx: 8, spaceBgBlurDetailPx: 24,
  bubbleShadowStrength: 1, cardShadowStrength: 1,
  watermarkDayOpacity: 0.3, watermarkNightOpacity: 0.22,
  imageBlurDay: {}, imageBlurNight: {},
  chatBackground: FARM_PIXEL_DAY_WALLPAPER,
  pageBackgrounds: {
    'page-bg-home': FARM_PIXEL_DAY_WALLPAPER,
    'page-bg-space': FARM_PIXEL_DAY_WALLPAPER,
    'page-bg-roaming': FARM_PIXEL_DAY_WALLPAPER,
    'page-bg-settings': FARM_PIXEL_DAY_WALLPAPER,
  },
  cardBackgrounds: {}, topBarBackground: '', bottomBarBackground: '',
  imagesNight: {
    'chat-bg': FARM_PIXEL_NIGHT_WALLPAPER,
    'page-bg-home': FARM_PIXEL_NIGHT_WALLPAPER,
    'page-bg-space': FARM_PIXEL_NIGHT_WALLPAPER,
    'page-bg-roaming': FARM_PIXEL_NIGHT_WALLPAPER,
    'page-bg-settings': FARM_PIXEL_NIGHT_WALLPAPER,
  },
  chatTopBarImg: '', chatTopBarOpacity: 1, chatBottomBarImg: '', chatBottomBarOpacity: 1,
};
