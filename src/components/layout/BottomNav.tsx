import { LinenButton, LinenHome, LinenRoam, LinenSpace, LinenSettings } from '../../utils/linenIcons';
import { useState, useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Boxes, Check, CirclePlus, Compass, Fence, Footprints, Gem, Grid3x3, Home, House, Minus, Pencil, Plus,
  Route, Settings, Shovel, SlidersHorizontal, Smartphone, Square, Tent, Tractor, Warehouse, Wrench, X,
} from 'lucide-react';
import { useAppStore, effSlotImg } from '../../stores/appStore';
import { useRoamStore } from '../../stores/roamStore';
import {
  COMPACT_NAV_BUTTON_SIZE,
  compactNavAuxiliaryLayout,
  compactNavArcLayout,
  compactNavVisualOrderReversed,
  clampCompactNavPixels,
  readCompactNavSafeTop,
  resolveCompactNavPosition,
  storeCompactNavPosition,
  type CompactNavPixelPosition,
} from '../../utils/compactNavPosition';
import { SPACE_FEATURE_GROUPS, SPACE_FEATURES, featureIcon } from '../../utils/spaceFeatureRegistry';
import { ThemeBackgroundLayer } from '../ThemeBackgroundLayer';
import { getPhonePlayStatus, stopAllPhonePlay } from '../../utils/phonePlay';
import { roleThemeValue, useActiveRoleThemeData } from '../../utils/roleTheme';

// v5 ins韩风悬浮胶囊 dock：距屏幕左右/底留边、大圆角、白亮磨砂（夜间深玻璃）、纯图标
// （激活/漫游一律无小圆点；0816 起图标只由当前页高亮，漫游状态由边框环绕星表达）。
// 保留：body.kb-open 隐藏（靠 .bottom-nav-safe）、漫游中横幅、自定义底栏背景（bottomBarBackground）。
// v5.1：垫底的 bar-surface 长方形已去掉——只剩悬浮胶囊；主 tab 页 dock 绝对定位浮在页面上。

const LINEN_LEFT_TABS = [
  { id: 'home', label: '主页', icon: LinenHome },
  { id: 'roaming', label: '漫游', icon: LinenRoam },
] as const;
const LINEN_RIGHT_TABS = [
  { id: 'space', label: '空间', icon: LinenSpace },
  { id: 'settings', label: '设置', icon: LinenSettings },
] as const;

const LEFT_TABS = [
  { id: 'home', label: '主页', icon: Home },
  { id: 'roaming', label: '漫游', icon: Compass },
] as const;

const RIGHT_TABS = [
  { id: 'space', label: '空间', icon: Grid3x3 },
  { id: 'settings', label: '设置', icon: Settings },
] as const;

// 一二二〇批·极地记录（themeSkin='polar'）图标换装：主页=营地帐篷、漫游=雪地足迹、
// 空间=物资箱、设置=维护扳手；中央聊天钮四芒星换六芒雪花（见 SoftSnowflake）。
// 只换 icon 不换 id/label/顺序——语义与可达性文案纹丝不动，换回其他方案立即还原。
const POLAR_LEFT_TABS = [
  { id: 'home', label: '主页', icon: Tent },
  { id: 'roaming', label: '漫游', icon: Footprints },
] as const;

const POLAR_RIGHT_TABS = [
  { id: 'space', label: '空间', icon: Boxes },
  { id: 'settings', label: '设置', icon: Wrench },
] as const;

// 五〇三〇批·像素农场（themeSkin='farm'）图标换装：主页=院门栅栏、漫游=下地拖拉机、
// 空间=谷仓仓库、设置=农具铁锹；中央聊天钮四芒星换像素太阳（见 PixelSun）。
// 与极地同规矩：只换 icon 不换 id/label/顺序，换回其他方案立即还原。
const FARM_LEFT_TABS = [
  { id: 'home', label: '主页', icon: Fence },
  { id: 'roaming', label: '漫游', icon: Tractor },
] as const;

const FARM_RIGHT_TABS = [
  { id: 'space', label: '空间', icon: Warehouse },
  { id: 'settings', label: '设置', icon: Shovel },
] as const;

const CELESTIAL_LEFT_TABS = [
  { id: 'home', label: '主页', icon: House },
  { id: 'roaming', label: '漫游', icon: Route },
] as const;

const CELESTIAL_RIGHT_TABS = [
  { id: 'space', label: '空间', icon: Gem },
  { id: 'settings', label: '设置', icon: SlidersHorizontal },
] as const;

// 一〇五〇批：五八八→九四〇的"展开期顶部 chrome 接管"整条流水线（预合成公式、
// 壁纸顶带采样、代次防串、Layout 留档补回）拆除。病根不在色值精度，在设计本身：
// 视口外系统条只认一枚实色，而透明顶栏底下是纹理画面，实色对纹理永远有可见接缝，
// 且部分 iOS 会话级缓存首枚 theme-color，动态接管在这些机器上从未生效过。
// theme-color/html 底色展开期一个字节都不动——这条一四三〇继续锁死。
// 一四三〇批（用户 2026-08-12 16:23 定案）：展开期「只有按钮本身清晰，其余一切
// （包括顶部系统状态条/顶栏）都进模糊层」——一〇五〇「顶部与正常态逐像素相同」
// 与一二九〇「顶栏克隆钉原位」两代口径按用户原话一并作废；#root 整面 blur，
// 压暗遮罩铺满整屏，清晰豁免只留悬浮球与花瓣（compact-nav-layer 前景件）。

function SoftFourStar({ size = 22, className = '', style }: { size?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} style={style}>
      <path
        d="M12 2 C12.5 8 8 12 2 12 C8 12.5 12.5 16 12 22 C12 16 16 12.5 22 12 C16 12 12 8 12 2Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

// 一二二〇批：极地记录皮肤的六芒雪花（描边型，带小分叉）。四芒星的所有落点
// （中央聊天钮/漫游横幅/收纳球漫游徽标）在 polar 皮肤下都换成它。
function SoftSnowflake({ size = 22, className = '', style }: { size?: number; className?: string; style?: CSSProperties }) {
  const arm = 'M12 2.6v18.8M9.6 5.4 12 7.8l2.4-2.4M9.6 18.6 12 16.2l2.4 2.4';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} style={style}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none">
        <path d={arm} />
        <path d={arm} transform="rotate(60 12 12)" />
        <path d={arm} transform="rotate(120 12 12)" />
      </g>
    </svg>
  );
}

// 五〇三〇批：像素农场皮肤的像素太阳（方芯+八向阶梯短芒，fill=currentColor 随主题走）。
// 四芒星的所有落点（中央聊天钮/漫游横幅/收纳球漫游徽标）在 farm 皮肤下都换成它。
function PixelSun({ size = 22, className = '', style }: { size?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} style={style}>
      <g fill="currentColor" stroke="none">
        <rect x="9" y="9" width="6" height="6" />
        <path d="M11 3h2v3h-2zM11 18h2v3h-2zM3 11h3v2H3zM18 11h3v2h-3z" />
        <path d="M5.5 7 7 5.5l2.1 2.1-1.5 1.5zM15 7.6 17.1 5.5 18.6 7l-2.1 2.1zM5.5 17 7.6 14.9l1.5 1.5L7 18.5zM14.9 16.4l1.5-1.5 2.1 2.1-1.5 1.5z" />
      </g>
    </svg>
  );
}

function CrescentStar({ size = 22, className = '', style }: { size?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} style={style}>
      <path d="M15.8 3.2a8.8 8.8 0 1 0 4.9 14.1 8 8 0 1 1-4.9-14.1Z" fill="currentColor" />
      <path d="m18.7 5.1.55 1.42 1.42.55-1.42.55-.55 1.42-.55-1.42-1.42-.55 1.42-.55Z" fill="currentColor" />
    </svg>
  );
}

export function BottomNav() {
  const roleTheme = useActiveRoleThemeData();
  const currentPage = useAppStore((s) => s.currentPage);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const setPage = useAppStore((s) => s.setPage);
  // 一二二〇批：极地记录皮肤开关——图标换装（帐篷/足迹/物资箱/扳手+雪花），语义与布局零变化
  const globalThemeSkin = useAppStore((s) => s.themeSkin);
  const activeThemeSkin = roleThemeValue(roleTheme, 'themeSkin', globalThemeSkin);
  const polarSkin = activeThemeSkin === 'polar';
  // 五〇三〇批：像素农场皮肤第三席（栅栏/拖拉机/谷仓/铁锹+像素太阳），同规矩零布局变化
  const farmSkin = activeThemeSkin === 'farm';
  const celestialSkin = activeThemeSkin === 'celestial';
  const linenSkin = activeThemeSkin === 'linen';
  const leftTabs = linenSkin ? LINEN_LEFT_TABS : celestialSkin ? CELESTIAL_LEFT_TABS : farmSkin ? FARM_LEFT_TABS : polarSkin ? POLAR_LEFT_TABS : LEFT_TABS;
  const rightTabs = linenSkin ? LINEN_RIGHT_TABS : celestialSkin ? CELESTIAL_RIGHT_TABS : farmSkin ? FARM_RIGHT_TABS : polarSkin ? POLAR_RIGHT_TABS : RIGHT_TABS;
  const NavStarGlyph = linenSkin ? LinenButton : celestialSkin ? CrescentStar : farmSkin ? PixelSun : polarSkin ? SoftSnowflake : SoftFourStar;
  const iconSkin = linenSkin ? ('linen' as const) : celestialSkin ? ('celestial' as const) : farmSkin ? ('farm' as const) : polarSkin;
  const compactBottomNav = useAppStore((s) => s.compactBottomNav);
  const compactNavPosition = useAppStore((s) => s.compactNavPosition);
  const setCompactNavPosition = useAppStore((s) => s.setCompactNavPosition);
  const compactNavShortcuts = useAppStore((s) => s.compactNavShortcuts);
  const setCompactNavShortcuts = useAppStore((s) => s.setCompactNavShortcuts);
  const [compactOpen, setCompactOpen] = useState(false);
  const [shortcutModalOpen, setShortcutModalOpen] = useState(false);
  const [shortcutEditing, setShortcutEditing] = useState(false);
  const [shortcutDraft, setShortcutDraft] = useState<string[]>([]);
  const [phoneSessions, setPhoneSessions] = useState<Array<{ status: 'active' | 'deciding' | 'paused' | 'stopped' }>>([]);
  const [phoneStopping, setPhoneStopping] = useState(false);
  // 七八四批（六连③）：viewport 里带上系统条实高，球/花瓣的纵向钳制不再让任何一员滑进
  // iOS 26 视口外系统条底下被“顶部块”盖住；浏览器/桌面 inset=0 时一切照旧。
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === 'undefined' ? 390 : window.innerWidth,
    height: typeof window === 'undefined' ? 844 : window.innerHeight,
    safeTop: readCompactNavSafeTop(),
  }));
  const [compactButtonPosition, setCompactButtonPosition] = useState<CompactNavPixelPosition>(() =>
    resolveCompactNavPosition(
      compactNavPosition,
      typeof window === 'undefined' ? 390 : window.innerWidth,
      typeof window === 'undefined' ? 844 : window.innerHeight,
      currentPage === 'chat',
      readCompactNavSafeTop(),
    ),
  );
  const compactDrag = useRef<null | {
    pointerId: number;
    startX: number;
    startY: number;
    origin: CompactNavPixelPosition;
    last: CompactNavPixelPosition;
    moved: boolean;
    target: HTMLButtonElement;
    cleanup: () => void;
  }>(null);
  const suppressCompactClick = useRef(false);
  // dock 背景图白天/夜晚各一套（imagesNight['bar-bottom']：没设=跟随白天，'none'=夜晚不用图）
  const globalBottomBarBackground = useAppStore((s) => s.bottomBarBackground);
  const globalImagesNight = useAppStore((s) => s.imagesNight);
  const globalDockOpacity = useAppStore((s) => s.dockOpacity);
  const activeDark = useAppStore((s) => s.darkMode === 'dark');
  const activeImagesNight = roleThemeValue(roleTheme, 'imagesNight', globalImagesNight);
  const bottomBarBackground = effSlotImg(roleThemeValue(roleTheme, 'bottomBarBackground', globalBottomBarBackground), activeImagesNight?.['bar-bottom'], activeDark);
  const dockOpacity = roleThemeValue(roleTheme, 'dockOpacity', globalDockOpacity); // dock 背景图透明度（主题定制里调）
  // 底栏中央聊天钮颜色（主题定制"聊天按钮(底栏)"）：白天/夜晚各存各的，没自定义走默认茶金渐变
  const globalThemeColors = useAppStore((s) => s.themeColors);
  const globalThemeColorsNight = useAppStore((s) => s.themeColorsNight);
  const activeThemeColors = roleThemeValue(roleTheme, 'themeColors', globalThemeColors);
  const activeThemeColorsNight = roleThemeValue(roleTheme, 'themeColorsNight', globalThemeColorsNight);
  const navOrbColor = (activeDark ? activeThemeColorsNight : activeThemeColors)?.['nav-orb'];
  // 二六〇〇批（用户 8-13 02:3x"底部UI在聊天页也应该是悬浮磨砂半透明的，但它不是半透明"）：
  // 一七八/四〇九批曾让聊天页 dock 跟随「聊天底栏」做行内同色合成（与输入圆卡一致）。
  // 实测薄荷冰川夜档：聊天底栏 #66738A@0.6 盖在亮水纹上是一块闷板，而其他页 dock 走
  // .nav-dock 的「UI栏dock颜色」#8A96AB@0.6——同一枚胶囊两页两种材质。用户裁决=全站一致：
  // dock 的行内底色与条件磨砂特判整套撤除，聊天页与主页共用 .nav-dock（含实底/磨砂变体）
  // 唯一合成；输入圆卡仍走「聊天底栏」不动（四〇八契约随批对新，锁"永不回流"）。
  const isDarkMode = useAppStore((s) => s.darkMode === 'dark');
  const roamActive = useRoamStore((s) => s.roamActive);
  const roamTotal = useRoamStore((s) => s.roamTotal);
  const roamStartTs = useRoamStore((s) => s.roamStartTs);
  const activeRoamSessions = useRoamStore((s) => s.activeSessions);
  const stopRoam = useRoamStore((s) => s.stopRoam);
  const stopRoamFor = useRoamStore((s) => s.stopRoamFor);
  const currentRoamSession = activeRoamSessions.find((session) => session.aiId === currentAiId) || activeRoamSessions[0];
  const isRoaming = roamActive || activeRoamSessions.length > 0;
  const displayRoamTotal = currentRoamSession?.total ?? roamTotal;
  const stopRoamAiId = currentRoamSession?.aiId;
  const stopDisplayedRoam = () => {
    // 悬浮球可能显示的是“别的角色仍在服务器漫游”，此时本地 roamBackend=false。
    // 指定会话必须走 stopRoamFor 才会真的发停止请求；并立即收起花瓣，给点击明确反馈。
    if (stopRoamAiId) stopRoamFor(stopRoamAiId);
    else stopRoam();
    setCompactOpen(false);
  };

  // 漫游时每 30 秒重渲一次，让"已漫游时长"跳动（分钟级足够）
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!isRoaming) return;
    const id = setInterval(() => forceTick((n) => n + 1), 30000);
    return () => clearInterval(id);
  }, [isRoaming]);
  useEffect(() => {
    setCompactOpen(false);
    setShortcutModalOpen(false);
    setShortcutEditing(false);
  }, [currentPage, compactBottomNav]);
  useEffect(() => {
    const root = document.documentElement;
    // “其他”弹窗自己有独立的整屏磨砂层；它打开时必须撤掉花瓣导航对 #root 的
    // pointer-events 禁用，否则 iOS 上一旦弹窗触摸层失配，整个页面会像死机一样。
    const open = compactBottomNav && compactOpen && !shortcutModalOpen;
    root.style.removeProperty('--app-compact-chrome-color');
    // 一〇五〇批：theme-color/html 底色在展开期零写入（五八八→九四〇的接管流水线
    // 已拆，见文件头注释），这一条不回退。
    // 一四三〇批（用户 2026-08-12 16:23 定案，作废一二九〇「顶栏克隆钉原位保持清晰」）：
    // 展开期只有悬浮球和花瓣本身清晰，其余一切——包括 .app-status-bar/.chat-topbar
    // 在内的整个 #root——统一进 blur(8px) 模糊层。一〇五〇的顶栏底边测量/压暗起始线
    // 变量与一二九〇的克隆机械整套拆除，展开收敛为纯类切换。
    // 一四八〇批·系统条封印（用户 19:54 定案，禁改）：展开期零压暗、零 chrome 写入。
    // 视口外系统条由 iOS 自绘（取 body 底色），压暗压不到它、theme-color 部分机型
    // 会话级缓存改不动它——唯一稳法是让视口顶部保持与它逐像素同色：纯 blur 保实色
    // + #root 缩放锚点 50% 0（见 index.css）。压暗/克隆/测量/接管四代方案全部禁复活。
    if (open) {
      root.classList.add('compact-nav-open');
      return () => {
        root.classList.remove('compact-nav-open');
      };
    }
    root.classList.remove('compact-nav-open');
  }, [compactBottomNav, compactOpen, shortcutModalOpen]);
  useEffect(() => {
    if (!compactBottomNav) { setPhoneSessions([]); return; }
    let disposed = false;
    const refreshPhone = async () => {
      if (document.hidden) return;
      const status = await getPhonePlayStatus(true);
      if (!disposed && status.reachable !== false) setPhoneSessions(status.sessions || []);
    };
    void refreshPhone();
    const timer = window.setInterval(() => { void refreshPhone(); }, 6000);
    const onVisible = () => { if (!document.hidden) void refreshPhone(); };
    window.addEventListener('pgy-phone-play-changed', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('pgy-phone-play-changed', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [compactBottomNav]);
  useEffect(() => {
    // iOS reports the keyboard as a height-only resize. Re-normalizing the
    // saved compact-nav position against that temporary height makes the orb
    // jump when the keyboard opens and jump back when it closes. Its physical
    // position should remain stable; only width/orientation changes require a
    // new screen geometry.
    const viewportRef = { width: window.innerWidth, height: window.innerHeight };
    const syncViewport = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const orientationChanged = Math.abs(width - viewportRef.width) >= 48;
      if (!orientationChanged) return;
      viewportRef.width = width;
      viewportRef.height = height;
      setViewport({ width, height, safeTop: readCompactNavSafeTop() });
    };
    const syncOrientation = () => {
      viewportRef.width = window.innerWidth;
      viewportRef.height = window.innerHeight;
      setViewport({ width: viewportRef.width, height: viewportRef.height, safeTop: readCompactNavSafeTop() });
    };
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncOrientation);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncOrientation);
    };
  }, []);
  useEffect(() => {
    // 六五七批（与七八四批同题合流）：iOS 26 把顶栏（.app-status-bar/.chat-topbar，
    // 自带 backdrop-filter）提升成独立合成面后，它与球的绘制顺序不吃 z-index——
    // 球停进"顶栏整条"底下同样会被盖住，光避开系统条那一段不够。这里量出顶栏真实
    // 底边（含安全区），把 viewport.safeTop 升格为 max(系统条探针, 顶栏底边-6)：
    // 量不到顶栏（极简聊天模式/异常布局）时回退七八四批的纯系统条口径，行为不缩水。
    if (!compactBottomNav) return;
    const measure = () => {
      const bar = document.querySelector('.app-status-bar, .chat-topbar');
      const bottom = bar ? bar.getBoundingClientRect().bottom : 0;
      const barInset = bottom > 0 && bottom < window.innerHeight * 0.5 ? Math.round(bottom) - 6 : 0;
      const next = Math.max(readCompactNavSafeTop(), barInset);
      setViewport((v) => (v.safeTop === next ? v : { ...v, safeTop: next }));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [compactBottomNav, currentPage, viewport.width, viewport.height]);
  useEffect(() => {
    if (compactDrag.current) return;
    setCompactButtonPosition(resolveCompactNavPosition(
      compactNavPosition,
      viewport.width,
      viewport.height,
      currentPage === 'chat',
      viewport.safeTop,
    ));
  }, [compactNavPosition, currentPage, viewport.width, viewport.height, viewport.safeTop]);
  useEffect(() => () => compactDrag.current?.cleanup(), []);
  const elapsedSec = roamStartTs ? Math.max(0, Math.floor((Date.now() - roamStartTs) / 1000)) : 0;
  const fmtElapsed = (s: number) => { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return h > 0 ? `${h}时${m}分` : `${m}分`; };

  const MAIN_IDS = ['home', 'roaming', 'chat', 'space', 'settings'];
  const activeTab = MAIN_IDS.includes(currentPage) ? currentPage : 'space';

  // 纯图标 tab：当前项＝图标加重上色，不放文字（干净为先）。
  // 三六六〇批（用户0813直令）：底栏任何东西下面都不要小圆点——激活态圆点拆除，
  // 激活只靠颜色+笔画加重表达；运行状态不得越权点亮漫游 tab，只有当前页面的图标高亮。
  // 漫游动态状态只由悬浮球花瓣边框上的环绕星和 dock 上方状态横条表达。
  const renderTab = (tab: { id: string; label: string; icon: any }) => {
    const Icon = tab.icon;
    const isActive = activeTab === tab.id;
    return (
      <button
        key={tab.id}
        onClick={() => setPage(tab.id)}
        aria-label={tab.label}
        title={tab.label}
        className={`relative flex items-center justify-center w-[52px] h-[52px] rounded-full transition-all ${
          isActive ? 'text-accent' : 'text-brown-light/40 active:text-brown-light/60'
        }`}
      >
        <Icon size={24} strokeWidth={isActive ? 1.9 : 1.4} />
      </button>
    );
  };

  const isChatActive = activeTab === 'chat';
  const phonePlaying = phoneSessions.some((session) => session.status === 'active' || session.status === 'deciding');
  const phoneStoppable = phoneSessions.some((session) => session.status !== 'stopped');
  const compactPrimaryTabs = [
    leftTabs[0],
    leftTabs[1],
    { id: 'chat', label: '聊天', icon: null },
    rightTabs[0],
    rightTabs[1],
  ] as const;
  const selectedShortcutIds = shortcutEditing ? shortcutDraft : compactNavShortcuts;
  const selectedShortcuts = SPACE_FEATURES.filter((shortcut) => selectedShortcutIds.includes(shortcut.id));
  const compactArc = compactNavArcLayout(compactButtonPosition, viewport.width, viewport.height, compactPrimaryTabs.length, viewport.safeTop);
  const compactTabsReverseVisualOrder = compactNavVisualOrderReversed(compactArc);
  const compactTriggerCenter = {
    x: compactButtonPosition.x + COMPACT_NAV_BUTTON_SIZE / 2,
    y: compactButtonPosition.y + COMPACT_NAV_BUTTON_SIZE / 2,
  };
  const compactOrbDockedRight = compactButtonPosition.x >= viewport.width - COMPACT_NAV_BUTTON_SIZE - 8;
  // 五个主入口占外半环；“其他 / 手机 / 漫游停止”复用同一朝向判断组成内环。
  // 整组按屏幕边角自动翻转/回夹，32px小球之间始终再留16px，不再写死成会重叠的±27px。
  const compactAuxiliary = compactNavAuxiliaryLayout(compactArc, compactButtonPosition, viewport.width, viewport.height, 3, viewport.safeTop);
  const compactOtherPoint = compactAuxiliary.items[0];
  const compactPhoneControlPoint = compactAuxiliary.items[1];
  const compactRoamControlPoint = compactAuxiliary.items[2];

  const stopPhoneFromOrb = async () => {
    if (!phoneStoppable || phoneStopping) return;
    setPhoneStopping(true);
    // 先收掉呼吸态，服务器的同一幂等停止口随后会同时通知worker取消正在执行的步骤。
    setPhoneSessions([]);
    await stopAllPhonePlay();
    setPhoneStopping(false);
    const status = await getPhonePlayStatus(true);
    if (status.reachable !== false) setPhoneSessions(status.sessions || []);
  };

  const openShortcut = (page: string) => {
    setPage(page);
    setShortcutModalOpen(false);
    setShortcutEditing(false);
    setCompactOpen(false);
  };

  const openShortcutModal = () => {
    // 弹窗与花瓣导航互斥：不要让下层整屏 overlay 留着继续争抢 iOS 手势。
    setCompactOpen(false);
    setShortcutEditing(false);
    setShortcutDraft(compactNavShortcuts);
    setShortcutModalOpen(true);
  };

  const closeShortcutModal = () => {
    setCompactOpen(false);
    setShortcutEditing(false);
    setShortcutDraft(compactNavShortcuts);
    setShortcutModalOpen(false);
  };

  const toggleShortcut = (page: string) => {
    setShortcutDraft((draft) => draft.includes(page)
      ? draft.filter((item) => item !== page)
      : [...draft, page]);
  };

  const startShortcutEditing = () => {
    setShortcutDraft(compactNavShortcuts);
    setShortcutEditing(true);
  };

  const confirmShortcutEditing = () => {
    setCompactNavShortcuts(shortcutDraft);
    setShortcutEditing(false);
    setShortcutModalOpen(false);
  };

  const startCompactDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    suppressCompactClick.current = false;
    const pointerId = event.pointerId;
    const target = event.currentTarget;
    const handlePointerMove = (nativeEvent: PointerEvent) => moveCompactDrag(nativeEvent);
    const handlePointerUp = (nativeEvent: PointerEvent) => finishCompactDrag(nativeEvent);
    const handlePointerCancel = (nativeEvent: PointerEvent) => cancelCompactDrag(nativeEvent);
    const cleanup = () => {
      window.removeEventListener('pointermove', handlePointerMove, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
      window.removeEventListener('pointercancel', handlePointerCancel, true);
    };
    compactDrag.current?.cleanup();
    compactDrag.current = {
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: compactButtonPosition,
      last: compactButtonPosition,
      moved: false,
      target,
      cleanup,
    };
    window.addEventListener('pointermove', handlePointerMove, { capture: true, passive: false });
    window.addEventListener('pointerup', handlePointerUp, true);
    window.addEventListener('pointercancel', handlePointerCancel, true);
    target.setPointerCapture(pointerId);
  };

  const moveCompactDrag = (event: PointerEvent) => {
    const drag = compactDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && dx * dx + dy * dy < 36) return;
    drag.moved = true;
    setCompactOpen(false);
    const next = clampCompactNavPixels(
      { x: drag.origin.x + dx, y: drag.origin.y + dy },
      viewport.width,
      viewport.height,
      isChatActive,
      viewport.safeTop,
    );
    drag.last = next;
    setCompactButtonPosition(next);
    event.preventDefault();
  };

  const finishCompactDrag = (event: PointerEvent) => {
    const drag = compactDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    compactDrag.current = null;
    drag.cleanup();
    if (drag.target.hasPointerCapture(event.pointerId)) {
      drag.target.releasePointerCapture(event.pointerId);
    }
    if (!drag.moved) return;
    setCompactNavPosition(storeCompactNavPosition(
      drag.last,
      viewport.width,
      viewport.height,
      isChatActive,
      viewport.safeTop,
    ));
    // pointerup 后浏览器仍会补一记 click；只吞这一次，避免“拖完又自动展开”。
    suppressCompactClick.current = true;
    window.setTimeout(() => { suppressCompactClick.current = false; }, 0);
  };

  const cancelCompactDrag = (event: PointerEvent) => {
    const drag = compactDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    compactDrag.current = null;
    drag.cleanup();
    setCompactButtonPosition(resolveCompactNavPosition(
      compactNavPosition,
      viewport.width,
      viewport.height,
      isChatActive,
      viewport.safeTop,
    ));
  };

  // 五八三〇批：完整聊天 dock 也必须是真覆盖层。留在文档流里时，玻璃背后永远只有
  // nav 自己的空白行和壁纸，聊天气泡不可能被它取样；键盘收缩后这行即使 visibility:hidden
  // 仍会吃掉约 74px，把 fixed composer 裁在 app-content-shell 之外。聊天输入框的关闭态
  // 让位改由 ChatWindow 的 --chat-bottom-nav-reserve 单独承担，dock 本身和其它主 tab 一样悬浮。
  const floating = ['home', 'roaming', 'space', 'settings'].includes(currentPage);

  if (compactBottomNav) {
    // 遮罩和悬浮球一起挂到 body，并再包进同一个最高层 stacking context。
    // iOS 会把带 backdrop-filter/filter 的聊天顶栏提升成独立合成面；只有让整个
    // compact 层先成为 body 的单一顶层，才能保证页面（含顶部）始终在遮罩下面，
    // 同时只有悬浮球和花瓣保持清晰。
    const compactLayer = (
      <div className="compact-nav-layer">
        {compactOpen && (
          <button
            type="button"
            className="compact-nav-screen-overlay absolute inset-0 pointer-events-auto"
            onClick={() => setCompactOpen(false)}
            aria-label="收起底部导航"
          />
        )}
        <nav
          className={`bottom-nav-safe fixed pointer-events-auto transition-[filter,opacity] duration-200 ${shortcutModalOpen ? 'pointer-events-none blur-[10px] opacity-45' : ''}`}
          style={{
            left: compactButtonPosition.x,
            top: compactButtonPosition.y,
            width: COMPACT_NAV_BUTTON_SIZE,
            height: COMPACT_NAV_BUTTON_SIZE,
            pointerEvents: 'auto',
          }}
          aria-label="收纳式底部导航"
        >
          {compactOpen && (
            <>
              {compactPrimaryTabs.map((tab, index) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                const isRoamTab = tab.id === 'roaming';
                // 上/右侧展开时，几何角度的正向与屏幕阅读方向相反；只反转槽位映射，
                // 不反转 tab 本身，保证无论球在哪里都是主页→漫游→聊天→空间→设置。
                const point = compactArc.items[compactTabsReverseVisualOrder ? compactPrimaryTabs.length - 1 - index : index];
                const relativeX = point.x - compactButtonPosition.x;
                const relativeY = point.y - compactButtonPosition.y;
                return (
                  <button
                    type="button"
                    key={tab.id}
                    onClick={() => {
                      setPage(tab.id); setCompactOpen(false);
                    }}
                    className={`compact-nav-petal absolute w-14 h-14 rounded-full border flex flex-col items-center justify-center gap-0.5 outline-none active:scale-90 transition-[border-color,color,box-shadow,background-color] ${
                      isActive
                        ? 'border-accent/45 text-accent shadow-[0_7px_22px_rgba(172,125,72,0.22)]'
                        : 'border-black/8 dark:border-white/10 text-brown-light/58 dark:text-[#d8cfc3]/64 shadow-[0_6px_18px_rgba(45,33,22,0.16)]'
                    }`}
                    style={{
                      left: relativeX,
                      top: relativeY,
                      backgroundColor: isDarkMode
                        ? 'var(--compact-nav-petal-surface, rgba(224, 235, 242, 0.11))'
                        : 'var(--compact-nav-petal-surface, rgba(248, 251, 253, 0.22))',
                      WebkitBackdropFilter: 'blur(16px) saturate(0.92)',
                      backdropFilter: 'blur(16px) saturate(0.92)',
                      boxShadow: isActive
                        ? '0 10px 24px -17px rgba(18, 33, 43, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.26)'
                        : '0 8px 20px -17px rgba(18, 33, 43, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.22)',
                      ['--compact-nav-from-x' as string]: `${-relativeX}px`,
                      ['--compact-nav-from-y' as string]: `${-relativeY}px`,
                      ['--compact-nav-delay' as string]: `${index * 32}ms`,
                    } as CSSProperties}
                    aria-label={tab.label}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    {/* 漫游进行中：动态星心沿这颗带「漫游」字样花瓣球的圆形边框运行；
                        图标本身仍只服从 isActive，不能因漫游运行态被额外点亮。 */}
                    {isRoamTab && isRoaming && (
                      <span className="roam-orb-star-orbit pointer-events-none absolute inset-0" aria-hidden="true">
                        <NavStarGlyph size={10} className="roam-orb-star" />
                      </span>
                    )}
                    {Icon
                      ? <Icon size={19.5} strokeWidth={isActive ? 1.9 : 1.5} />
                      : <NavStarGlyph size={18} />}
                    <span className="text-[8.5px] leading-none tracking-[0.03em]">{tab.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={openShortcutModal}
                className="compact-nav-petal absolute flex h-8 w-8 items-center justify-center rounded-full border border-black/8 text-brown-light/65 shadow-[0_4px_12px_rgba(45,33,22,0.12)] outline-none active:scale-90 dark:border-white/10 dark:text-[#d8cfc3]/65"
                style={{
                  left: compactOtherPoint.x - compactButtonPosition.x,
                  top: compactOtherPoint.y - compactButtonPosition.y,
                  translate: '-50% -50%',
                  backgroundColor: isDarkMode
                    ? 'var(--compact-nav-petal-surface, rgba(224, 235, 242, 0.11))'
                    : 'var(--compact-nav-petal-surface, rgba(248, 251, 253, 0.22))',
                  WebkitBackdropFilter: 'blur(16px) saturate(0.92)',
                  backdropFilter: 'blur(16px) saturate(0.92)',
                  boxShadow: '0 8px 20px -17px rgba(18, 33, 43, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.22)',
                  ['--compact-nav-from-x' as string]: `${compactTriggerCenter.x - compactOtherPoint.x}px`,
                  ['--compact-nav-from-y' as string]: `${compactTriggerCenter.y - compactOtherPoint.y}px`,
                  ['--compact-nav-delay' as string]: '78ms',
                } as CSSProperties}
                aria-label="其他快捷功能"
                title="其他"
              >
                <CirclePlus size={15} strokeWidth={1.55} />
              </button>

              <button
                type="button"
                onClick={(event) => { event.stopPropagation(); void stopPhoneFromOrb(); }}
                disabled={!phoneStoppable || phoneStopping}
                className={`compact-nav-petal absolute flex h-8 w-8 items-center justify-center rounded-full border outline-none active:scale-90 disabled:opacity-48 ${phonePlaying ? 'phone-playing-orbit border-accent/45 text-accent' : 'border-black/8 text-brown-light/55 dark:border-white/10 dark:text-[#d8cfc3]/55'}`}
                style={{
                  left: compactPhoneControlPoint.x - compactButtonPosition.x,
                  top: compactPhoneControlPoint.y - compactButtonPosition.y,
                  translate: '-50% -50%',
                  backgroundColor: isDarkMode
                    ? 'var(--compact-nav-petal-surface, rgba(224, 235, 242, 0.11))'
                    : 'var(--compact-nav-petal-surface, rgba(248, 251, 253, 0.22))',
                  WebkitBackdropFilter: 'blur(16px) saturate(0.92)',
                  backdropFilter: 'blur(16px) saturate(0.92)',
                  boxShadow: phonePlaying
                    ? '0 0 0 5px rgba(200,164,112,0.10), 0 8px 20px -14px rgba(86,48,42,0.34)'
                    : '0 8px 20px -17px rgba(18, 33, 43, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.22)',
                  ['--compact-nav-from-x' as string]: `${compactTriggerCenter.x - compactPhoneControlPoint.x}px`,
                  ['--compact-nav-from-y' as string]: `${compactTriggerCenter.y - compactPhoneControlPoint.y}px`,
                  ['--compact-nav-delay' as string]: '84ms',
                } as CSSProperties}
                aria-label={phonePlaying ? '立即停止正在进行的手机游玩' : '当前没有正在进行的手机游玩'}
                title={phonePlaying ? '停止玩手机' : '手机未在游玩'}
              >
                <Smartphone size={14} strokeWidth={phonePlaying ? 2 : 1.55} />
              </button>

              {isRoaming && (
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => { event.stopPropagation(); stopDisplayedRoam(); }}
                  className="compact-nav-petal absolute flex h-8 w-8 touch-manipulation items-center justify-center rounded-full border border-rose-warm/32 bg-rose-warm/12 text-rose-warm shadow-[0_5px_14px_rgba(86,48,42,0.16)] outline-none active:scale-90"
                  style={{
                    left: compactRoamControlPoint.x - compactButtonPosition.x,
                    top: compactRoamControlPoint.y - compactButtonPosition.y,
                    translate: '-50% -50%',
                    backgroundColor: isDarkMode
                      ? 'var(--compact-nav-petal-surface, rgba(224, 235, 242, 0.11))'
                      : 'var(--compact-nav-petal-surface, rgba(248, 251, 253, 0.22))',
                    WebkitBackdropFilter: 'blur(16px) saturate(0.92)',
                    backdropFilter: 'blur(16px) saturate(0.92)',
                    boxShadow: '0 8px 20px -17px rgba(18, 33, 43, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.22)',
                    ['--compact-nav-from-x' as string]: `${compactTriggerCenter.x - compactRoamControlPoint.x}px`,
                    ['--compact-nav-from-y' as string]: `${compactTriggerCenter.y - compactRoamControlPoint.y}px`,
                    ['--compact-nav-delay' as string]: '90ms',
                  } as CSSProperties}
                  aria-label={`停止漫游，已漫游${fmtElapsed(elapsedSec)}，共${displayRoamTotal}次`}
                  title="停止漫游"
                >
                  <Square size={10} fill="currentColor" />
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onPointerDown={startCompactDrag}
            onClick={() => {
              if (suppressCompactClick.current) {
                suppressCompactClick.current = false;
                return;
              }
              setCompactOpen((open) => !open);
            }}
            className="compact-nav-trigger relative isolate w-14 h-14 m-0 overflow-hidden rounded-full outline-none cursor-grab active:cursor-grabbing active:scale-95 transition-[transform,box-shadow,background-color]"
            style={{
              touchAction: 'none',
              pointerEvents: 'auto',
              WebkitUserSelect: 'none',
              userSelect: 'none',
              // 呼吸光比可见磨砂球大一圈，但必须复用同一个停靠校正，
              // 否则球贴右边时会出现「光在左、球在右」的错心。
              ['--compact-nav-orb-nudge-x' as string]: compactOrbDockedRight ? '3px' : '0px',
            }}
            aria-label={compactOpen ? '收起底部导航' : '展开底部导航'}
            aria-expanded={compactOpen}
            title="轻点展开，按住拖动"
          >
            <span
              className="compact-nav-orb pointer-events-none absolute inset-[6px] rounded-full"
              style={{
                backgroundColor: isDarkMode
                  ? 'var(--compact-nav-orb-surface, rgba(224, 235, 242, 0.14))'
                  : 'var(--compact-nav-orb-surface, rgba(248, 251, 253, 0.30))',
                WebkitBackdropFilter: 'blur(18px) saturate(0.92)',
                backdropFilter: 'blur(18px) saturate(0.92)',
                transform: compactOrbDockedRight ? 'translateX(3px)' : undefined,
              }}
              aria-hidden="true"
            >
              <span className="compact-nav-orb-ring absolute inset-[6px] rounded-full" />
              <span className="compact-nav-orb-core absolute inset-[10px] rounded-full" />
            </span>
            {/* 五三〇〇批·星环迁位（用户0813 14:33 二次验收直令，改四五九〇挂载点）：
                用户原话「旋转在漫游的那一个悬浮球上面啊，不是旋转在没有打开的悬浮球」
                「它上面什么字都没有的那一个悬浮球，他只是缓慢的呼吸闪烁」「怎么现在还有重影」。
                ① 无字触发球只留呼吸光晕（compact-nav-orb-glow 结构=4590 原样：无 backdrop、
                   只动 opacity、独立合成层），且开/合两态常驻——拆掉 !compactOpen 门，
                   漫游进行态不因展开花瓣而熄灯。
                ② 星环 roam-orb-star-orbit 迁往展开态带「漫游」字样的花瓣球（petals map 内），
                   触发球上禁再挂——星扫过光晕亮区成双亮斑＝用户看到的「重影」，一球一效根治。
                磨砂底恒定/trigger 禁动 transform（4040②/4590①）与减动三闸静态口径全部不变；
                连续玩手机=呼吸小点原样。 */}
            {/* 五四二〇批：光晕与球体同心同径（inset-0），配合 CSS 里撤除的 inset 内发光环
                ——内缩一圈的亮边正是用户三度复报的「重影」。呼吸仍只动 opacity。 */}
            {isRoaming && (
              <span className="compact-nav-orb-glow roam-orb-quiet-breathe pointer-events-none absolute inset-0 rounded-full" aria-hidden="true" />
            )}
            {phonePlaying && !compactOpen && (
              <span className="pointer-events-none absolute right-[9px] bottom-[9px] h-1.5 w-1.5 rounded-full bg-accent animate-pulse-dot" aria-hidden="true" />
            )}
          </button>
        </nav>
        {shortcutModalOpen && (
          <div className="compact-nav-shortcut-modal fixed inset-0 z-[9100] flex touch-manipulation items-center justify-center px-6 py-[max(1rem,env(safe-area-inset-bottom))] pgy-overlay" onClick={closeShortcutModal}>
            <section
              className="flex w-full max-w-xs max-h-[68dvh] flex-col overflow-hidden rounded-[1rem] border border-white/48 bg-[color-mix(in_srgb,var(--color-cream,#fffdf8)_96%,transparent)] shadow-[0_28px_80px_-26px_rgba(0,0,0,0.78)] sm:max-h-[30rem] dark:border-white/12 dark:bg-[color-mix(in_srgb,#18202b_96%,transparent)]"
              role="dialog"
              aria-modal="true"
              aria-label="其他快捷功能"
              onClick={(event) => event.stopPropagation()}
            >
              {/* 编辑清单很长时只滚下面的功能区。标题和两个操作钮始终留在窗内，
                  避免用户选到下方功能后还要滚回顶部，或在 iOS 惯性滚动中点不到确认／关闭。 */}
              <div className="z-10 flex shrink-0 items-center justify-between border-b border-black/5 px-3.5 py-2.5 dark:border-white/8">
                <div>
                  <h2 className="text-sm font-medium text-brown dark:text-[#edf2f5]">其他</h2>
                  <p className="mt-0.5 text-[10px] text-brown-light/62 dark:text-[#c8d2db]/55">已选 {selectedShortcuts.length}/{SPACE_FEATURES.length} 个空间功能</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={shortcutEditing ? confirmShortcutEditing : startShortcutEditing}
                    className={`flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full transition-colors ${shortcutEditing ? 'bg-accent/14 text-accent' : 'text-brown-light/65 hover:bg-black/5 dark:text-[#d6dfe6]/65 dark:hover:bg-white/10'}`}
                    aria-label={shortcutEditing ? '确认并保存其他功能' : '编辑其他功能'}
                    title={shortcutEditing ? '确认并保存' : '编辑'}
                  >
                    {shortcutEditing ? <Check size={16} /> : <Pencil size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={closeShortcutModal}
                    className="flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full text-brown-light/65 transition-colors hover:bg-black/5 dark:text-[#d6dfe6]/65 dark:hover:bg-white/10"
                    aria-label="关闭其他功能"
                    title="关闭"
                  >
                    <X size={17} />
                  </button>
                </div>
              </div>

              {!shortcutEditing && (selectedShortcuts.length > 0 ? (
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
                  <div className="grid grid-cols-3 gap-2">
                    {selectedShortcuts.map((shortcut) => {
                      const Icon = featureIcon(shortcut.id, iconSkin); // 二九六〇批极地/五〇三〇批农场：图标换装同步快捷位
                      return (
                        <button
                          type="button"
                          key={shortcut.id}
                          onClick={() => openShortcut(shortcut.id)}
                          className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-[10px] border border-white/45 bg-white/28 text-[10px] text-brown-light/78 shadow-[0_7px_18px_-16px_rgba(30,45,58,0.75)] transition-colors hover:bg-white/48 active:scale-[0.97] dark:border-white/10 dark:bg-white/5 dark:text-[#d8e2e8]/75 dark:hover:bg-white/10"
                        >
                          <Icon size={17} strokeWidth={1.65} />
                          <span>{shortcut.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-8 text-center text-[11px] text-brown-light/55 dark:text-[#c8d2db]/50">点右上角编辑，从全部空间功能里挑选</div>
              ))}

              {shortcutEditing && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
                <p className="px-1 pb-2 text-[10px] text-brown-light/55 dark:text-[#c8d2db]/48">全部 {SPACE_FEATURES.length} 个空间功能</p>
                <div className="space-y-4">
                  {SPACE_FEATURE_GROUPS.map((group) => {
                    const shortcuts = SPACE_FEATURES.filter((shortcut) => shortcut.group === group);
                    return (
                      <section key={group} aria-label={`${group}功能`}>
                        <h3 className="px-1 pb-1.5 text-[11px] font-semibold text-brown/78 dark:text-[#edf2f5]/78">{group}</h3>
                        <div className="grid grid-cols-3 gap-2">
                          {shortcuts.map((shortcut) => {
                            const Icon = featureIcon(shortcut.id, iconSkin); // 二九六〇批极地/五〇三〇批农场：图标换装同步选择清单
                            const added = shortcutDraft.includes(shortcut.id);
                            return (
                              <button
                                type="button"
                                key={shortcut.id}
                                onClick={() => toggleShortcut(shortcut.id)}
                                aria-pressed={added}
                                className={`relative flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border text-[10px] transition-colors active:scale-[0.97] ${
                                  added
                                    ? 'border-accent/38 bg-accent/12 text-accent dark:bg-accent/15'
                                    : 'border-black/6 bg-black/[0.025] text-brown-light/64 hover:bg-black/[0.05] dark:border-white/8 dark:bg-white/[0.025] dark:text-[#d5dfe7]/62 dark:hover:bg-white/[0.07]'
                                }`}
                              >
                                <Icon size={17} strokeWidth={1.55} />
                                <span>{shortcut.label}</span>
                                <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white/58 dark:bg-black/20" aria-hidden="true">
                                  {added ? <Minus size={10} /> : <Plus size={10} />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
              )}
            </section>
          </div>
        )}
      </div>
    );
    return typeof document !== 'undefined' ? createPortal(compactLayer, document.body) : compactLayer;
  }

  return (
    <nav
      className={`bottom-nav-safe z-50 px-4 pt-1 pb-2.5 pointer-events-none ${floating || isChatActive ? 'absolute bottom-0 inset-x-0' : 'relative'}${isChatActive ? ' bottom-nav-chat-floating bottom-nav-chat-overlay' : ''}`}
      // 四〇九批拆掉铺满宽度的同色长条后，输入区与底栏间保留透明间隙；
      // 二六〇〇批进一步：dock 不再随「聊天底栏」行内变色，全站统一 .nav-dock 磨砂材质，
      // 「聊天底栏」颜色只属于输入圆卡（MessageInput）一家。
    >
      {/* 第五八八批：拆掉旧的 bottom-nav-chat-continuity 二次 cover 取样层。聊天壁纸从五八三批起
          只允许 PersistentMainBackgrounds 一个入口按整块物理画布取样一次；这里再独立 cover 一份
          （还带 background-attachment:fixed）必然与主画布错位，就是"聊天页最下面一条缝"的来源。
          dock 区域的底图现在直接透出唯一主画布，颜色仍由两张独立圆卡自己合成。 */}
      {/* 漫游中横条（三六六〇批·用户0813直令，替代旧右下角小胶囊）：悬浮球未开时
          整宽一横条贴在 dock 上方（聊天页＝输入框与 dock 之间），-mx-4 出血到屏幕两边、
          上下细线、低不透明度底＋backdrop-blur 磨砂半透明——与 dock 同一玻璃语言，
          不再自带任何近实底底色或独立背景图层。小星走 roam-running-breathe 缓慢呼吸。 */}
      {isRoaming && (
        <div
          className="roam-status-bar pointer-events-auto -mx-4 mb-1.5 flex items-center gap-2 border-y border-accent/12 bg-cream/28 px-5 py-1.5 text-[10px] backdrop-blur-xl dark:bg-[#1c1a17]/45"
          style={{ color: 'var(--color-roam-main, #d67c43)' }}
        >
          <NavStarGlyph size={10} className="roam-running-breathe shrink-0" />
          <span className="min-w-0 truncate">漫游中 · {fmtElapsed(elapsedSec)}</span>
          <div className="flex-1" />
          <button
            onClick={(e) => { e.stopPropagation(); stopDisplayedRoam(); }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-warm/12 text-rose-warm active:scale-95"
            aria-label={`停止漫游，共${displayRoamTotal}次`}
            title="停止漫游"
          >
            <Square size={8} fill="currentColor" />
          </button>
        </div>
      )}

      {/* 悬浮胶囊 dock：只剩 .nav-dock 玻璃胶囊本体（原先垫底的 bar-surface 长方形已去掉）。
          背景图改成独立图层：透明度可调（主题定制），颜色走 --dock-bg-final（CSS 变量覆盖）。 */}
      {/* 一九一批：透明度滑杆以前只管背景图那一层，胶囊底色纹丝不动(用户"拉到最低变化特别小")——
          现在把 dockOpacity 同时喂给 --dock-alpha，CSS 里胶囊底色跟着一起变透。 */}
      <div
        className={`pointer-events-auto nav-dock${isChatActive ? ' nav-dock-chat-frost' : ' isolate'} relative rounded-[2.3rem] flex items-center justify-around px-4 h-[70px]`}
        style={{
          ['--dock-alpha' as string]: String(dockOpacity ?? 0.66),
        } as CSSProperties}
      >
        {!isChatActive && bottomBarBackground && (
          <ThemeBackgroundLayer image={bottomBarBackground} slot="bar-bottom" opacity={dockOpacity ?? 0.66} className="rounded-[2rem]" />
        )}
        {leftTabs.map(renderTab)}

        {/* 中间聊天钮 v2「墨漆印章」：白天=墨褐漆面内芯+内圈细金线+茶金星芒，夜晚=暖瓷米白内芯+墨色星芒。
            自定义仍全部生效：「聊天按钮(底栏)」盖内芯色、「聊天按钮外圈」管描边光环、「四芒星点缀色」盖星色。 */}
        <button
          onClick={() => setPage('chat')}
          aria-label="聊天"
          title="聊天"
          className="relative -mt-7 z-30 active:scale-95 transition-transform"
        >
          <div className={`w-[58px] h-[58px] rounded-full nav-orb flex items-center justify-center transition-all ${isChatActive ? 'nav-orb-active' : ''}`}>
            <div
              className={`nav-orb-core w-[46px] h-[46px] rounded-full relative flex items-center justify-center transition-all ${isChatActive ? 'animate-breathe' : ''}`}
              style={navOrbColor ? { background: navOrbColor } : undefined}
            >
              <NavStarGlyph size={17} className="nav-orb-star" />
            </div>
          </div>
        </button>

        {rightTabs.map(renderTab)}
      </div>
    </nav>
  );
}
