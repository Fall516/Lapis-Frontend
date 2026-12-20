// 一一二二批：内置主题方案扩容十套（用户 08:20 点名「你想十个主题」，四个食物系候选吸收两个做精修版）。
// 全部走「纯配色不带底图」的路子（同经典默认·0714存档）：data 里一个图类字段都没有 →
// applyScheme 走"只写自带键"，用户自己传的壁纸/顶底栏图纹丝不动；材质磨砂参数统一带出厂基线，
// 换方案不残影。昼夜双态全键覆盖（对齐薄荷冰川的质量标准：33个界面核心键+16个功能色全套重调）。
// 本模块保持零依赖：契约测试用 node --test 直接加载真数据核形状。
// 预览零素材成本：SettingsPage 方案卡对没有 previewDay/Night 的方案自动用 schemePaletteStyle 画色板。

export interface ExtraBuiltinScheme {
  id: string;
  name: string;
  savedAt: number;
  builtIn: true;
  description: string;
  data: Record<string, any>;
}

// 材质与磨砂的出厂基线（与 SettingsPage.SCHEME_DEFAULTS/薄荷冰川一致）：
// 纯配色方案必须把这些非图字段全带上，否则应用时上一套的透明度/阴影会"残影"留下（体检M3教训）。
const MATERIAL_BASE = {
  themeSkin: 'default',
  cardBorderWidth: 1,
  cardOpacity: 0.66, cardBgOpacity: 0.3, tileOpacity: 0.68, tileLabelOpacity: 0.96, dockOpacity: 0.66,
  bubbleAlpha: 0.54, barAlpha: 0.6, chatInputAlpha: 0.5,
  bubbleBlurPx: 13, barBlurPx: 18, chatInputBlurPx: 14, tileBlurPx: 16, cardBlurPx: 18,
  // 三七八〇批：空间磨砂两键补进基线（二五〇〇批新增键晚于本模块出生）——不带的话
  // 纯配色"只写自带键"应用后空间卡不回出厂磨砂，违背上面"换方案不残影"的立意。
  spaceCardMixPct: 0.52, spaceCardBlurPx: null,
  spaceBgBlurHomePx: 8, spaceBgBlurDetailPx: 24,
  bubbleShadowStrength: 1, cardShadowStrength: 1,
  watermarkDayOpacity: 0.3, watermarkNightOpacity: 0.22,
} as const;

const SAVED_AT = Date.UTC(2026, 7, 12);

// ───────────────────────────────────────────────────────────────────────────
// 1.「青瓷雨窗」：汝窑天青 × 雨后瓷白；夜间收进墨青。
// 绿从瓷釉里来（灰调天青），不用鲜绿；白天像雨后贴着窗的一层瓷光。
const CELADON_RAIN: ExtraBuiltinScheme = {
  id: 'builtin-celadon-rain-v1',
  name: '青瓷雨窗',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '汝窑天青 × 雨后瓷白 · 墨青夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#E9F0EC', 'cream-dark': '#DAE5DF', 'subpage-bg': '#EAF1ED', 'tavern-bg': '#E9F0EC',
      'card-bg': '#F3F8F4', 'tile-bg': '#F3F8F4', 'tile-border': '#FFFFFF', 'tile-label': '#4E6459',
      'dock-bg': '#EDF3EF', 'dock-border': '#FFFFFF', 'modal-bg': '#ECF2EE', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#E9F0EC', 'chat-top-bg': '#DAE5DF', 'chat-bottom-bg': '#EDF3EF',
      'chat-drawer-bg': '#E7EEEA', 'chat-input-bg': '#F1F6F2', 'status-bar-bg': '#DAE5DF',
      'bar-top-bg': '#DAE5DF', 'theme-tab-bg': '#E0EAE4', 'floating-action': '#679B88',
      'roam-main': '#679B88', 'settings-main': '#679B88', 'send-btn': '#5C907C', 'nav-orb': '#EAF1ED',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#A9CCBC', 'roam-cta': '#74A692',
      'star-decor': '#FFFFFF', brown: '#2F423B', 'brown-light': '#5C7065', 'text-bright': '#27362F',
      accent: '#55907C', 'accent-dim': '#436F5F',
      'rose-warm': '#B08F97', 'rose-deep': '#8A6570', lavender: '#93A0B8', 'lavender-light': '#DFE7E2',
      mint: '#6FBFA5', peach: '#C4B39B', sky: '#7FB1C0', gold: '#B7A878', 'gold-light': '#E7E3CC',
      amber: '#B09B72', maple: '#9C8378', sage: '#8FAE9B', rust: '#9A7C6C', autumn: '#A08D77', 'warm-gray': '#93A098',
    },
    textColors: { 'page-title': '#2F423B' },
    bubbleColors: {
      userBg: '#D9EAE0', userText: '#2E413A', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#F4F8F5', assistantText: '#2E413A', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#15201C', 'cream-dark': '#0F1815', 'subpage-bg': '#16211D', 'tavern-bg': '#16211D',
      'card-bg': '#1F2C27', 'tile-bg': '#22302A', 'tile-border': '#3C4F47', 'tile-label': '#B9CCC2',
      'dock-bg': '#131D19', 'dock-border': '#35463F', 'modal-bg': '#1A2621', 'modal-border': '#405349',
      'chat-page-bg': '#15201C', 'chat-top-bg': '#0F1815', 'chat-bottom-bg': '#1A2622',
      'chat-drawer-bg': '#17231E', 'chat-input-bg': '#243229', 'status-bar-bg': '#0F1815',
      'bar-top-bg': '#0F1815', 'theme-tab-bg': '#1E2B25', 'floating-action': '#8CC3AE',
      'roam-main': '#9BB8AC', 'settings-main': '#9BB8AC', 'send-btn': '#7FAE9A', 'nav-orb': '#22302A',
      'orb-ring': '#A9C6B9', 'orb-inner-ring': '#7FAE9A', 'roam-cta': '#8CC3AE',
      'star-decor': '#DFF0E7', brown: '#DCE9E1', 'brown-light': '#97ABA0', 'text-bright': '#EDF6F0',
      accent: '#8FC5AF', 'accent-dim': '#6E9C89',
      'rose-warm': '#C3A2AA', 'rose-deep': '#97727D', lavender: '#A4B2CB', 'lavender-light': '#3E4B45',
      mint: '#83CDB4', peach: '#C9B9A2', sky: '#8FC0CF', gold: '#C2B486', 'gold-light': '#4C5142',
      amber: '#BCA97E', maple: '#AC948A', sage: '#9DC0AC', rust: '#AB8D7D', autumn: '#B29E88', 'warm-gray': '#9FADA6',
    },
    textColorsNight: { 'page-title': '#DCE9E1' },
    bubbleColorsNight: {
      userBg: '#2C423A', userText: '#F2F8F4', userBorder: 'rgba(210, 235, 224, 0.3)',
      assistantBg: '#22302B', assistantText: '#E9F2ED', assistantBorder: 'rgba(200, 225, 214, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(190, 215, 204, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 2.「暮山紫」：王勃《滕王阁序》"烟光凝而暮山紫"。藕合紫灰的黄昏山色，
// 白天是蒙了雾的浅紫，夜间沉进黛紫；紫全程低饱和，不甜不艳。
const DUSK_MAUVE: ExtraBuiltinScheme = {
  id: 'builtin-dusk-mauve-v1',
  name: '暮山紫',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '烟光凝暮 × 藕合紫灰 · 黛紫夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#EFEAF3', 'cream-dark': '#E2DAEA', 'subpage-bg': '#F0EBF4', 'tavern-bg': '#EFEAF3',
      'card-bg': '#F7F3F9', 'tile-bg': '#F7F3F9', 'tile-border': '#FFFFFF', 'tile-label': '#5C5170',
      'dock-bg': '#F2EDF6', 'dock-border': '#FFFFFF', 'modal-bg': '#F1ECF5', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#EFEAF3', 'chat-top-bg': '#E2DAEA', 'chat-bottom-bg': '#F2EDF6',
      'chat-drawer-bg': '#EDE7F2', 'chat-input-bg': '#F5F1F8', 'status-bar-bg': '#E2DAEA',
      'bar-top-bg': '#E2DAEA', 'theme-tab-bg': '#E7E0EE', 'floating-action': '#8B78A9',
      'roam-main': '#8B78A9', 'settings-main': '#8B78A9', 'send-btn': '#826EA1', 'nav-orb': '#F0EBF4',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#C9B8DE', 'roam-cta': '#9B87B8',
      'star-decor': '#FFFFFF', brown: '#3B3247', 'brown-light': '#6C6180', 'text-bright': '#322A3D',
      accent: '#8873A8', 'accent-dim': '#6D5A8B',
      'rose-warm': '#B58CA0', 'rose-deep': '#8D677E', lavender: '#9C8BC0', 'lavender-light': '#E7E1EE',
      mint: '#86AE9F', peach: '#C0A3A8', sky: '#8FA3C8', gold: '#B4A382', 'gold-light': '#E8E2D2',
      amber: '#AC9878', maple: '#A08290', sage: '#93A697', rust: '#9A7A82', autumn: '#A28D85', 'warm-gray': '#99929F',
    },
    textColors: { 'page-title': '#3B3247' },
    bubbleColors: {
      userBg: '#E7DEF0', userText: '#3B3247', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#F8F4FA', assistantText: '#3B3247', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#1B1626', 'cream-dark': '#13101F', 'subpage-bg': '#1C1727', 'tavern-bg': '#1C1727',
      'card-bg': '#272033', 'tile-bg': '#2A2337', 'tile-border': '#463C58', 'tile-label': '#C4BAD2',
      'dock-bg': '#171320', 'dock-border': '#3E3550', 'modal-bg': '#221B2E', 'modal-border': '#4A4060',
      'chat-page-bg': '#1B1626', 'chat-top-bg': '#13101F', 'chat-bottom-bg': '#211A2D',
      'chat-drawer-bg': '#1D1828', 'chat-input-bg': '#2E2640', 'status-bar-bg': '#13101F',
      'bar-top-bg': '#13101F', 'theme-tab-bg': '#251E32', 'floating-action': '#B7A4D6',
      'roam-main': '#B0A0C8', 'settings-main': '#B0A0C8', 'send-btn': '#9884BC', 'nav-orb': '#2A2337',
      'orb-ring': '#C9BCDD', 'orb-inner-ring': '#9884BC', 'roam-cta': '#B7A4D6',
      'star-decor': '#EDE6F6', brown: '#E3DCEC', 'brown-light': '#A79BB8', 'text-bright': '#F3EEF9',
      accent: '#B7A4D6', 'accent-dim': '#9280AE',
      'rose-warm': '#C8A0B4', 'rose-deep': '#A07B92', lavender: '#B2A2D2', 'lavender-light': '#4A4258',
      mint: '#94BEAE', peach: '#C8AFB4', sky: '#A0B2D4', gold: '#C0B092', 'gold-light': '#544D62',
      amber: '#B8A588', maple: '#B096A4', sage: '#A2B4A6', rust: '#AC8E96', autumn: '#B29C94', 'warm-gray': '#A29AAC',
    },
    textColorsNight: { 'page-title': '#E3DCEC' },
    bubbleColorsNight: {
      userBg: '#372C4C', userText: '#F2ECF8', userBorder: 'rgba(222, 210, 240, 0.3)',
      assistantBg: '#262033', assistantText: '#E8E1F0', assistantBorder: 'rgba(210, 198, 230, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(206, 192, 226, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 3.「鸢尾夜航」：鸢尾蓝紫做主色，白天是雾白航图，夜间才是主角——
// 深靛的星夜，比薄荷的银蓝月夜更深更紫，星芒留白。
const IRIS_NIGHT: ExtraBuiltinScheme = {
  id: 'builtin-iris-night-v1',
  name: '鸢尾夜航',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '鸢尾蓝紫 × 雾白航图 · 深靛星夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#EAEDF6', 'cream-dark': '#DCE1EF', 'subpage-bg': '#EBEEF7', 'tavern-bg': '#EAEDF6',
      'card-bg': '#F4F6FB', 'tile-bg': '#F4F6FB', 'tile-border': '#FFFFFF', 'tile-label': '#535F80',
      'dock-bg': '#EEF1F8', 'dock-border': '#FFFFFF', 'modal-bg': '#EDF0F7', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#EAEDF6', 'chat-top-bg': '#DCE1EF', 'chat-bottom-bg': '#EEF1F8',
      'chat-drawer-bg': '#E8EBF4', 'chat-input-bg': '#F2F4FA', 'status-bar-bg': '#DCE1EF',
      'bar-top-bg': '#DCE1EF', 'theme-tab-bg': '#E2E6F1', 'floating-action': '#6B7FB2',
      'roam-main': '#6B7FB2', 'settings-main': '#6B7FB2', 'send-btn': '#5F74AC', 'nav-orb': '#EBEEF7',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#B4C1E4', 'roam-cta': '#7D90C2',
      'star-decor': '#FFFFFF', brown: '#303A58', 'brown-light': '#626F92', 'text-bright': '#28314C',
      accent: '#5F74AC', 'accent-dim': '#4C6092',
      'rose-warm': '#A893B2', 'rose-deep': '#7E6A92', lavender: '#8D96C8', 'lavender-light': '#E2E6F2',
      mint: '#7FAFA8', peach: '#B3A6AC', sky: '#7797C8', gold: '#A8A188', 'gold-light': '#E2E2D2',
      amber: '#9E9478', maple: '#8E8298', sage: '#8CA0A2', rust: '#8A7C90', autumn: '#948A92', 'warm-gray': '#8F97AB',
    },
    textColors: { 'page-title': '#303A58' },
    bubbleColors: {
      userBg: '#DEE4F4', userText: '#303A58', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#F5F7FB', assistantText: '#303A58', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#131828', 'cream-dark': '#0D1120', 'subpage-bg': '#141929', 'tavern-bg': '#141929',
      'card-bg': '#1F2539', 'tile-bg': '#22283E', 'tile-border': '#3B4361', 'tile-label': '#BDC5DC',
      'dock-bg': '#101422', 'dock-border': '#353D59', 'modal-bg': '#1A2033', 'modal-border': '#414A6A',
      'chat-page-bg': '#131828', 'chat-top-bg': '#0D1120', 'chat-bottom-bg': '#191F31',
      'chat-drawer-bg': '#151A2B', 'chat-input-bg': '#272E46', 'status-bar-bg': '#0D1120',
      'bar-top-bg': '#0D1120', 'theme-tab-bg': '#1D2336', 'floating-action': '#98A9DE',
      'roam-main': '#9FAED8', 'settings-main': '#9FAED8', 'send-btn': '#8496CC', 'nav-orb': '#22283E',
      'orb-ring': '#B9C4E6', 'orb-inner-ring': '#8496CC', 'roam-cta': '#98A9DE',
      'star-decor': '#E8EDFC', brown: '#DFE4F4', 'brown-light': '#9AA4C4', 'text-bright': '#F1F4FD',
      accent: '#98A9DE', 'accent-dim': '#7787B4',
      'rose-warm': '#BCA8C6', 'rose-deep': '#9486A8', lavender: '#A8B2DE', 'lavender-light': '#3E4560',
      mint: '#92C2BA', peach: '#BEB2B8', sky: '#8FACDC', gold: '#BCB498', 'gold-light': '#4C5268',
      amber: '#B2A88C', maple: '#A296AC', sage: '#9EB2B4', rust: '#9E90A4', autumn: '#A89EA6', 'warm-gray': '#9AA2B8',
    },
    textColorsNight: { 'page-title': '#DFE4F4' },
    bubbleColorsNight: {
      userBg: '#2C3654', userText: '#F0F3FC', userBorder: 'rgba(206, 216, 244, 0.3)',
      assistantBg: '#1F2539', assistantText: '#E4E9F6', assistantBorder: 'rgba(196, 206, 236, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(196, 208, 240, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 4.「落日胶片」：晚霞珊瑚橙落在胶片米调上，像过期正片的暖溢色；
// 夜间是暗房——深咖啡底、余烬一点橙。
const SUNSET_FILM: ExtraBuiltinScheme = {
  id: 'builtin-sunset-film-v1',
  name: '落日胶片',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '晚霞珊瑚 × 胶片米调 · 暗房暖夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#F7F0E6', 'cream-dark': '#EFE4D2', 'subpage-bg': '#F8F1E8', 'tavern-bg': '#F7F0E6',
      'card-bg': '#FCF8F1', 'tile-bg': '#FCF8F1', 'tile-border': '#FFFFFF', 'tile-label': '#6E5A4A',
      'dock-bg': '#F9F3EA', 'dock-border': '#FFFFFF', 'modal-bg': '#F8F2E9', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#F7F0E6', 'chat-top-bg': '#EFE4D2', 'chat-bottom-bg': '#F9F3EA',
      'chat-drawer-bg': '#F5EEE3', 'chat-input-bg': '#FAF5EC', 'status-bar-bg': '#EFE4D2',
      'bar-top-bg': '#EFE4D2', 'theme-tab-bg': '#F2E9DA', 'floating-action': '#C08059',
      'roam-main': '#C08059', 'settings-main': '#C08059', 'send-btn': '#BC7449', 'nav-orb': '#F8F1E8',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#EBC1A4', 'roam-cta': '#D68E60',
      'star-decor': '#F8E9D4', brown: '#433328', 'brown-light': '#7C695A', 'text-bright': '#392B21',
      accent: '#C97B52', 'accent-dim': '#A96038',
      'rose-warm': '#C48874', 'rose-deep': '#9A614E', lavender: '#A490A8', 'lavender-light': '#F0E4D8',
      mint: '#96AE8E', peach: '#E0A886', sky: '#94A8B2', gold: '#CCA25E', 'gold-light': '#F2E6C8',
      amber: '#C29552', maple: '#B0714E', sage: '#A0A886', rust: '#B26E4A', autumn: '#BC8258', 'warm-gray': '#A29488',
    },
    textColors: { 'page-title': '#433328' },
    bubbleColors: {
      userBg: '#F8E2CE', userText: '#433328', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#FCF8F1', assistantText: '#433328', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#221813', 'cream-dark': '#1A110D', 'subpage-bg': '#231914', 'tavern-bg': '#231914',
      'card-bg': '#2F221A', 'tile-bg': '#33251C', 'tile-border': '#54402F', 'tile-label': '#D2BFAE',
      'dock-bg': '#1D1410', 'dock-border': '#4B3929', 'modal-bg': '#291D16', 'modal-border': '#584330',
      'chat-page-bg': '#221813', 'chat-top-bg': '#1A110D', 'chat-bottom-bg': '#281D16',
      'chat-drawer-bg': '#241A14', 'chat-input-bg': '#372A20', 'status-bar-bg': '#1A110D',
      'bar-top-bg': '#1A110D', 'theme-tab-bg': '#2C2018', 'floating-action': '#E0A278',
      'roam-main': '#D6A987', 'settings-main': '#D6A987', 'send-btn': '#C98F63', 'nav-orb': '#33251C',
      'orb-ring': '#DCBFA3', 'orb-inner-ring': '#C98F63', 'roam-cta': '#E8B088',
      'star-decor': '#F6E5CF', brown: '#F0E2D4', 'brown-light': '#B29C8A', 'text-bright': '#F9EFE3',
      accent: '#E0A278', 'accent-dim': '#B98159',
      'rose-warm': '#D6A08C', 'rose-deep': '#B07E6A', lavender: '#B8A6BC', 'lavender-light': '#4E4234',
      mint: '#AAC0A0', peach: '#ECBE9E', sky: '#A8BCC4', gold: '#DCB878', 'gold-light': '#564A36',
      amber: '#D2AC70', maple: '#C08C6C', sage: '#B4BC9C', rust: '#C48868', autumn: '#CC9A74', 'warm-gray': '#AEA096',
    },
    textColorsNight: { 'page-title': '#F0E2D4' },
    bubbleColorsNight: {
      userBg: '#4A3121', userText: '#F8ECDF', userBorder: 'rgba(244, 220, 196, 0.3)',
      assistantBg: '#2F221A', assistantText: '#EFE2D4', assistantBorder: 'rgba(232, 208, 184, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(228, 200, 172, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 5.「玫瑰盐湖」：干玫瑰粉铺在盐白湖面上（茶卡那种粉盐滩），粉全程带灰不发甜；
// 夜间是暮色沉下去的深玫瑰棕。（荔枝气泡水候选的气质并进这套：粉得清爽不腻。）
const ROSE_SALTLAKE: ExtraBuiltinScheme = {
  id: 'builtin-rose-saltlake-v1',
  name: '玫瑰盐湖',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '干玫瑰粉 × 盐白湖面 · 暮粉深夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#F5EDEE', 'cream-dark': '#ECDFE1', 'subpage-bg': '#F6EEEF', 'tavern-bg': '#F5EDEE',
      'card-bg': '#FAF5F5', 'tile-bg': '#FAF5F5', 'tile-border': '#FFFFFF', 'tile-label': '#6D5560',
      'dock-bg': '#F7F0F1', 'dock-border': '#FFFFFF', 'modal-bg': '#F6EFF0', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#F5EDEE', 'chat-top-bg': '#ECDFE1', 'chat-bottom-bg': '#F7F0F1',
      'chat-drawer-bg': '#F3EBEC', 'chat-input-bg': '#F8F3F3', 'status-bar-bg': '#ECDFE1',
      'bar-top-bg': '#ECDFE1', 'theme-tab-bg': '#F0E5E7', 'floating-action': '#AB7789',
      'roam-main': '#AB7789', 'settings-main': '#AB7789', 'send-btn': '#A26D80', 'nav-orb': '#F6EEEF',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#E0BAC6', 'roam-cta': '#C08B9C',
      'star-decor': '#FFFFFF', brown: '#46333A', 'brown-light': '#7D6570', 'text-bright': '#3C2A31',
      accent: '#B37C8E', 'accent-dim': '#96606F',
      'rose-warm': '#C88CA0', 'rose-deep': '#A06478', lavender: '#A692B8', 'lavender-light': '#F0E6EA',
      mint: '#8CAA9A', peach: '#D2A296', sky: '#90A4BC', gold: '#BCA07E', 'gold-light': '#EEE4D8',
      amber: '#B29472', maple: '#AA7C82', sage: '#98A896', rust: '#A87470', autumn: '#AC8A7E', 'warm-gray': '#A09298',
    },
    textColors: { 'page-title': '#46333A' },
    bubbleColors: {
      userBg: '#F2DEE4', userText: '#46333A', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#FAF5F5', assistantText: '#46333A', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#201519', 'cream-dark': '#180F13', 'subpage-bg': '#21161A', 'tavern-bg': '#21161A',
      'card-bg': '#2D1F25', 'tile-bg': '#312229', 'tile-border': '#523C46', 'tile-label': '#D0BCC5',
      'dock-bg': '#1B1115', 'dock-border': '#49353E', 'modal-bg': '#271A20', 'modal-border': '#563F4A',
      'chat-page-bg': '#201519', 'chat-top-bg': '#180F13', 'chat-bottom-bg': '#261A1F',
      'chat-drawer-bg': '#22171B', 'chat-input-bg': '#35262D', 'status-bar-bg': '#180F13',
      'bar-top-bg': '#180F13', 'theme-tab-bg': '#2A1D23', 'floating-action': '#D4A0B2',
      'roam-main': '#CCA2B0', 'settings-main': '#CCA2B0', 'send-btn': '#BC8598', 'nav-orb': '#312229',
      'orb-ring': '#D8BCC7', 'orb-inner-ring': '#BC8598', 'roam-cta': '#D4A0B2',
      'star-decor': '#F6E8ED', brown: '#EEDFE4', 'brown-light': '#B098A2', 'text-bright': '#F8EEF2',
      accent: '#D4A0B2', 'accent-dim': '#B07F91',
      'rose-warm': '#D8A4B6', 'rose-deep': '#B4808E', lavender: '#B8A6C8', 'lavender-light': '#4C3E48',
      mint: '#A0BCAC', peach: '#DEB4A8', sky: '#A4B6CC', gold: '#CCB292', 'gold-light': '#52463E',
      amber: '#C2A686', maple: '#BC9096', sage: '#AABAA8', rust: '#B88884', autumn: '#BC9C90', 'warm-gray': '#AC9EA4',
    },
    textColorsNight: { 'page-title': '#EEDFE4' },
    bubbleColorsNight: {
      userBg: '#472E38', userText: '#F6EAEF', userBorder: 'rgba(240, 214, 224, 0.3)',
      assistantBg: '#2D1F25', assistantText: '#EEDFE5', assistantBorder: 'rgba(228, 202, 212, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(226, 198, 210, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 6.「旧信纸」：牛皮纸的暖黄 + 钢笔墨水的棕，读起来像一封放了很久的信；
// 夜间是台灯下夜读——深褐底、灯芯一点金。
const OLD_LETTER: ExtraBuiltinScheme = {
  id: 'builtin-old-letter-v1',
  name: '旧信纸',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '牛皮纸暖 × 钢笔墨棕 · 台灯夜读',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#F3EBDD', 'cream-dark': '#EADFCB', 'subpage-bg': '#F4ECDF', 'tavern-bg': '#F3EBDD',
      'card-bg': '#F9F4E9', 'tile-bg': '#F9F4E9', 'tile-border': '#FFFFFF', 'tile-label': '#665442',
      'dock-bg': '#F5EEE2', 'dock-border': '#FFFFFF', 'modal-bg': '#F4EDE0', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#F3EBDD', 'chat-top-bg': '#EADFCB', 'chat-bottom-bg': '#F5EEE2',
      'chat-drawer-bg': '#F1E9DA', 'chat-input-bg': '#F7F1E4', 'status-bar-bg': '#EADFCB',
      'bar-top-bg': '#EADFCB', 'theme-tab-bg': '#EEE5D3', 'floating-action': '#866C4C',
      'roam-main': '#866C4C', 'settings-main': '#866C4C', 'send-btn': '#7E6444', 'nav-orb': '#F4ECDF',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#D2BC96', 'roam-cta': '#A08050',
      'star-decor': '#E6D2A8', brown: '#3E3227', 'brown-light': '#75634E', 'text-bright': '#342A1F',
      accent: '#8C6F4A', 'accent-dim': '#715838',
      'rose-warm': '#B08678', 'rose-deep': '#8A6154', lavender: '#94879E', 'lavender-light': '#EAE2D2',
      mint: '#8CA484', peach: '#C8A280', sky: '#8CA0A8', gold: '#B6924E', 'gold-light': '#EDE2C4',
      amber: '#AA8A4E', maple: '#9A7050', sage: '#98A07E', rust: '#A06B4C', autumn: '#A88058', 'warm-gray': '#9C9082',
    },
    textColors: { 'page-title': '#3E3227' },
    bubbleColors: {
      userBg: '#EFE0C2', userText: '#3E3227', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#F9F4E9', assistantText: '#3E3227', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#1E1812', 'cream-dark': '#16110C', 'subpage-bg': '#1F1913', 'tavern-bg': '#1F1913',
      'card-bg': '#2A221A', 'tile-bg': '#2E251C', 'tile-border': '#4E4030', 'tile-label': '#CCBDA6',
      'dock-bg': '#19140F', 'dock-border': '#453929', 'modal-bg': '#251E16', 'modal-border': '#524430',
      'chat-page-bg': '#1E1812', 'chat-top-bg': '#16110C', 'chat-bottom-bg': '#241D15',
      'chat-drawer-bg': '#201913', 'chat-input-bg': '#322920', 'status-bar-bg': '#16110C',
      'bar-top-bg': '#16110C', 'theme-tab-bg': '#282017', 'floating-action': '#C8A876',
      'roam-main': '#C0A882', 'settings-main': '#C0A882', 'send-btn': '#B29260', 'nav-orb': '#2E251C',
      'orb-ring': '#D2BE9E', 'orb-inner-ring': '#B29260', 'roam-cta': '#D2B482',
      'star-decor': '#F0E0BC', brown: '#EBDFC9', 'brown-light': '#AC9C82', 'text-bright': '#F5ECDA',
      accent: '#C8A876', 'accent-dim': '#A28758',
      'rose-warm': '#C49E90', 'rose-deep': '#A47C6E', lavender: '#A89CB2', 'lavender-light': '#4A4234',
      mint: '#A0B896', peach: '#D6B494', sky: '#A0B4BC', gold: '#CCAC68', 'gold-light': '#52462E',
      amber: '#C0A068', maple: '#B08868', sage: '#ACB490', rust: '#B48468', autumn: '#BC9670', 'warm-gray': '#A89C8E',
    },
    textColorsNight: { 'page-title': '#EBDFC9' },
    bubbleColorsNight: {
      userBg: '#453727', userText: '#F3E9D5', userBorder: 'rgba(236, 216, 180, 0.3)',
      assistantBg: '#2A221A', assistantText: '#EBDFCB', assistantBorder: 'rgba(224, 202, 166, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(216, 196, 160, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 7.「雾降松林」：晨雾灰白压着松针深绿，绿只在按钮/强调处露头，页面主体是雾；
// 夜间走进林子深处——近黑的墨绿。
const PINE_MIST: ExtraBuiltinScheme = {
  id: 'builtin-pine-mist-v1',
  name: '雾降松林',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '松针深绿 × 晨雾灰白 · Role C黑夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#ECF0EC', 'cream-dark': '#DDE5DD', 'subpage-bg': '#EDF1ED', 'tavern-bg': '#ECF0EC',
      'card-bg': '#F5F8F5', 'tile-bg': '#F5F8F5', 'tile-border': '#FFFFFF', 'tile-label': '#4E6354',
      'dock-bg': '#EFF3EF', 'dock-border': '#FFFFFF', 'modal-bg': '#EEF2EE', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#ECF0EC', 'chat-top-bg': '#DDE5DD', 'chat-bottom-bg': '#EFF3EF',
      'chat-drawer-bg': '#EAEFEA', 'chat-input-bg': '#F3F6F3', 'status-bar-bg': '#DDE5DD',
      'bar-top-bg': '#DDE5DD', 'theme-tab-bg': '#E3EAE3', 'floating-action': '#5C8468',
      'roam-main': '#5C8468', 'settings-main': '#5C8468', 'send-btn': '#517A5E', 'nav-orb': '#EDF1ED',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#A5C7AE', 'roam-cta': '#679174',
      'star-decor': '#FFFFFF', brown: '#2C3B31', 'brown-light': '#5D7062', 'text-bright': '#243129',
      accent: '#4E7A5E', 'accent-dim': '#3E6349',
      'rose-warm': '#A88C8C', 'rose-deep': '#7E6464', lavender: '#8C96AC', 'lavender-light': '#E2E8E2',
      mint: '#6CAE8C', peach: '#B8A48E', sky: '#7CA4AC', gold: '#A89E6E', 'gold-light': '#E4E4CC',
      amber: '#9C9260', maple: '#8C7A64', sage: '#7EA284', rust: '#8E7458', autumn: '#96866A', 'warm-gray': '#909A90',
    },
    textColors: { 'page-title': '#2C3B31' },
    bubbleColors: {
      userBg: '#DCE9DC', userText: '#2C3B31', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#F5F8F5', assistantText: '#2C3B31', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#131A15', 'cream-dark': '#0D130F', 'subpage-bg': '#141B16', 'tavern-bg': '#141B16',
      'card-bg': '#1E2820', 'tile-bg': '#212B23', 'tile-border': '#3A4A3E', 'tile-label': '#B7C9BC',
      'dock-bg': '#101711', 'dock-border': '#334237', 'modal-bg': '#19221B', 'modal-border': '#3E4F42',
      'chat-page-bg': '#131A15', 'chat-top-bg': '#0D130F', 'chat-bottom-bg': '#18211A',
      'chat-drawer-bg': '#151C17', 'chat-input-bg': '#253026', 'status-bar-bg': '#0D130F',
      'bar-top-bg': '#0D130F', 'theme-tab-bg': '#1C261E', 'floating-action': '#85B292',
      'roam-main': '#93AE9C', 'settings-main': '#93AE9C', 'send-btn': '#77A385', 'nav-orb': '#212B23',
      'orb-ring': '#A3BFAB', 'orb-inner-ring': '#77A385', 'roam-cta': '#85B292',
      'star-decor': '#E2EFE5', brown: '#DAE6DC', 'brown-light': '#93A697', 'text-bright': '#ECF4ED',
      accent: '#85B292', 'accent-dim': '#688F74',
      'rose-warm': '#BCA0A0', 'rose-deep': '#97797A', lavender: '#A0AAC0', 'lavender-light': '#3C463E',
      mint: '#80C2A0', peach: '#C6B29C', sky: '#90B8C0', gold: '#BCB284', 'gold-light': '#464C3A',
      amber: '#B0A678', maple: '#A08E78', sage: '#92B698', rust: '#A28868', autumn: '#AA9A7E', 'warm-gray': '#A0AAA0',
    },
    textColorsNight: { 'page-title': '#DAE6DC' },
    bubbleColorsNight: {
      userBg: '#27392C', userText: '#EFF6F0', userBorder: 'rgba(206, 230, 212, 0.3)',
      assistantBg: '#1E2820', assistantText: '#DFEAE1', assistantBorder: 'rgba(196, 220, 202, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(186, 212, 192, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 8.「蓝晒手帖」：蓝晒（cyanotype）摄影工艺——晒图纸的白 × 普鲁士蓝的显影；
// 白天是纸面，夜间整页沉进显影液的深靛蓝。
const CYANOTYPE: ExtraBuiltinScheme = {
  id: 'builtin-cyanotype-v1',
  name: '蓝晒手帖',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '普鲁士蓝 × 晒图纸白 · 靛蓝暗夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#E9EEF5', 'cream-dark': '#D9E2EE', 'subpage-bg': '#EAEFF6', 'tavern-bg': '#E9EEF5',
      'card-bg': '#F3F7FB', 'tile-bg': '#F3F7FB', 'tile-border': '#FFFFFF', 'tile-label': '#486082',
      'dock-bg': '#EDF2F8', 'dock-border': '#FFFFFF', 'modal-bg': '#ECF1F7', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#E9EEF5', 'chat-top-bg': '#D9E2EE', 'chat-bottom-bg': '#EDF2F8',
      'chat-drawer-bg': '#E7EDF4', 'chat-input-bg': '#F1F5FA', 'status-bar-bg': '#D9E2EE',
      'bar-top-bg': '#D9E2EE', 'theme-tab-bg': '#DFE7F1', 'floating-action': '#3E699E',
      'roam-main': '#3E699E', 'settings-main': '#3E699E', 'send-btn': '#35608F', 'nav-orb': '#EAEFF6',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#A4C0E0', 'roam-cta': '#4A76AC',
      'star-decor': '#FFFFFF', brown: '#23385C', 'brown-light': '#52688C', 'text-bright': '#1C2E4E',
      accent: '#2F5B94', 'accent-dim': '#26497A',
      'rose-warm': '#9C8AA4', 'rose-deep': '#746284', lavender: '#7E90C4', 'lavender-light': '#E0E7F2',
      mint: '#6FA8A4', peach: '#A8A0A8', sky: '#5C8FC4', gold: '#9C9C84', 'gold-light': '#DEE4DA',
      amber: '#8E9278', maple: '#7E8296', sage: '#84A0A4', rust: '#7E7A94', autumn: '#8A8C96', 'warm-gray': '#8794A8',
    },
    textColors: { 'page-title': '#23385C' },
    bubbleColors: {
      userBg: '#D8E4F4', userText: '#23385C', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#F4F7FB', assistantText: '#23385C', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#101B2E', 'cream-dark': '#0A1322', 'subpage-bg': '#111C2F', 'tavern-bg': '#111C2F',
      'card-bg': '#1A2942', 'tile-bg': '#1D2D47', 'tile-border': '#35496B', 'tile-label': '#B8C8DE',
      'dock-bg': '#0D1627', 'dock-border': '#2F4363', 'modal-bg': '#16233A', 'modal-border': '#3A5074',
      'chat-page-bg': '#101B2E', 'chat-top-bg': '#0A1322', 'chat-bottom-bg': '#152138',
      'chat-drawer-bg': '#121E31', 'chat-input-bg': '#21324E', 'status-bar-bg': '#0A1322',
      'bar-top-bg': '#0A1322', 'theme-tab-bg': '#18263D', 'floating-action': '#7FA8DC',
      'roam-main': '#8FAED4', 'settings-main': '#8FAED4', 'send-btn': '#6F97C8', 'nav-orb': '#1D2D47',
      'orb-ring': '#AEC4E2', 'orb-inner-ring': '#6F97C8', 'roam-cta': '#7FA8DC',
      'star-decor': '#EAF2FC', brown: '#DCE7F5', 'brown-light': '#94A8C4', 'text-bright': '#EFF5FD',
      accent: '#7FA8DC', 'accent-dim': '#5F86B8',
      'rose-warm': '#B2A0BC', 'rose-deep': '#8C7C9E', lavender: '#98AADE', 'lavender-light': '#33405C',
      mint: '#84BEBA', peach: '#B8B0B8', sky: '#74A4DC', gold: '#B4B498', 'gold-light': '#414C64',
      amber: '#A6AA8C', maple: '#949AB0', sage: '#98B8BC', rust: '#928EAC', autumn: '#9EA0AC', 'warm-gray': '#94A2B8',
    },
    textColorsNight: { 'page-title': '#DCE7F5' },
    bubbleColorsNight: {
      userBg: '#24395C', userText: '#EFF4FC', userBorder: 'rgba(204, 222, 246, 0.3)',
      assistantBg: '#1A2942', assistantText: '#E2EAF6', assistantBorder: 'rgba(190, 210, 238, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(188, 210, 240, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 9.「樱桃黑巧」：用户点名的「樱桃巧巧」精修版——黑巧克力的可可棕做骨架，
// 樱桃酒红只当点睛（按钮/强调），白天是加了奶的可可米色；夜间熔岩甜夜。
const CHERRY_COCOA: ExtraBuiltinScheme = {
  id: 'builtin-cherry-cocoa-v1',
  name: '樱桃黑巧',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '樱桃酒红 × 黑巧可可 · 熔岩甜夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#F5EDE9', 'cream-dark': '#ECDFD8', 'subpage-bg': '#F6EEEA', 'tavern-bg': '#F5EDE9',
      'card-bg': '#FAF5F2', 'tile-bg': '#FAF5F2', 'tile-border': '#FFFFFF', 'tile-label': '#6A544E',
      'dock-bg': '#F7F0ED', 'dock-border': '#FFFFFF', 'modal-bg': '#F6EFEB', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#F5EDE9', 'chat-top-bg': '#ECDFD8', 'chat-bottom-bg': '#F7F0ED',
      'chat-drawer-bg': '#F3EBE7', 'chat-input-bg': '#F8F2EE', 'status-bar-bg': '#ECDFD8',
      'bar-top-bg': '#ECDFD8', 'theme-tab-bg': '#F0E5DF', 'floating-action': '#A05058',
      'roam-main': '#A05058', 'settings-main': '#A05058', 'send-btn': '#98454F', 'nav-orb': '#F6EEEA',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#DCA8AC', 'roam-cta': '#B44A5A',
      'star-decor': '#F4E4DC', brown: '#402C28', 'brown-light': '#77605A', 'text-bright': '#362420',
      accent: '#A8404E', 'accent-dim': '#8C3340',
      'rose-warm': '#C27884', 'rose-deep': '#9A4E5E', lavender: '#A08AA0', 'lavender-light': '#F0E4E0',
      mint: '#86A890', peach: '#D29A88', sky: '#8EA0B0', gold: '#BA9A6A', 'gold-light': '#EEE2D0',
      amber: '#B08C5C', maple: '#A26852', sage: '#9AA488', rust: '#AA5E4E', autumn: '#B07E62', 'warm-gray': '#A09088',
    },
    textColors: { 'page-title': '#402C28' },
    bubbleColors: {
      userBg: '#F6DCDC', userText: '#402C28', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#FAF5F2', assistantText: '#402C28', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#201412', 'cream-dark': '#170E0C', 'subpage-bg': '#211513', 'tavern-bg': '#211513',
      'card-bg': '#2E1F1B', 'tile-bg': '#32221D', 'tile-border': '#553D35', 'tile-label': '#D2BEB6',
      'dock-bg': '#1B100E', 'dock-border': '#4C362E', 'modal-bg': '#281B17', 'modal-border': '#594038',
      'chat-page-bg': '#201412', 'chat-top-bg': '#170E0C', 'chat-bottom-bg': '#271A16',
      'chat-drawer-bg': '#221614', 'chat-input-bg': '#362621', 'status-bar-bg': '#170E0C',
      'bar-top-bg': '#170E0C', 'theme-tab-bg': '#2B1D19', 'floating-action': '#E08894',
      'roam-main': '#D69CA2', 'settings-main': '#D69CA2', 'send-btn': '#C97E88', 'nav-orb': '#32221D',
      'orb-ring': '#DCB4B4', 'orb-inner-ring': '#C97E88', 'roam-cta': '#E89AA2',
      'star-decor': '#F8E6E2', brown: '#EFDFD8', 'brown-light': '#B49A90', 'text-bright': '#F9EEE9',
      accent: '#E08894', 'accent-dim': '#BC6873',
      'rose-warm': '#D69AA4', 'rose-deep': '#B47280', lavender: '#B4A0B4', 'lavender-light': '#4C3A38',
      mint: '#9CBCA4', peach: '#E0B09C', sky: '#A2B4C4', gold: '#CCAE80', 'gold-light': '#52423A',
      amber: '#C2A074', maple: '#B88068', sage: '#AEB89C', rust: '#BE7864', autumn: '#C29378', 'warm-gray': '#AC9C94',
    },
    textColorsNight: { 'page-title': '#EFDFD8' },
    bubbleColorsNight: {
      userBg: '#4C2A30', userText: '#F8ECEE', userBorder: 'rgba(244, 214, 218, 0.3)',
      assistantBg: '#2E1F1B', assistantText: '#EFE1DB', assistantBorder: 'rgba(232, 206, 198, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(228, 196, 190, 0.3)',
  },
};

// ───────────────────────────────────────────────────────────────────────────
// 10.「柠檬苏打」：用户点名的「柠檬气泡水」精修版——苏打气泡的清白打底，
// 柠檬只做酸酸的一点强调（青柠橄榄调、压住荧光感）；夜间是加了冰的深色苏打。
const LEMON_SODA: ExtraBuiltinScheme = {
  id: 'builtin-lemon-soda-v1',
  name: '柠檬苏打',
  savedAt: SAVED_AT,
  builtIn: true,
  description: '柠檬汽水 × 苏打气泡 · 冰苏打夜',
  data: {
    ...MATERIAL_BASE,
    themeColors: {
      cream: '#F5F5E8', 'cream-dark': '#ECECD6', 'subpage-bg': '#F6F6EA', 'tavern-bg': '#F5F5E8',
      'card-bg': '#FBFBF0', 'tile-bg': '#FBFBF0', 'tile-border': '#FFFFFF', 'tile-label': '#5F634A',
      'dock-bg': '#F8F8EC', 'dock-border': '#FFFFFF', 'modal-bg': '#F7F7EB', 'modal-border': '#FFFFFF',
      'chat-page-bg': '#F5F5E8', 'chat-top-bg': '#ECECD6', 'chat-bottom-bg': '#F8F8EC',
      'chat-drawer-bg': '#F4F4E6', 'chat-input-bg': '#F9F9EC', 'status-bar-bg': '#ECECD6',
      'bar-top-bg': '#ECECD6', 'theme-tab-bg': '#F0F0DE', 'floating-action': '#7C883A',
      'roam-main': '#7C883A', 'settings-main': '#7C883A', 'send-btn': '#738030', 'nav-orb': '#F6F6EA',
      'orb-ring': '#FFFFFF', 'orb-inner-ring': '#D4DC8C', 'roam-cta': '#93A040',
      'star-decor': '#F6F2C4', brown: '#3B3D22', 'brown-light': '#6F724E', 'text-bright': '#32341C',
      accent: '#7E8A2C', 'accent-dim': '#667023',
      'rose-warm': '#B49084', 'rose-deep': '#8A685E', lavender: '#949AB0', 'lavender-light': '#EAEAD6',
      mint: '#74B08A', peach: '#C8AC7E', sky: '#84AEB4', gold: '#B0A648', 'gold-light': '#ECEAC4',
      amber: '#A69A44', maple: '#948054', sage: '#8CA86A', rust: '#987650', autumn: '#A08C58', 'warm-gray': '#979A86',
    },
    textColors: { 'page-title': '#3B3D22' },
    bubbleColors: {
      userBg: '#EFF0CC', userText: '#3B3D22', userBorder: 'rgba(255, 255, 255, 0.5)',
      assistantBg: '#FBFBF0', assistantText: '#3B3D22', assistantBorder: 'rgba(255, 255, 255, 0.5)',
    },
    themeColorsNight: {
      cream: '#171A12', 'cream-dark': '#10130C', 'subpage-bg': '#181B13', 'tavern-bg': '#181B13',
      'card-bg': '#24281B', 'tile-bg': '#272C1E', 'tile-border': '#454C34', 'tile-label': '#C6CBB0',
      'dock-bg': '#13160E', 'dock-border': '#3D442E', 'modal-bg': '#1F2317', 'modal-border': '#495037',
      'chat-page-bg': '#171A12', 'chat-top-bg': '#10130C', 'chat-bottom-bg': '#1D2116',
      'chat-drawer-bg': '#191D13', 'chat-input-bg': '#2C3021', 'status-bar-bg': '#10130C',
      'bar-top-bg': '#10130C', 'theme-tab-bg': '#222619', 'floating-action': '#C6D06A',
      'roam-main': '#B8C088', 'settings-main': '#B8C088', 'send-btn': '#A6B060', 'nav-orb': '#272C1E',
      'orb-ring': '#C4CBA0', 'orb-inner-ring': '#A6B060', 'roam-cta': '#D2DC7A',
      'star-decor': '#F2F6D8', brown: '#E8EAD6', 'brown-light': '#A4A88C', 'text-bright': '#F3F5E7',
      accent: '#C6D06A', 'accent-dim': '#9EA850',
      'rose-warm': '#C6A498', 'rose-deep': '#A08078', lavender: '#A8AEC4', 'lavender-light': '#42462F',
      mint: '#88C49E', peach: '#D4BC92', sky: '#98C2C8', gold: '#C4BC60', 'gold-light': '#4A4C30',
      amber: '#BAB05C', maple: '#A89468', sage: '#A2BC80', rust: '#AC8A64', autumn: '#B4A06C', 'warm-gray': '#A6A896',
    },
    textColorsNight: { 'page-title': '#E8EAD6' },
    bubbleColorsNight: {
      userBg: '#3A4024', userText: '#F4F6E4', userBorder: 'rgba(230, 236, 196, 0.3)',
      assistantBg: '#24281B', assistantText: '#E9ECD9', assistantBorder: 'rgba(218, 224, 184, 0.26)',
    },
    cardBorderColorDay: 'rgba(255, 255, 255, 0.72)',
    cardBorderColorNight: 'rgba(214, 222, 172, 0.3)',
  },
};

/** 一一二二批十套：排位在「薄荷冰川」「静谧花纹」之后、「米黄纸」之前（五九〇批排位规则不破）。 */
export const EXTRA_BUILTIN_SCHEMES: ExtraBuiltinScheme[] = [
  CELADON_RAIN, DUSK_MAUVE, IRIS_NIGHT, SUNSET_FILM, ROSE_SALTLAKE,
  OLD_LETTER, PINE_MIST, CYANOTYPE, CHERRY_COCOA, LEMON_SODA,
];
