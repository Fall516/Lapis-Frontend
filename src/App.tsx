import './linenTheme.css';
import './starlineTheme.css';
import { useEffect, useState, Suspense } from 'react';
import { lazySafe } from './utils/lazySafe';
import { Layout } from './components/layout/Layout';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { UpdateBanner } from './components/UpdateBanner';
import { LockScreen } from './components/LockScreen';
import { SysAiBanner } from './components/SysAiBanner';
import { effSlotImg, useAppStore, useDetailPageBg } from './stores/appStore';
import { useChatStore } from './stores/chatStore';
import { useRoamStore } from './stores/roamStore';
import { parsePresetFile } from './utils/tavern';
import { syncAllAutoWake, ensureAutoWakeInbox, pokeInboxNow } from './utils/autoWake';
import { ensureChatBackupTimer } from './utils/chatBackup';
import { ensurePhonePlayInbox, pokePhonePlayInbox } from './utils/phonePlayInbox';
import { ensureWearableInbox, pokeWearableInbox } from './utils/wearableInbox';
import { maybeAutoPushOmbre } from './utils/ombreSync';
import { supabase } from './utils/supabase';
import { hexToRgba } from './utils/image';
import { installSecureVoiceHandoffReceiver, isSecureVoiceHandoffTarget } from './utils/voiceHandoff';
import { applyPwaIdentity } from './utils/pwaIdentity';
import { syncAppleStatusBarStyle } from './utils/pwaChrome';
import { pickDetailPageBg, pickSpaceLineBg } from './utils/spaceLineBg';
import { HomePage } from './pages/HomePage';
import { ChatPage } from './pages/ChatPage';
import { ThemeBackgroundLayer } from './components/ThemeBackgroundLayer';
import { SETTINGS_ARCHIVE_KEY } from './utils/settingsArchiveGuard';
import { preloadReleaseChunk, preloadReleaseChunks } from './utils/releaseChunkPreload';
import { roleThemeValue, useActiveRoleThemeData } from './utils/roleTheme';
import { resolveChatWallpaper } from './utils/chatWallpaperPriority';
import { isGameAssistantRole } from './utils/gameAssistant';
import { installMemoryMaintenancePresence } from './utils/memoryMaintenancePresence';
import { installPrivateMaintenanceRouteSync } from './utils/privateMaintenanceRouteSync';
import { PrivateMaintenanceSyncNotice } from './components/PrivateMaintenanceSyncNotice';
import { BackupTaskNotice } from './components/BackupTaskNotice';
import { ManualWindowTaskNotice } from './components/ManualWindowTaskNotice';
import { ManualCompactTaskNotice } from './components/ManualCompactTaskNotice';
import { LiveFlowNotice } from './components/chat/LiveFlowNotice';
import { MaintenanceOverlay } from './components/chat/MaintenanceOverlay';
import { ReminderFeedbackHost } from './components/ReminderFeedback';
import { RoleAlarmFeedback } from './components/RoleAlarmFeedback';
import { isGameOverlayShell } from './utils/gameOverlay';
import { isKoreanDotWallpaper } from './utils/themeAssets';
import { useClaudeCompactCapNormalization } from './utils/useClaudeCompactCapNormalization';
import './gameOverlay.css';

// 四三二〇批·设置档「出生快照」：本模块执行于 appStore 创建后（persist 只读不写）、React 渲染与
// 开机链一切 set() 之前——此刻主档不存在=真·新档案（新网址/被清空）。挂载后再读会被开机链写进的
// 默认档骗到「已有档」，云保险自动恢复就永远不触发；这一格快照是恢复判据的唯一可信来源。
const SETTINGS_FRESH_BOOT = (() => {
  try { return !localStorage.getItem(SETTINGS_ARCHIVE_KEY); } catch { return false; }
})();

// 一〇八四批：空间/漫游/设置三个非首屏主标签改懒加载（入口包瘦身约284KB minified，2G首访与老机型开机解析都受益）。
// 首页/聊天保持同步导入：首页=开机第一屏，聊天=核心路径且极简版硬路由直挂 <ChatPage/>。
// keep-alive（visitedTabs+display:none）语义不变；三页各自包 Suspense，兄弟页不受首载影响；
// 0816 真机回验要求五个主页面切换更快：继续保留分包瘦首屏，但把同一 loader 暴露给空闲期
// 错峰预取文件；用户实际访问时才执行模块并挂载，避免预热暂败污染浏览器模块表。
const loadSpacePage = () => import('./pages/SpacePage');
const loadRoamingPage = () => import('./pages/RoamingPage');
const loadSettingsPage = () => import('./pages/SettingsPage');
const SpacePage = lazySafe(loadSpacePage, (m) => m.SpacePage, 'SpacePage');
const RoamingPage = lazySafe(loadRoamingPage, (m) => m.RoamingPage, 'RoamingPage');
const SettingsPage = lazySafe(loadSettingsPage, (m) => m.SettingsPage, 'SettingsPage');

const MoodCalendar = lazySafe(() => import('./pages/MoodCalendar'), (m) => m.MoodCalendar, 'MoodCalendar');
const MemoryCenter = lazySafe(() => import('./pages/MemoryCenter'), (m) => m.MemoryCenter, 'MemoryCenter');
const PersonaPanel = lazySafe(() => import('./pages/PersonaPanel'), (m) => m.PersonaPanel, 'PersonaPanel');
const DreamRecord = lazySafe(() => import('./pages/DreamRecord'), (m) => m.DreamRecord, 'DreamRecord');
const CapabilityFootprintPage = lazySafe(() => import('./pages/CapabilityFootprintPage'), (m) => m.CapabilityFootprintPage, 'CapabilityFootprintPage');
const PhoneMonitor = lazySafe(() => import('./pages/PhoneMonitor'), (m) => m.PhoneMonitor, 'PhoneMonitor');
const Mumble = lazySafe(() => import('./pages/Mumble'), (m) => m.Mumble, 'Mumble');
const DiaryPage = lazySafe(() => import('./pages/DiaryPage'), (m) => m.DiaryPage, 'DiaryPage');
const Countdown = lazySafe(() => import('./pages/Countdown'), (m) => m.Countdown, 'Countdown');
const TodoPomodoro = lazySafe(() => import('./pages/TodoPomodoro'), (m) => m.TodoPomodoro, 'TodoPomodoro');
const MoneyTracker = lazySafe(() => import('./pages/MoneyTracker'), (m) => m.MoneyTracker, 'MoneyTracker');
const PersonalLedger = lazySafe(() => import('./pages/PersonalLedger'), (m) => m.PersonalLedger, 'PersonalLedger');
const BackupPage = lazySafe(() => import('./pages/BackupPage'), (m) => m.BackupPage, 'BackupPage');
const ParlorPage = lazySafe(() => import('./pages/ParlorPage'), (m) => m.ParlorPage, 'ParlorPage');
const DoiDiary = lazySafe(() => import('./pages/DoiDiary'), (m) => m.DoiDiary, 'DoiDiary');
const CompanionSpace = lazySafe(() => import('./pages/CompanionSpace'), (m) => m.CompanionSpace, 'CompanionSpace');
const MusicPage = lazySafe(() => import('./pages/MusicPage'), (m) => m.MusicPage, 'MusicPage');
const ReadingPage = lazySafe(() => import('./pages/ReadingPage'), (m) => m.ReadingPage, 'ReadingPage');
const QAPage = lazySafe(() => import('./pages/QAPage'), (m) => m.QAPage, 'QAPage');
const GamesPage = lazySafe(() => import('./pages/GamesPage'), (m) => m.GamesPage, 'GamesPage');
const FishingGame = lazySafe(() => import('./pages/FishingGame'), (m) => m.FishingGame, 'FishingGame');
const FarmingGame = lazySafe(() => import('./pages/FarmingGame'), (m) => m.FarmingGame, 'FarmingGame');
const ApiConnections = lazySafe(() => import('./pages/ApiConnections'), (m) => m.ApiConnections, 'ApiConnections');
const RolesPage = lazySafe(() => import('./pages/RolesPage'), (m) => m.RolesPage, 'RolesPage');
const RoomsPage = lazySafe(() => import('./pages/RoomsPage'), (m) => m.RoomsPage, 'RoomsPage');
const TavernPage = lazySafe(() => import('./pages/TavernPage'), (m) => m.TavernPage, 'TavernPage');
const Collections = lazySafe(() => import('./pages/Collections'), (m) => m.Collections, 'Collections');
const TimelinePage = lazySafe(() => import('./pages/TimelinePage'), (m) => m.TimelinePage, 'TimelinePage');
const ConcernsPage = lazySafe(() => import('./pages/ConcernsPage'), (m) => m.ConcernsPage, 'ConcernsPage');
const ForumPage = lazySafe(() => import('./pages/ForumPage'), (m) => m.ForumPage, 'ForumPage');
const GalateaGardenPage = lazySafe(() => import('./pages/GalateaGardenPage'), (m) => m.GalateaGardenPage, 'GalateaGardenPage');
const MemoryStarmap = lazySafe(() => import('./pages/MemoryStarmap'), (m) => m.MemoryStarmap, 'MemoryStarmap');
const MonthlyCapsule = lazySafe(() => import('./pages/MonthlyCapsule'), (m) => m.MonthlyCapsule, 'MonthlyCapsule');
const GlobalSearch = lazySafe(() => import('./pages/GlobalSearch'), (m) => m.GlobalSearch, 'GlobalSearch');
const NotificationCenter = lazySafe(() => import('./pages/NotificationCenter'), (m) => m.NotificationCenter, 'NotificationCenter');
const AssistantPage = lazySafe(() => import('./pages/AssistantPage'), (m) => m.AssistantPage, 'AssistantPage');
const RenewalRemindersPage = lazySafe(() => import('./pages/RenewalRemindersPage'), (m) => m.RenewalRemindersPage, 'RenewalRemindersPage');
const WorkbenchPage = lazySafe(() => import('./pages/WorkbenchPage'), (m) => m.WorkbenchPage, 'WorkbenchPage');
const RoomPage = lazySafe(() => import('./pages/RoomPage'), (m) => m.RoomPage, 'RoomPage');
const WorldsPage = lazySafe(() => import('./pages/WorldsPage'), (m) => m.WorldsPage, 'WorldsPage');
const AnnualReport = lazySafe(() => import('./pages/AnnualReport'), (m) => m.AnnualReport, 'AnnualReport');
const RelationshipMap = lazySafe(() => import('./pages/RelationshipMap'), (m) => m.RelationshipMap, 'RelationshipMap');
const WeightPage = lazySafe(() => import('./pages/WeightPage'), (m) => m.WeightPage, 'WeightPage');
const PetPage = lazySafe(() => import('./pages/PetPage'), (m) => m.PetPage, 'PetPage');
const DailyPlanPage = lazySafe(() => import('./pages/DailyPlanPage'), (m) => m.DailyPlanPage, 'DailyPlanPage');
const WishingWellPage = lazySafe(() => import('./pages/WishingWellPage'), (m) => m.WishingWellPage, 'WishingWellPage');
const TarotPage = lazySafe(() => import('./pages/TarotPage'), (m) => m.TarotPage, 'TarotPage'); // 一一〇六批：塔罗占卜（牌面样式随本分包懒加载，不进首屏）
const PersonaBoxPage = lazySafe(() => import('./pages/PersonaBoxPage'), (m) => m.PersonaBoxPage, 'PersonaBoxPage');
const CodeTerminalPage = lazySafe(() => import('./pages/CodeTerminalPage'), (m) => m.CodeTerminalPage, 'CodeTerminalPage');
const WearablePage = lazySafe(() => import('./pages/WearablePage'), (m) => m.WearablePage, 'WearablePage');
const SmartHomePage = lazySafe(() => import('./pages/SmartHomePage'), (m) => m.SmartHomePage, 'SmartHomePage');
const AdvancedRenderingPage = lazySafe(() => import('./pages/AdvancedRenderingPage'), (m) => m.AdvancedRenderingPage, 'AdvancedRenderingPage');
import { AbyssalShellGate, AbyssalShellUrlSync } from './components/AbyssalShellGate';
import { LapisExtensionPage } from './components/LapisExtensionPage';
import { LAPIS_EXTENSIONS_BY_ID } from './extensions/registry';

const MAIN_TABS = ['home', 'roaming', 'chat', 'space', 'settings'] as const;

// 主页面热好以后再按常用顺序把二级页面的静态分包装进 HTTP 缓存。这里刻意不用 import()：
// 弱网预取失败不会把浏览器模块表记成永久失败，用户真正点击时仍能正常重取；同时逐个排队，
// 不重演旧版开机瞬间并发二十多个分包、把手机网络挤爆的问题。
const DETAIL_PAGE_CHUNKS = [
  'ApiConnections', 'MemoryCenter', 'MoodCalendar', 'Mumble', 'Collections', 'TimelinePage',
  'MusicPage', 'ReadingPage', 'Countdown', 'TodoPomodoro', 'MoneyTracker', 'PersonalLedger',
  'NotificationCenter', 'BackupPage', 'PersonaPanel', 'PersonaBoxPage', 'DreamRecord',
  'CapabilityFootprintPage', 'PhoneMonitor', 'WearablePage', 'SmartHomePage', 'DiaryPage', 'DoiDiary',
  'CompanionSpace', 'DailyPlanPage', 'WishingWellPage', 'AssistantPage', 'RenewalRemindersPage', 'WorkbenchPage',
  'RoomPage', 'WorldsPage', 'AnnualReport', 'RelationshipMap', 'WeightPage', 'PetPage',
  'GamesPage', 'FishingGame', 'FarmingGame', 'RolesPage', 'RoomsPage', 'TavernPage',
  'ForumPage', 'GalateaGardenPage', 'MemoryStarmap', 'MonthlyCapsule', 'GlobalSearch', 'QAPage', 'ParlorPage',
  'AdvancedRenderingPage',
] as const;

/** 主页面共用一个不卸载的底图层；换页时 ThemeBackgroundLayer 会保留旧图到新图加载完成。 */
function PersistentMainBackgrounds() {
  const roleTheme = useActiveRoleThemeData();
  const currentPage = useAppStore((s) => s.currentPage);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  const darkMode = useAppStore((s) => s.darkMode);
  const spaceBgBlurHomePx = useAppStore((s) => s.spaceBgBlurHomePx ?? 8);
  const spaceBgBlurDetailPx = useAppStore((s) => s.spaceBgBlurDetailPx ?? 24);
  const globalPageBgOpacity = useAppStore((s) => s.pageBgOpacity ?? 1);
  const pageBackgrounds = useAppStore((s) => s.pageBackgrounds);
  const imagesNight = useAppStore((s) => s.imagesNight);
  const chatBackground = useAppStore((s) => s.chatBackground);
  const roles = useAppStore((s) => s.roles);
  const rooms = useAppStore((s) => s.rooms);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const currentRoomId = useAppStore((s) => s.currentRoomId);
  const dark = darkMode === 'dark';
  const currentRole = roles.find((role) => role.id === currentAiId);
  const currentRoom = currentRoomId ? rooms.find((room) => room.id === currentRoomId) : undefined;
  const schemeChatBackground = roleThemeValue(roleTheme, 'chatBackground', chatBackground);
  const schemeImagesNight = roleThemeValue(roleTheme, 'imagesNight', imagesNight);
  const pageBgOpacity = roleThemeValue(roleTheme, 'pageBgOpacity', globalPageBgOpacity);
  const schemeChatImage = effSlotImg(schemeChatBackground, schemeImagesNight?.['chat-bg'], dark);
  // 六二〇〇批：专属背景永远是最上层；角色主题只在没有专属背景时接管，
  // 再由 roleThemeValue 回落到全局默认。不能因 roleTheme 已加载就跳过角色自己的图。
  const chatImage = resolveChatWallpaper(
    currentRoom ? currentRoom.chatBackground : currentRole?.chatBackground,
    schemeChatImage,
  );
  const page = minimalChatMode ? 'chat' : currentPage;
  // 游戏卡不再给文字铺任何衬底。单聊读角色显色，群聊读房间统一显色；
  // 普通聊天仍沿用主题/全局背景透明度。
  const gameCardMode = page === 'chat'
    && (currentRoom ? !!currentRoom.gameAssistantEnabled : isGameAssistantRole(currentRole));
  const gameCardBackgroundOpacity = Math.max(0, Math.min(1,
    currentRoom ? (currentRoom.gameCardOpacity ?? 0.42) : (currentRole?.gameCardOpacity ?? 0.42),
  ));
  const backgroundImageOpacity = gameCardMode ? gameCardBackgroundOpacity : pageBgOpacity;
  const ownSlot = page === 'chat' ? 'chat-bg' : `page-bg-${page}`;
  // 空间主页沿用空间壁纸链；所有二级详情页统一走自身→所属主线/设置→主页等回落链。
  // slot 跟着真正取到的图走，日夜与每图模糊设置不会错配。
  const getWallpaper = (slot: string) => effSlotImg(pageBackgrounds?.[slot] || '', imagesNight?.[slot], dark);
  const isDetailPage = page !== 'chat' && !(MAIN_TABS as readonly string[]).includes(page);
  const wallpaperPick = page === 'space'
    ? pickSpaceLineBg(getWallpaper, ownSlot)
    : isDetailPage
      ? pickDetailPageBg(getWallpaper, page, ownSlot)
      : null;
  const slot = wallpaperPick ? wallpaperPick.slot : ownSlot;
  const image = page === 'chat'
    ? chatImage
    : wallpaperPick
      ? wallpaperPick.image
      : effSlotImg(pageBackgrounds?.[ownSlot] || '', imagesNight?.[ownSlot], dark);
  // 加糊叠在图片自身模糊度上：空间主页轻糊，全部详情页用详情档；文字与卡片永远保持清晰。
  const blurBoostPx = image && !isKoreanDotWallpaper(image) && page === 'space'
    ? spaceBgBlurHomePx
    : image && !isKoreanDotWallpaper(image) && isDetailPage
      ? spaceBgBlurDetailPx
      : 0;

  return (
    <div className="persistent-main-backgrounds absolute inset-0 z-0 isolate overflow-hidden pointer-events-none" aria-hidden="true" data-persistent-main-backgrounds>
      <ThemeBackgroundLayer image={image} slot={slot} stackClass="z-0" opacity={backgroundImageOpacity} blurBoostPx={blurBoostPx} />
    </div>
  );
}

function DirectFishingPage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void import('./stores/fishingStore').then(({ useFishing }) => {
      useFishing.getState().reset();
      if (alive) setReady(true);
    });
    return () => { alive = false; };
  }, []);
  if (!ready) return <div className="flex items-center justify-center h-full text-brown-light/30 text-sm font-light animate-pulse-soft">正在打开钓鱼…</div>;
  return <FishingGame onExit={() => useAppStore.getState().setPage('space')} />;
}

function DirectFarmingPage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void import('./stores/farmingStore').then(({ useFarming }) => {
      useFarming.getState().reset();
      if (alive) setReady(true);
    });
    return () => { alive = false; };
  }, []);
  if (!ready) return <div className="flex items-center justify-center h-full text-brown-light/30 text-sm font-light animate-pulse-soft">正在打开农场…</div>;
  return <FarmingGame onExit={() => useAppStore.getState().setPage('space')} />;
}

function SubPageRouter({ page }: { page: string }) {
  // 任意详情页经统一回落链取到壁纸时，整页平涂让位并启用同一套半透明磨砂卡片。
  // 复用历史类名 .space-frost 以兼容存档/CSS 变量，但覆盖范围已经是全部详情页。
  const detailImg = useDetailPageBg(page, `page-bg-${page}`);
  const detailWallpapered = !!detailImg;
  return (
    <Suspense fallback={<div data-pgy-boot-fallback className="flex items-center justify-center h-full text-brown-light/30 text-sm font-light animate-pulse-soft">加载中...</div>}>
      {/* 子页面整页底色（主题定制）：空间小功能子页统一走「小功能子页面背景」，
          聊天里的预设/世界书/正则(tavern)单独走「聊天子页面背景」；没自定义=transparent，观感零变化 */}
      <div key={page} className={detailWallpapered ? 'h-full animate-page-enter space-frost' : 'h-full animate-page-enter'} style={{ background: detailWallpapered ? 'transparent' : page === 'tavern' ? 'var(--color-tavern-bg, transparent)' : 'var(--color-subpage-bg, transparent)' }}>
        {page === 'mood' && <MoodCalendar />}
        {page === 'weight' && <WeightPage />}
        {page === 'pet' && <PetPage />}
        {page === 'memory' && <MemoryCenter />}
        {page === 'memory-starmap' && <MemoryStarmap />}
        {page === 'search' && <GlobalSearch />}
        {page === 'notif-center' && <NotificationCenter />}
        {page === 'annual-report' && <AnnualReport />}
        {page === 'relationship-map' && <RelationshipMap />}
        {page === 'monthly-capsule' && <MonthlyCapsule />}
        {page === 'persona' && <PersonaPanel />}
        {page === 'persona-box' && <PersonaBoxPage />}
        {page === 'dream' && <DreamRecord />}
        {page === 'capability-footprint' && <CapabilityFootprintPage />}
        {page === 'phone' && <PhoneMonitor />}
        {page === 'wearable' && <WearablePage />}
        {page === 'smart-home' && <SmartHomePage />}
        {page === 'mumble' && <Mumble />}
        {page === 'collections' && <Collections />}
        {page === 'timeline' && <TimelinePage />}
        {page === 'concerns' && <ConcernsPage />}
        {page === 'forum' && <ForumPage />}
        {page === 'galatea-garden' && <GalateaGardenPage />}
        {page === 'diary' && <DiaryPage />}
        {page === 'countdown' && <Countdown />}
        {page === 'todo' && <TodoPomodoro />}
        {page === 'money' && <MoneyTracker />}
        {page === 'ledger' && <PersonalLedger />}
        {page === 'backup' && <BackupPage />}
        {page === 'parlor' && <ParlorPage />}
        {page === 'doi' && <DoiDiary />}
        {page === 'companion-space' && <CompanionSpace />}
        {page === 'dailyplan' && <DailyPlanPage />}
        {page === 'wishing-well' && <WishingWellPage />}
        {page === 'tarot' && <TarotPage />}
        {page === 'assistant' && <AssistantPage />}
        {page === 'renewals' && <RenewalRemindersPage />}
        {page === 'workbench' && <WorkbenchPage />}
        {page === 'room' && <RoomPage />}
        {page === 'worlds' && <WorldsPage />}
        {page === 'music' && <MusicPage />}
        {page === 'read' && <ReadingPage />}
        {page === 'qa' && <QAPage />}
        {page === 'games' && <GamesPage />}
        {page === 'fishing' && <DirectFishingPage />}
        {page === 'farming' && <DirectFarmingPage />}
        {page === 'api-connections' && <ApiConnections />}
        {page === 'code-terminal' && <CodeTerminalPage />}
        {page === 'roles' && <RolesPage />}
        {page === 'group-rooms' && <RoomsPage />}
        {page === 'tavern' && <TavernPage />}
        {page === 'advanced-rendering' && <AdvancedRenderingPage />}
        {(Boolean(LAPIS_EXTENSIONS_BY_ID[page]) || page.startsWith('ext-')) && <LapisExtensionPage route={page} />}
      </div>
    </Suspense>
  );
}

// 懒主标签的首载占位（与 SubPageRouter 的 fallback 同款观感）
const mainTabLoading = <div data-pgy-boot-fallback className="flex items-center justify-center h-full text-brown-light/30 text-sm font-light animate-pulse-soft">加载中...</div>;

function PageRouter() {
  const currentPage = useAppStore((s) => s.currentPage);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  const gameOverlayShell = isGameOverlayShell();
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(['home']));

  useEffect(() => {
    if (MAIN_TABS.includes(currentPage as any)) {
      setVisitedTabs(prev => {
        if (prev.has(currentPage)) return prev;
        return new Set(prev).add(currentPage);
      });
    }
  }, [currentPage]);

  useEffect(() => {
    if (minimalChatMode || gameOverlayShell) return;
    let cancelled = false;
    const warm = async () => {
      const mainWarmers = [
        { chunk: 'RoamingPage' },
        { chunk: 'SpacePage' },
        { chunk: 'SettingsPage' },
      ] as const;
      for (const item of mainWarmers) {
        if (cancelled) return;
        // 普通 fetch 只缓存字节。它不能证明更深层 JS/CSS 已就绪；此时执行 import
        // 会把瞬时失败写进浏览器模块表，随后同 URL 的真实点击和短重试仍会失败。
        // 实际访问沿原 lazySafe/Suspense 挂载，成功访问过的页面仍由 visitedTabs 常驻。
        if (!await preloadReleaseChunk(item.chunk) || cancelled) continue;
      }
      if (!cancelled) {
        await preloadReleaseChunks(DETAIL_PAGE_CHUNKS, { gapMs: 90, cancelled: () => cancelled });
      }
    };
    let idleId: number | null = null;
    let fallbackTimer: number | null = null;
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(() => { void warm(); }, { timeout: 900 });
    } else {
      fallbackTimer = window.setTimeout(() => { void warm(); }, 240);
    }
    return () => {
      cancelled = true;
      if (fallbackTimer != null) window.clearTimeout(fallbackTimer);
      if (idleId != null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
    };
  }, [gameOverlayShell, minimalChatMode]);

  // 极简版是硬路由边界：即使旧缓存记着首页/设置，重开也只挂聊天页，其他页面不在后台渲染。
  if (minimalChatMode) return <ChatPage />;
  if (gameOverlayShell) return <ChatPage />;

  const isMainTab = MAIN_TABS.includes(currentPage as any);
  // 首次点一个主标签时，当前页必须在本轮 render 立即挂载；不能先画一帧空白再等 effect 把它记进 visitedTabs。
  const shouldMountMainTab = (tab: string) => visitedTabs.has(tab) || currentPage === tab;

  return (
    <div className="app-page-stage relative z-[1] isolate h-full">
      {/* 四九九〇批（N11二期）：主五页签切换淡现 main-tab-enter——子页早有 0.25s 淡入
          （SubPageRouter 的 animate-page-enter），最高频的主页签反而一直是硬切。keep-alive
          的 display:none→block 天然重启 CSS 动画，纯加类零 JS；纯 opacity 零几何（不碰
          键盘封印区），装饰性动效进 motion-off 闸（词汇定义在 motion.css 四九九〇段）。 */}
      {shouldMountMainTab('home') && (
        <div className="app-frost-scope relative z-[1] h-full main-tab-enter" style={{ display: currentPage === 'home' ? 'block' : 'none' }}>
          <HomePage />
        </div>
      )}
      {shouldMountMainTab('roaming') && (
        <div className="app-frost-scope relative z-[1] h-full main-tab-enter" style={{ display: currentPage === 'roaming' ? 'block' : 'none' }}>
          <Suspense fallback={mainTabLoading}><RoamingPage /></Suspense>
        </div>
      )}
      {shouldMountMainTab('chat') && (
        <div className="app-frost-scope relative z-[1] h-full main-tab-enter" style={{ display: currentPage === 'chat' ? 'block' : 'none' }}>
          <ChatPage />
        </div>
      )}
      {shouldMountMainTab('space') && (
        <div className="app-frost-scope relative z-[1] h-full main-tab-enter" style={{ display: currentPage === 'space' ? 'block' : 'none' }}>
          <Suspense fallback={mainTabLoading}><SpacePage /></Suspense>
        </div>
      )}
      {shouldMountMainTab('settings') && (
        <div className="app-frost-scope relative z-[1] h-full main-tab-enter" style={{ display: currentPage === 'settings' ? 'block' : 'none' }}>
          <Suspense fallback={mainTabLoading}><SettingsPage /></Suspense>
        </div>
      )}
      {!isMainTab && <div className="app-frost-scope relative z-[1] h-full"><SubPageRouter page={currentPage} /></div>}
    </div>
  );
}

// 连续闪退保护提示（一六五批）：main.tsx 检测到10分钟内第3次冷启动会挂 no-frost 根类关掉全站磨砂，
// 这里给用户一句人话说明，免得TA以为"磨砂坏了"。只在触发的这次会话显示，可点掉。
function NoFrostBanner() {
  const [show, setShow] = useState<boolean>(() => !!(window as any).__pgyNoFrost);
  const restoreFrost = () => {
    // 六〇五〇批复评：保护态只该替用户挡住一次崩溃风险，不能在用户明确确认后
    // 继续悄悄压掉全站磨砂。点「恢复磨砂」立即撤闸，并清空本轮冷启指纹；
    // 真有新的连续前台闪退，下一轮仍会重新触发保护，安全兜底没有被删除。
    document.documentElement.classList.remove('no-frost');
    (window as any).__pgyNoFrost = false;
    try { localStorage.setItem('pgy-boots', '[]'); } catch { /* 不阻断恢复 */ }
    setShow(false);
  };
  if (!show) return null;
  return (
    // pgy-top-float：悬浮球展开期顶部悬浮件统一隐形（二四七〇批，见 index.css 同名规则）
    <div className="pgy-top-float fixed top-0 inset-x-0 z-[99] px-4 py-2 bg-[#8a6d3b] text-white text-[12px] leading-relaxed flex items-start gap-2" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
      <span className="flex-1">检测到短时间内多次启动，已临时减少磨砂效果。恢复后重新进入页面即可生效。</span>
      <button onClick={restoreFrost} className="shrink-0 px-2 py-0.5 rounded bg-white/20">恢复磨砂</button>
    </div>
  );
}

function SecureVoiceHandoffOverlay() {
  const [active] = useState(() => isSecureVoiceHandoffTarget());
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active) return;
    return installSecureVoiceHandoffReceiver({ onError: setError });
  }, [active]);
  if (!active) return null;
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-5 pgy-overlay">
      <div className="relative w-full max-w-sm modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-5 text-center shadow-xl">
        <div className="text-sm font-medium text-brown dark:text-white">正在接续这台设备上的资料</div>
        <div className="mt-2 text-xs leading-5 text-brown-light/80 dark:text-white/70">聊天、设置、接入密钥和本机图片只在这两个页面之间传递，不会上传到服务器。</div>
        <div className="mt-4 text-xs text-brown-light/65 dark:text-white/60">{error || '完成后会回到原来的完整页面，再点一次麦克风即可录音。'}</div>
      </div>
    </div>
  );
}

function MainApp() {
  // B21（1017）：非 [1m] Claude 角色的同窗自压缩线 >16.5 万时，按正常设置修改路径规整一次。
  useClaudeCompactCapNormalization();
  const roleTheme = useActiveRoleThemeData();
  const initChat = useChatStore((s) => s.init);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const currentPage = useAppStore((s) => s.currentPage);
  const syncRoamFromBackend = useRoamStore((s) => s.syncFromBackend);
  const roamActive = useRoamStore((s) => s.roamActive);
  const activeRoamSessionCount = useRoamStore((s) => s.activeSessions.length);
  const globalFontSize = useAppStore((s) => s.globalFontSize);
  const fontScale = useAppStore((s) => s.fontScale);
  const globalCardOpacity = useAppStore((s) => s.cardOpacity);
  const globalCardBgOpacity = useAppStore((s) => s.cardBgOpacity);
  const globalTileOpacity = useAppStore((s) => s.tileOpacity);
  const globalThemeColors = useAppStore((s) => s.themeColors);
  const globalThemeColorsNight = useAppStore((s) => s.themeColorsNight);
  const activePaletteSeeds = useAppStore((s) => s.activePaletteSeeds);
  const darkMode = useAppStore((s) => s.darkMode);
  const globalBarAlpha = useAppStore((s) => s.barAlpha ?? null);
  const globalBubbleAlpha = useAppStore((s) => s.bubbleAlpha ?? 0.54);
  const globalDockOpacity = useAppStore((s) => s.dockOpacity ?? 0.66);
  const globalWatermarkDayOpacity = useAppStore((s) => s.watermarkDayOpacity);
  const globalWatermarkNightOpacity = useAppStore((s) => s.watermarkNightOpacity);
  const globalBubbleBlurPx = useAppStore((s) => s.bubbleBlurPx ?? null);
  const globalBarBlurPx = useAppStore((s) => s.barBlurPx ?? null);
  const globalTileBlurPx = useAppStore((s) => s.tileBlurPx ?? null);
  const globalCardBlurPx = useAppStore((s) => s.cardBlurPx ?? null);
  const globalSpaceCardMixPct = useAppStore((s) => s.spaceCardMixPct ?? 0.52);
  const globalSpaceCardBlurPx = useAppStore((s) => s.spaceCardBlurPx ?? null);
  const globalBubbleShadowStrength = useAppStore((s) => s.bubbleShadowStrength ?? 1);
  const globalCardShadowStrength = useAppStore((s) => s.cardShadowStrength ?? 1);
  const motionEffects = useAppStore((s) => s.motionEffects);
  const uiShellMode = useAppStore((s) => s.uiShellMode);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  useEffect(() => {
    document.documentElement.setAttribute('data-ui-shell', uiShellMode);
    const dark = useAppStore.getState().darkMode === 'dark';
    syncAppleStatusBarStyle(uiShellMode, dark);
    return () => document.documentElement.removeAttribute('data-ui-shell');
  }, [uiShellMode, darkMode]);
  const globalThemeSkin = useAppStore((s) => s.themeSkin);
  const cardOpacity = roleThemeValue(roleTheme, 'cardOpacity', globalCardOpacity);
  const cardBgOpacity = roleThemeValue(roleTheme, 'cardBgOpacity', globalCardBgOpacity);
  const tileOpacity = roleThemeValue(roleTheme, 'tileOpacity', globalTileOpacity);
  const themeColors = roleThemeValue(roleTheme, 'themeColors', globalThemeColors);
  const themeColorsNight = roleThemeValue(roleTheme, 'themeColorsNight', globalThemeColorsNight);
  const barAlpha = roleThemeValue(roleTheme, 'barAlpha', globalBarAlpha);
  const bubbleAlpha = roleThemeValue(roleTheme, 'bubbleAlpha', globalBubbleAlpha);
  const dockOpacity = roleThemeValue(roleTheme, 'dockOpacity', globalDockOpacity);
  const watermarkDayOpacity = roleThemeValue(roleTheme, 'watermarkDayOpacity', globalWatermarkDayOpacity);
  const watermarkNightOpacity = roleThemeValue(roleTheme, 'watermarkNightOpacity', globalWatermarkNightOpacity);
  const bubbleBlurPx = roleThemeValue(roleTheme, 'bubbleBlurPx', globalBubbleBlurPx);
  const barBlurPx = roleThemeValue(roleTheme, 'barBlurPx', globalBarBlurPx);
  const tileBlurPx = roleThemeValue(roleTheme, 'tileBlurPx', globalTileBlurPx);
  const cardBlurPx = roleThemeValue(roleTheme, 'cardBlurPx', globalCardBlurPx);
  const spaceCardMixPct = roleThemeValue(roleTheme, 'spaceCardMixPct', globalSpaceCardMixPct);
  const spaceCardBlurPx = roleThemeValue(roleTheme, 'spaceCardBlurPx', globalSpaceCardBlurPx);
  const bubbleShadowStrength = roleThemeValue(roleTheme, 'bubbleShadowStrength', globalBubbleShadowStrength);
  const cardShadowStrength = roleThemeValue(roleTheme, 'cardShadowStrength', globalCardShadowStrength);
  const themeSkin = roleThemeValue(roleTheme, 'themeSkin', globalThemeSkin);

  // 无极调色盘的“玻璃跟随”需要一个明确的材质闸。颜色角色在生成器里已经
  // 同源；这枚类只阻止聊天输入框等旧 CSS 再掺一层中性灰。角色/群聊专属
  // 主题优先，进入专属主题时不借用全局色板的跟随状态。
  useEffect(() => {
    const enabled = !roleTheme && activePaletteSeeds?.glassTint === true;
    document.documentElement.classList.toggle('palette-glass-follow', enabled);
    return () => document.documentElement.classList.remove('palette-glass-follow');
  }, [activePaletteSeeds, roleTheme]);

  // 六三九〇批二次定稿：桌面壳挂普通聊天事务，但显示为半透明直播弹幕层。
  // 它不是 game quota mode，不改会话钥匙、提示词或记忆入口；并保留用户当前的单聊/群聊选择。
  useEffect(() => {
    if (!isGameOverlayShell()) return;
    const app = useAppStore.getState();
    if (app.currentPage !== 'chat') app.setPage('chat');
    document.documentElement.classList.add('pgy-game-overlay');
    document.title = 'Lapis · 游戏悬浮陪聊';
    return () => document.documentElement.classList.remove('pgy-game-overlay');
  }, []);

  // 八〇〇批·动效总闸：用户关掉「动态效果」或系统开了「减少动态效果」，都挂 html.motion-off——
  // index.css 单套规则统一停掉装饰性循环动画（呼吸/星闪/流星/水波/光斑等），
  // 加载转圈、"正在输入"三点等功能反馈不在闸内。环境氛围层由 Layout 直接不挂载（真省性能）。
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => document.documentElement.classList.toggle('motion-off', !motionEffects || mq.matches);
    apply();
    try { mq.addEventListener('change', apply); } catch { /* 老WebKit只有addListener，不支持就不跟随系统切换 */ }
    return () => { try { mq.removeEventListener('change', apply); } catch { /* 同上 */ } };
  }, [motionEffects]);

  // 一二二一批·极地皮肤根类（照 theme-pearl-water 同款）：themeSkin='polar' 时挂 html.skin-polar，
  // index.css 据此把主页/空间去框裸排版的 v4 墨色族从写死暖棕重调成极地冷墨（昼板岩蓝/夜冰白）。
  // 组件级换装（底栏图标/氛围层）各自读 store，不依赖这个类；这个类只服务纯 CSS 层。
  // 五〇三〇批：像素农场同席挂 html.skin-farm（v4 墨色不重调——暖棕墨配米纸昼面天生合适，
  // 类只服务清壁纸兜底渐变等纯 CSS 件）。
  useEffect(() => {
    document.documentElement.classList.toggle('skin-polar', themeSkin === 'polar');
    document.documentElement.classList.toggle('skin-farm', themeSkin === 'farm');
    document.documentElement.classList.toggle('skin-celestial', themeSkin === 'celestial');
    document.documentElement.classList.toggle('skin-linen', themeSkin === 'linen');
    document.documentElement.classList.toggle('skin-starline', themeSkin === 'starline');
  }, [themeSkin]);

  useEffect(() => {
    initChat();
  }, [initChat]);

  // 夜间维护占用信号：游戏助手/小游戏可见时持续续租，普通聊天只由真实交互刷新。
  // 它只让后台维护让路，不限制用户主动聊天或游戏里的角色调用。
  useEffect(() => installMemoryMaintenancePresence(), []);
  useEffect(() => installPrivateMaintenanceRouteSync(), []);

  // iPhone 主屏幕通知点开后回到同一个角色的普通聊天；只切界面，不另建手表会话或记忆。
  useEffect(() => {
    const openChat = (aiIdRaw: unknown) => {
      const aiId = String(aiIdRaw || '').replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 120);
      if (!aiId) return;
      const app = useAppStore.getState();
      if (!app.roles.some((role) => role.id === aiId)) return;
      app.setCurrentRoom(null);
      app.setCurrentAiId(aiId);
      app.setPage('chat');
    };
    const params = new URLSearchParams(window.location.search);
    const initialAiId = params.get('wearableAiId');
    if (initialAiId) {
      openChat(initialAiId);
      params.delete('wearableAiId');
      const query = params.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'fall-wearable-open-chat') openChat(event.data.aiId);
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, []);

  // 漫游在服务器持续运行，不能依赖用户先打开「漫游」页才把运行态水合回来。
  // 这里只读状态：启动、回前台、PWA pageshow 和当前角色变化时同步；已运行时才低频复查结束状态。
  // 一七四〇批：立即同步与「45s低频复查」拆成两个 effect——旧版把 roamActive/activeRoamSessionCount
  // 放进同一依赖数组，开机第一轮应答一落地、这俩值一翻转，effect 重跑又立即 sync() 一次，
  // 线上瀑布实测开机 roam/status 因此多打一整波（4发）。拆开后开机稳定一波两发。
  useEffect(() => {
    const sync = () => {
      // 漫游页自己按右上角持久化选择的角色同步；聊天页的 currentAiId
      // 不能在这里覆盖漫游页选中的 A。
      if (!document.hidden && useAppStore.getState().currentPage !== 'roaming') syncRoamFromBackend(currentAiId);
    };
    sync();
    const onVisible = () => { if (!document.hidden) sync(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
    };
  }, [currentAiId, syncRoamFromBackend]);
  useEffect(() => {
    if (!(roamActive || activeRoamSessionCount > 0)) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && useAppStore.getState().currentPage !== 'roaming') syncRoamFromBackend(currentAiId);
    }, 45000);
    return () => window.clearInterval(timer);
  }, [roamActive, activeRoamSessionCount, currentAiId, syncRoamFromBackend]);

  // 统一大脑补账：老版本近期消息补入共同时间线并回连记忆证据。
  // 空闲时、每设备12小时最多一次，绝不挡首屏，也不调用任何模型。
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      void import('./utils/memoryV2').then(async (m) => {
        // 非聊天板块/小游戏没有本机消息库可反推，先补它们上次明确失败的共同时间线事件。
        await m.retryMemoryEventOutbox();
        const repaired = await m.backfillRecentMemoryEventsV2();
        // 12小时全量补账没运行时，仍快速核对最近一小段；内容没变化时零写入。
        if (!repaired) await m.syncRecentMemoryEventsV2();
      }).catch(() => {});
    };
    const idle = (window as any).requestIdleCallback
      ? (window as any).requestIdleCallback(run, { timeout: 8000 })
      : window.setTimeout(run, 3500);
    return () => {
      cancelled = true;
      if ((window as any).cancelIdleCallback) (window as any).cancelIdleCallback(idle);
      else clearTimeout(idle);
    };
  }, []);

  // 二三七〇批·本机数据保险栓：整库聊天史都在 IndexedDB，默认是浏览器可静默清除的
  // best-effort 存储。开机空闲时申请一次 persist()（已持久=零动作、被拒=静默，下次开机再试）。
  useEffect(() => {
    const t = window.setTimeout(() => {
      void import('./utils/storagePersist').then((m) => m.ensurePersistentStorageAtBoot()).catch(() => {});
    }, 6000);
    return () => window.clearTimeout(t);
  }, []);

  // 自动唤醒(加性功能)：把已开启角色的配置同步给后端调度，并按需启动"消息落聊天"的轮询。
  // 没有任何角色开自动唤醒时，这里零动作(syncAllAutoWake 跳过未配置角色、ensureAutoWakeInbox 不起轮询)——全关=零影响。
  useEffect(() => {
    syncAllAutoWake().catch(() => {});
    ensureAutoWakeInbox();
    ensurePhonePlayInbox();
    ensureWearableInbox();
    ensureChatBackupTimer(); // 聊天备份(默认关)：开着才起12小时定时器，关=零动作
    // 四三二〇批·设置档云保险(默认开)：新档案自动恢复检查+设置变更防抖推送；未填接入密钥=零请求。
    // freshBoot 必须用模块作用域的出生快照（下方 SETTINGS_FRESH_BOOT）：挂载后开机链早有 set()
    // 把默认档写进 localStorage，这里现读永远"已有档"＝新设备自动恢复静默失效。
    void import('./utils/settingsCloudBackup').then((m) => m.ensureSettingsCloudBackup(SETTINGS_FRESH_BOOT)).catch(() => {});
    // 记忆写入曾在“请求已提交、响应却断了”时静默丢游标。启动时只补偿上次明确失败的有界队列；
    // 成功项会先按正文幂等核对，不制造第二套库或重复卡片。
    void import('./utils/memoryService').then((m) => m.retryMemoryWriteOutbox()).catch(() => {});
    // 回前台加速(2026-07-10 治"切后台回来恢复慢")：后台时所有定时器被系统冻结，
    // 一回前台立刻拉一次唤醒收件箱，不等下一个30秒周期。WS 重连 ws.ts 里已有。
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      pokeInboxNow();
      void pokePhonePlayInbox();
      pokeWearableInbox();
      // 切后台时Supabase旁路可能被冻结；回来后先重放跨板块失败项，再按消息指纹补聊天事件。
      void import('./utils/memoryV2').then(async (m) => {
        await m.retryMemoryEventOutbox();
        await m.syncRecentMemoryEventsV2();
      }).catch(() => {});
      void import('./utils/memoryService').then((m) => m.retryMemoryWriteOutbox()).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    void import('./utils/roamGroupRuntimeSync').then(module => { if (!disposed) stop = module.startAutonomousRoomSync(); });
    return () => { disposed = true; stop?.(); };
  }, []);

  // 许愿池每周自动仪式：开关打开的角色在 App 启动/回到前台时自行检查许愿与免费捞取额度。
  // 手动让 TA 许愿、花日安额外捞取都走另一条入口，不读也不写自动额度，因此可以不限次数。
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (cancelled || document.hidden) return;
      void import('./utils/wishingWellSchedule').then((m) => m.runWeeklyAutoWishes()).catch(() => {});
    };
    const startup = window.setTimeout(run, 4500);
    const interval = window.setInterval(run, 6 * 60 * 60 * 1000);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('pageshow', run);
    return () => {
      cancelled = true;
      window.clearTimeout(startup);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('pageshow', run);
    };
  }, []);

  // Ombre 自动互通(加性·默认关)：name新增 N 条Fall记忆后，自动把新记忆喂给 Ombre 大脑。
  // 这里保留消息变化时的轻量兜底检查；真正写入记忆时 memoryService 也会触发检查。
  useEffect(() => {
    let prevLen = useChatStore.getState().messages.length;
    const unsub = useChatStore.subscribe((s) => {
      if (s.messages.length !== prevLen) { prevLen = s.messages.length; void maybeAutoPushOmbre(); }
    });
    return unsub;
  }, []);

  // 看手机 app_usage 是设备遥测(每几分钟灌一条)，会堆到几万条。每次打开 app 顺手修剪到最近 2000，
  // 不再只靠用户打开"看手机"页才修剪(用户很少开→曾堆到 3.6 万)。删旧无损，"最常用"看的就是近期。
  useEffect(() => {
    (async () => {
      try {
        const { count } = await supabase.from('app_usage').select('id', { count: 'exact', head: true });
        if ((count || 0) > 2200) {
          const { data: cutoff } = await supabase.from('app_usage').select('created_at').order('created_at', { ascending: false }).range(2000, 2000);
          if (cutoff?.[0]) await supabase.from('app_usage').delete().lt('created_at', (cutoff[0] as any).created_at);
        }
      } catch { /* 修剪失败不影响使用 */ }
    })();
  }, []);

  // 首次启动播种内置默认预设(只播一次；播成功才标记，失败下次再试)。
  useEffect(() => {
    if (useAppStore.getState().tavernSeeded) return;
    (async () => {
      try {
        const res = await fetch('/defaults/preset-default.json');
        if (!res.ok) return;
        const json = await res.json();
        const parsed = parsePresetFile(json, '默认');
        parsed.name = '默认'; // 用户要求:内置默认预设就叫"默认"
        useAppStore.getState().addPreset(parsed);
        useAppStore.getState().setTavernSeeded();
      } catch { /* 失败下次启动再试 */ }
    })();
  }, []);

  // 八一五：不再开机后台 import 二十多个页面。旧“预热”会在 iPhone 刚开 App 时制造分包
  // 请求洪峰；网络或部署交接只抖一次，没点过的页面也会被提前标成加载失败。页面维持 lazy，
  // 用户真正点开时只取所需分包，并由 lazySafe 做一次450ms短重试。

  useEffect(() => {
    document.documentElement.style.setProperty('font-size', `${14.08 * fontScale}px`, 'important'); // 基数 14.08 = 16×0.88，把用户认可的 88% 缩放烘成默认(fontScale=1.0 即此观感)
  }, [fontScale]);

  // 二九九批·底纹透明度接线(修"改了没反应"空壳·inert-control专查发现)：四芒星底纹(.geo-pattern)的 opacity 以前
  // 硬编码在 index.css,设置里的「底纹透明度」滑块拉了不生效。这里按昼夜把用户设的值发成 --wm-opacity(默认1.0=原样),
  // index.css 里 opacity = 基础值 × var(--wm-opacity,1)。留空/默认=逐字节不变。
  useEffect(() => {
    const wm = darkMode === 'dark' ? (watermarkNightOpacity ?? 0.22) : (watermarkDayOpacity ?? 0.3);
    document.documentElement.style.setProperty('--wm-opacity', String(wm));
  }, [darkMode, watermarkDayOpacity, watermarkNightOpacity]);

  useEffect(() => {
    document.documentElement.style.setProperty('--card-opacity', String(cardOpacity));
    document.documentElement.style.setProperty('--card-opacity-pct', `${Math.round(cardOpacity * 100)}%`);
    document.documentElement.style.setProperty('--card-bg-opacity', String(cardBgOpacity));
    document.documentElement.style.setProperty('--card-bg-overlay', String(1 - cardBgOpacity));
    document.documentElement.style.setProperty('--tile-opacity', String(tileOpacity ?? 0.68));
    document.documentElement.style.setProperty('--tile-opacity-pct', `${Math.round((tileOpacity ?? 0.68) * 100)}%`);
    // 一九九批·模糊随拉杆：气泡/dock 的透明度也挂到根变量，CSS 里 blur=基础值×拉杆（全方案全皮肤通用）
    document.documentElement.style.setProperty('--bubble-alpha', String(bubbleAlpha ?? 0.54));
    document.documentElement.style.setProperty('--dock-alpha', String(dockOpacity ?? 0.66));
    // 一六二批：卡片真的半透明(用户拉低卡片透明度)时才挂磨砂玻璃类——不透明时不挂，省 GPU
    document.documentElement.classList.toggle('frost-cards', (cardOpacity ?? 1) < 0.99); // 二〇三批：阈值与气泡/UI栏(0.99)统一，96-98%不再"透而不糊"
    // 一六三批·UI栏纯色/磨砂：滑杆没动过(null)完全不挂类=各栏原样；100%挂 solid-bars(纯色、dock去磨砂)；
    // <100%挂 frost-bars(半透明+磨砂)，透明度经 --bar-alpha 交给 CSS/各栏组件合成。
    document.documentElement.style.setProperty('--bar-alpha', String(barAlpha ?? 1));
    document.documentElement.classList.toggle('frost-bars', barAlpha != null && barAlpha < 0.99);
    document.documentElement.classList.toggle('solid-bars', barAlpha != null && barAlpha >= 0.99);
    // 二一四批·模糊度拉杆：用户定了固定模糊(px)就挂变量压过"随透明度变淡"的自动公式；null=删变量回自动
    const blurVar = (name: string, v: number | null) => {
      if (v == null) document.documentElement.style.removeProperty(name);
      else document.documentElement.style.setProperty(name, `${v}px`);
    };
    blurVar('--bubble-blur-px', bubbleBlurPx);
    blurVar('--bar-blur-px', barBlurPx);
    blurVar('--tile-blur-px', tileBlurPx);
    blurVar('--card-blur-px', cardBlurPx);
    // 二五〇〇批：空间线磨砂卡独立变量——mix 是保留底色比例，blur 空着时 CSS 端退回"卡片模糊+4px"。
    document.documentElement.style.setProperty('--space-card-mix', `${Math.round((spaceCardMixPct ?? 0.52) * 100)}%`);
    // “玻璃跟随”统一的是普通玻璃的可见底面，不取消原有空间浓度滑杆。
    // 以 52% 为中点：默认时主页/空间 App 框同浓度；用户再调空间浓度时仍能独立变透/变厚。
    const spaceMixDelta = (spaceCardMixPct ?? 0.52) - 0.52;
    const spaceCardAlpha = Math.max(0.08, Math.min(1, cardOpacity + spaceMixDelta));
    const spaceTileAlpha = Math.max(0.08, Math.min(1, (tileOpacity ?? 0.68) + spaceMixDelta));
    document.documentElement.style.setProperty('--palette-space-card-opacity-pct', `${Math.round(spaceCardAlpha * 100)}%`);
    document.documentElement.style.setProperty('--palette-space-tile-opacity-pct', `${Math.round(spaceTileAlpha * 100)}%`);
    blurVar('--space-card-blur-px', spaceCardBlurPx);
    document.documentElement.style.setProperty('--bubble-shadow-strength-pct', `${Math.round(bubbleShadowStrength * 100)}%`);
    document.documentElement.style.setProperty('--card-shadow-strength-pct', `${Math.round(cardShadowStrength * 100)}%`);
  }, [cardOpacity, cardBgOpacity, tileOpacity, barAlpha, bubbleAlpha, dockOpacity, bubbleBlurPx, barBlurPx, tileBlurPx, cardBlurPx, spaceCardMixPct, spaceCardBlurPx, bubbleShadowStrength, cardShadowStrength]);

  // 主题定制新增可调项 → 合成 CSS 变量（自定义了才设，没自定义走 CSS 默认）：
  // App框(玻璃格子)底色、UI栏 dock 底色、页面背景色（首页/空间的 v4 渐变底跟随页面背景色）。
  // 白天/夜晚各存各的（themeColors / themeColorsNight），按当前模式取值合成。
  useEffect(() => {
    const root = document.documentElement;
    const eff = (darkMode === 'dark' ? themeColorsNight : themeColors) || {};
    const pearlMaterial = Boolean(eff['pearl-material']);
    root.classList.toggle('theme-pearl-water', pearlMaterial);
    // 一七八批：自定义App框颜色时，夜间合成系数从 0.62 对齐到 0.23（与 CSS 默认夜间 23% 一致）——
    // 以前自定义色一到夜里就比默认厚一倍多，磨砂通透感全没了；白天保持 0.62 原观感。
    // 四〇七批：珠光水面方案需要“厚冰”而不是薄雾，单独提高玻璃格子的实体感；不改变其他方案旧手感。
    const tile = eff['tile-bg'];
    const tileBaseAlpha = pearlMaterial ? (darkMode === 'dark' ? 0.54 : 0.72) : (darkMode === 'dark' ? 0.23 : 0.62);
    if (tile) root.style.setProperty('--tile-bg-final', hexToRgba(tile, tileBaseAlpha * (tileOpacity ?? 0.68)));
    else root.style.removeProperty('--tile-bg-final');
    // dock 底色透明度：UI栏滑杆(barAlpha)定制过就听它的(100%=纯色实底)，没定制保持原来的 0.82 磨砂观感
    const dock = eff['dock-bg'];
    if (dock) root.style.setProperty('--dock-bg-final', hexToRgba(dock, barAlpha != null ? barAlpha : 0.82));
    else root.style.removeProperty('--dock-bg-final');
    const page = eff['cream'];
    const ambientA = eff['ambient-a'];
    const ambientB = eff['ambient-b'];
    const ambientC = eff['ambient-c'];
    if (page && (ambientA || ambientB || ambientC)) {
      root.style.setProperty('--v4-bg', [
        `radial-gradient(72% 44% at 8% 0%, color-mix(in srgb, ${ambientA || page} 34%, transparent) 0%, transparent 68%)`,
        `radial-gradient(64% 42% at 96% 22%, color-mix(in srgb, ${ambientB || page} 28%, transparent) 0%, transparent 70%)`,
        `radial-gradient(78% 46% at 48% 100%, color-mix(in srgb, ${ambientC || page} 24%, transparent) 0%, transparent 72%)`,
        `linear-gradient(180deg, ${page} 0%, ${page} 100%)`,
      ].join(', '));
    } else if (page) root.style.setProperty('--v4-bg', `linear-gradient(180deg, ${page} 0%, ${page} 100%)`);
    else root.style.removeProperty('--v4-bg');
  }, [themeColors, themeColorsNight, darkMode, tileOpacity, barAlpha]);

  useEffect(() => {
    const { pwaName, pwaIcon } = useAppStore.getState();
    // 六〇二〇批：未自定义才使用本站默认星轨；已有自定义（含旧存档）必须优先恢复。
    applyPwaIdentity(pwaName, pwaIcon);
  }, [darkMode]);

  const zoomLevel = globalFontSize / 16;

  return (
    <div className="h-full" style={{ zoom: zoomLevel }}>
      <LockScreen /> {/* 二五七批·锁屏：开了才渲染，压在一切之上(z-9990)；冷启动/后台超时回来要密码 */}
      <UpdateBanner scale={zoomLevel} />
      <SysAiBanner />
      <NoFrostBanner />
      <BackupTaskNotice />
      <ManualWindowTaskNotice />
      <ManualCompactTaskNotice />
      <PrivateMaintenanceSyncNotice />
      <LiveFlowNotice />
      <MaintenanceOverlay /> {/* 一〇〇六批·用户点名:压缩/换窗四场景统一磨砂进度弹窗 */}
      <ReminderFeedbackHost />
      <RoleAlarmFeedback />
      <AbyssalShellUrlSync />
      <AppErrorBoundary>
        {uiShellMode === 'abyssal_v2' && !isGameOverlayShell() && !minimalChatMode ? (
          <AbyssalShellGate fallback={mainTabLoading} renderSubPage={(page) => page === 'settings'
            ? <Suspense fallback={mainTabLoading}><SettingsPage /></Suspense>
            : <SubPageRouter page={page} />} />
        ) : (
          <Layout background={<PersistentMainBackgrounds />}>
            {/* 主底图由 Layout 放到 app-shell 的直接后代：绝对定位时以整块物理画布为基准，
                连续铺过 iOS 状态区、顶部栏与页面内容，不再从内容区才开始取样。 */}
            {/* 分包页自己的故障只停住内容区；底栏和主页面导航继续可用。换到别页时 resetKey
                立即清掉该页错误，不再让一个二级功能把整套 App 一起锁死。 */}
            <AppErrorBoundary resetKey={currentPage}>
              <PageRouter />
            </AppErrorBoundary>
          </Layout>
        )}
      </AppErrorBoundary>
    </div>
  );
}

// HTTP→HTTPS 同设备搬家期间只挂接收器，不挂主应用。旧实现把 Overlay 压在完整 App 上面，
// 但 App 的开机同步/云备份/自动唤醒 effect 仍会照跑，可能拿 HTTPS 旧档或出厂角色反写，
// 覆盖刚从 HTTP 复制来的 fall-app。接收完成后 reload，再以整套源档启动一次。
export default function App() {
  return isSecureVoiceHandoffTarget() ? <SecureVoiceHandoffOverlay /> : <MainApp />;
}
