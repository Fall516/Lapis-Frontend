// 一二二〇批：内置主题「极地记录」——用户点名的第三套「完整方案」（薄荷冰川/像素田园同路线）。
// 白天「雪原考察日」：雪原白蓝打底，考察站高可视探险橙只在按钮/强调处露头（极地建筑涂橙红是为了
// 白茫茫里一眼找到家，这里同理：橙=行动，蓝白=环境）；夜间「极夜」：深靛长夜，极光青绿做点睛。
// 与十套纯配色方案不同，本方案带 themeSkin:'polar'——底栏图标换极地装备、氛围层落雪/极光都吃这个开关；
// 其余方案不带该键，applyScheme「缺键写默认」自动洗回 'default'，切走零残影（二〇二批管线复用）。
// 路径常量放本模块不进 themeAssets.ts：与一一二三像素田园窗错车，两窗零共享文件。
// 本模块保持零依赖：契约测试用 node --test 直接加载真数据核形状与对比度门禁。

// 二五七〇批·用户直令：主题方案的壁纸/图标类素材改由图像模型按用户参考图风格生成。
// 二九六〇批·用户复评「v2太像手账、缺科考」→ v3全面换科考元素。
// 三四八〇批·用户三评「v3是风景图，要艺术加工但不往手账加工」+点名开源技能必用 → v4八技能融合：
// 纸刊海报纪律（gc-minimal-zine/scene-distillation：大留白+单强调色）、观测标记语法
// （photo-abstract-editorial/travel-photo-abstraction：每一笔可溯源）、像素遥测条（TaiT-CRT：
// 粗方像素+限色+条内扫描线）、干墨圆章（make-photo-stamp-archive：POLAR RECORD 环文）。
// 三五六〇批·用户四评「v4是实物转手绘+在旧图上改，很多元素没有、不好看」→ v5「考察野簿
// 手绘图版」：整页研究小品拼版（风格锚=用户参考图02/03/07内页老式钢笔蚀刻/雪橇犬队墨线画
// 基因，文具邮票件零借用），笔触定式确立。
// 三六〇〇批·用户五评「v5太乱，排版布局还不如前面的」→ v6收敛：v5手绘笔触×极简排版
// （恰一个主小品+两个辅助标记+约七成留白），排版纪律确立。
// 三七〇〇批·用户六评「没有冰川雪山的感觉」+新参考09/10/11 → v7冰川雪山主角
// （参考图11平涂分层图形山体语法+等高线飘带+罗盘），冰川雪山主体地位确立。
// 三七五〇批·用户七评「元素生硬、无呼吸感、科考元素没有」→ v8两条自省定则：元素入画
// （废贴纸叠层，科考元素改画中实物）+呼吸感（雾中雪山+水彩留白），但走成了纯水彩画。
// 三八四〇批·用户八评「用参考图的元素、美学风格、设计的感觉」→ v9编辑海报设计语言
// （参考图09/11双锚直喂：图形山脊/等高线标注/网点肌理/蚀刻雪橇犬队/档案底色），
// 但组回了「前景犬队→中景基地→远景雪山」的风景透视场景。
// 三九一〇批·纯几何冰川切面视觉规范→
// v10平面构成定式+两条用户铁律入规范：**【禁人像】【禁风景画场景】**——
// 参考图09/11本就不是风景：是平面构成海报（山=被画幅裁切的图形色带、元素=纸面上
// 摆布的设计对象、无天无地无地平线无透视）。v10照此重构：
// 昼=冰白纸面+对角冰川山脊图形带（平涂分层+下缘网点消融的图形收边）+等高线微标注+
// 星图小罗盘+虚线路线三橙旗引向无人科考站蚀刻小图（穹顶/双橙屋/格构塔，零人物）+
// 雪橇犬纯线稿装饰条（空雪橇无驭手）+橙罗盘圆章+花体签线；
// 夜=深靛纸面+月光山脊图形带+极光图形彩带（竖笔触玉绿品红、零辉光）+等高线穿疏星+
// 流星线+白墨无人科考站（暖橙窗点+塔顶红灯+穹顶垂直细光束线）+星图盘+淡章签线。
// 编辑海报语言（3840）/呼吸感（3750）/冰川雪山主体（3700）/蚀刻笔触（3560）全承继。
// 四〇二〇批·用户十评「等高线和波点运用得挺好；但还是丑——考察站/冰川/雪山不要这么
// 具象化，多用抽象，要有1999游戏里苏联元素工业风格的感觉」→ v11 抽象构成主义定式：
// 全画面禁具象（站/屋/穹顶/写实山川全撤），只留纯几何——硬边三角面+对角色带（网点
// 消融收边）作极地山脊的几何回声；雷达刻度盘（十字准线+扫掠楔）、格构桅杆抽成纯线稿
// 图解、虚线矢量线+红色几何标记、伪西里尔模板喷字块（不可读）、像素抖动斑块（复古
// 终端）、苏维埃红楔子点睛、圆章内红星描边+「1999」暗扣用户点名的年代感。
// 等高线+波点两元素经用户十评点好，升为主角保留。丝网/理索印刷糙感+套印错位。
// 1080×1620 webp，日245,092B（q72）/夜256,286B（q78），门内。（v11 工艺账，存档）
// 四七五〇批·用户十一评（0813 12:04 任务板N14）：「目前做得太丑、背景图不对——要极地科考
// 元素那种；不只换背景图和配色，图标也要换很多」→ v12「科考装备图鉴」定式：
// v11 纯几何抽象把科考叙事全抽没了——修法不是回头画风景（禁人像/禁风景画/禁具象站房雪山
// 三法照守），而是把「装备图解」立为主角：苏式设备目录版面——雷达盘、雪晶结晶学图版
// （六方晶系轴注记）、风速计+经纬仪、冰芯钻+地层柱、格构无线电桅、履带雪地车标注蓝图、
// 空载货运雪橇、仪器木箱油桶（图解≠场景：全部是纸面上的技术制图，无天无地无透视）；
// 等高线+波点信任元素照守主角位；红星圆章+「1999」+伪西里尔图签栏点睛。夜版同一目录讲
// 极夜篇：哑光极光幔（零辉光）+星座流星线+桅顶红灯点+CRT绿遥测条。昼夜成对同故事。
// 新工艺纪律【安全区】：一切要件收进画幅中央70%宽（手机 cover 显示左右各裁约15%，贴边
// 构图会被裁没）；中带留白照守（壁纸给正文让路）。配色随批「纸暖墨蓝」：昼面从冰蓝纸
// 调暖为米纸调（匹配 v12 暖纸面），墨蓝/冰蓝/探险橙三系原样不动——组件冰感由墨色系承担。
// 1080×1620 webp，日267,422B（q80）/夜249,176B（q84），门内。SVG、v2~v11 十一代全部
// 留档原位不删，回滚只需把下面两行指回对应文件。
// 五八四三批·用户最终定稿：v19 直接采用用户制作的白天图，并以它作为唯一构图底稿生成夜版。
// 两张统一为 1702×3698：山脉、冰湖、右侧冰墙、地图投影线、虚线、撕纸、点阵与所有裁切位置
// 一一对应；夜版只改变极夜光色。用户原先那张较短夜图不接入。v12~v18 与 SVG 均留档可回退。
export const POLAR_RECORD_DAY_WALLPAPER = '/theme-assets/polar-record-day-v19.webp';
export const POLAR_RECORD_NIGHT_WALLPAPER = '/theme-assets/polar-record-night-v19.webp';

export const POLAR_RECORD_SCHEME_DATA: Record<string, any> = {
  themeSkin: 'polar',
  themeColors: {
    // 四七五〇批「纸暖墨蓝」：昼面米纸调对齐 v12 暖纸壁纸；墨/冰蓝/橙三系原样。
    cream: '#F2F0E7', 'cream-dark': '#E5E1D2', 'subpage-bg': '#F1EFE6', 'tavern-bg': '#F2F0E7',
    'card-bg': '#FAF8F1', 'tile-bg': '#FAF8F1', 'tile-border': '#FFFFFF', 'tile-label': '#48627A',
    'dock-bg': '#F4F2E9', 'dock-border': '#FFFFFF', 'modal-bg': '#F2F0E7', 'modal-border': '#FFFFFF',
    'chat-page-bg': '#F2F0E7', 'chat-top-bg': '#E5E1D2', 'chat-bottom-bg': '#F4F2E9',
    'chat-drawer-bg': '#EFEDE2', 'chat-input-bg': '#F7F5EC', 'status-bar-bg': '#E5E1D2',
    'bar-top-bg': '#E5E1D2', 'theme-tab-bg': '#E9E5D8', 'floating-action': '#C2622F',
    'roam-main': '#C2622F', 'settings-main': '#C2622F', 'send-btn': '#B95A2B', 'nav-orb': '#F1EFE6',
    'orb-ring': '#FFFFFF', 'orb-inner-ring': '#F0B490', 'roam-cta': '#D06A34',
    'star-decor': '#FFFFFF', brown: '#243B4F', 'brown-light': '#54708A', 'text-bright': '#1C3242',
    accent: '#2F6D96', 'accent-dim': '#265877',
    'rose-warm': '#B08A94', 'rose-deep': '#8A6472', lavender: '#8E9DBE', 'lavender-light': '#E2E9F1',
    mint: '#6FB4AC', peach: '#D89A6E', sky: '#6FA8CC', gold: '#B29A6E', 'gold-light': '#E8E4D2',
    amber: '#C08A50', maple: '#9A7A66', sage: '#8AA89E', rust: '#B26844', autumn: '#A88968', 'warm-gray': '#93A0AC',
  },
  textColors: { 'page-title': '#243B4F' },
  bubbleColors: {
    userBg: '#D9E9F4', userText: '#243B4F', userBorder: 'rgba(255, 255, 255, 0.5)',
    assistantBg: '#F6F9FB', assistantText: '#243B4F', assistantBorder: 'rgba(255, 255, 255, 0.5)',
  },
  themeColorsNight: {
    cream: '#0F1826', 'cream-dark': '#0A111D', 'subpage-bg': '#101927', 'tavern-bg': '#101927',
    'card-bg': '#1A2738', 'tile-bg': '#1D2B3E', 'tile-border': '#35485E', 'tile-label': '#B6C9DA',
    'dock-bg': '#0C1420', 'dock-border': '#2F425A', 'modal-bg': '#162232', 'modal-border': '#3A4E66',
    'chat-page-bg': '#0F1826', 'chat-top-bg': '#0A111D', 'chat-bottom-bg': '#141F2E',
    'chat-drawer-bg': '#111B29', 'chat-input-bg': '#1F2E42', 'status-bar-bg': '#0A111D',
    'bar-top-bg': '#0A111D', 'theme-tab-bg': '#182636', 'floating-action': '#63D3B8',
    'roam-main': '#8CCFC0', 'settings-main': '#8CCFC0', 'send-btn': '#5BBBA4', 'nav-orb': '#1D2B3E',
    'orb-ring': '#9FD8CB', 'orb-inner-ring': '#5BBBA4', 'roam-cta': '#6FDCC1',
    'star-decor': '#E9FBF4', brown: '#DCEAF2', 'brown-light': '#93AABE', 'text-bright': '#F0F7FA',
    accent: '#71D6BC', 'accent-dim': '#55AB96',
    'rose-warm': '#C0A0AC', 'rose-deep': '#997486', lavender: '#A2B2D6', 'lavender-light': '#33445A',
    mint: '#7FDCC6', peach: '#DCAE86', sky: '#7FBCE0', gold: '#C4B088', 'gold-light': '#44525E',
    amber: '#CCA26A', maple: '#A88E7E', sage: '#96C2B2', rust: '#C08258', autumn: '#B29C80', 'warm-gray': '#9AA8B6',
  },
  textColorsNight: { 'page-title': '#DCEAF2' },
  bubbleColorsNight: {
    userBg: '#1E3A4A', userText: '#EFF7FA', userBorder: 'rgba(198, 236, 224, 0.3)',
    assistantBg: '#1A2738', assistantText: '#E6F0F6', assistantBorder: 'rgba(196, 220, 238, 0.26)',
  },
  cardBorderColorDay: 'rgba(255, 255, 255, 0.75)',
  cardBorderColorNight: 'rgba(170, 214, 200, 0.3)',
  cardBorderWidth: 1,
  cardOpacity: 0.66, cardBgOpacity: 0.3, tileOpacity: 0.68, tileLabelOpacity: 0.96, dockOpacity: 0.66,
  bubbleAlpha: 0.54, barAlpha: 0.6, chatInputAlpha: 0.5,
  bubbleBlurPx: 13, barBlurPx: 18, chatInputBlurPx: 14, tileBlurPx: 16, cardBlurPx: 18,
  spaceCardMixPct: 0.52, spaceCardBlurPx: null, // 三七八〇批：空间磨砂两键随正本自带（与薄荷同基线）
  spaceBgBlurHomePx: 8, spaceBgBlurDetailPx: 24,
  bubbleShadowStrength: 1, cardShadowStrength: 1,
  watermarkDayOpacity: 0.3, watermarkNightOpacity: 0.22,
  imageBlurDay: {}, imageBlurNight: {},
  chatBackground: POLAR_RECORD_DAY_WALLPAPER,
  pageBackgrounds: {
    'page-bg-home': POLAR_RECORD_DAY_WALLPAPER,
    'page-bg-space': POLAR_RECORD_DAY_WALLPAPER,
    'page-bg-roaming': POLAR_RECORD_DAY_WALLPAPER,
    'page-bg-settings': POLAR_RECORD_DAY_WALLPAPER,
  },
  cardBackgrounds: {}, topBarBackground: '', bottomBarBackground: '',
  imagesNight: {
    'chat-bg': POLAR_RECORD_NIGHT_WALLPAPER,
    'page-bg-home': POLAR_RECORD_NIGHT_WALLPAPER,
    'page-bg-space': POLAR_RECORD_NIGHT_WALLPAPER,
    'page-bg-roaming': POLAR_RECORD_NIGHT_WALLPAPER,
    'page-bg-settings': POLAR_RECORD_NIGHT_WALLPAPER,
  },
  chatTopBarImg: '', chatTopBarOpacity: 1, chatBottomBarImg: '', chatBottomBarOpacity: 1,
};
