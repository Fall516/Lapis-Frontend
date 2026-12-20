import { upgradeBuiltInThemeWallpaper } from './themeAssets.ts';

// 这里只缓存“真正的图片加载任务”，不缓存调用方自己的等待超时。
// 旧实现把 1.8 秒超时得到的 false Promise 永久放进 Map：慢图哪怕随后已经下载完成，
// 本次 App 生命周期里也永远不会再尝试，正是主题底图偶尔一直消失的根因。
const preloadCache = new Map<string, Promise<boolean>>();
const dimensionCache = new Map<string, ThemeImageDimensions>();

export interface ThemeImageDimensions {
  width: number;
  height: number;
}

function addSource(target: Set<string>, value: unknown): void {
  if (typeof value !== 'string') return;
  const source = value.trim();
  if (source && source !== 'none') target.add(source);
}

function effectiveImage(day: unknown, night: unknown, dark: boolean): string {
  const dayImage = typeof day === 'string' ? String(upgradeBuiltInThemeWallpaper(day)) : '';
  if (!dark || night === undefined || night === '') return dayImage;
  return night === 'none' || typeof night !== 'string' ? '' : String(upgradeBuiltInThemeWallpaper(night));
}

/**
 * 冷启动只预解码首屏和五个常驻主页面会用到的底图，不扫描卡片图、头像或全部角色。
 * 这样切页时图片已经进浏览器解码缓存，同时不会让老手机一次常驻几十张大图。
 */
export function collectInitialThemeImages(state: any): string[] {
  const sources = new Set<string>();
  const dark = state?.darkMode === 'dark';
  const night = state?.imagesNight || {};
  const pages = state?.pageBackgrounds || {};

  const currentPage = state?.minimalChatMode ? 'chat' : String(state?.currentPage || 'home');
  const currentRole = (state?.roles || []).find((role: any) => role?.id === state?.currentAiId);
  const currentRoom = (state?.rooms || []).find((room: any) => room?.id === state?.currentRoomId);
  const chatImage = currentRoom?.chatBackground || currentRole?.chatBackground
    || effectiveImage(state?.chatBackground, night['chat-bg'], dark);
  const currentSlot = currentPage === 'chat' ? 'chat-bg' : `page-bg-${currentPage}`;
  addSource(sources, currentSlot === 'chat-bg'
    ? chatImage
    : effectiveImage(pages[currentSlot], night[currentSlot], dark));

  for (const slot of ['page-bg-home', 'page-bg-roaming', 'page-bg-space', 'page-bg-settings']) {
    addSource(sources, effectiveImage(pages[slot], night[slot], dark));
  }

  addSource(sources, chatImage);
  addSource(sources, effectiveImage(state?.topBarBackground, night['bar-top'], dark));
  addSource(sources, effectiveImage(state?.bottomBarBackground, night['bar-bottom'], dark));
  addSource(sources, effectiveImage(state?.chatTopBarImg, night['chat-bar-top'], dark));
  addSource(sources, effectiveImage(state?.chatBottomBarImg, night['chat-bar-bottom'], dark));
  return [...sources];
}

function startThemeImageLoad(src: string): Promise<boolean> {
  const existing = preloadCache.get(src);
  if (existing) return existing;
  const pending = new Promise<boolean>((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(watchdog);
      if (!ready) preloadCache.delete(src); // 坏链路不是永久结论；网络恢复后允许重试。
      resolve(ready);
    };
    // 浏览器偶尔既不触发 load 也不触发 error；硬截止只淘汰这次底层任务，下一拍可建新 Image 重试。
    const watchdog = globalThis.setTimeout(() => finish(false), 12000);
    img.decoding = 'async';
    // 主题切换后的当前底图是首屏资源；明确提权，避免和头像/卡片图在慢网下排队。
    try { (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = 'high'; } catch { /* 老浏览器忽略 */ }
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        dimensionCache.set(src, { width: img.naturalWidth, height: img.naturalHeight });
      }
      // onload 已足够让 CSS 安全接管；decode 只是提前暖解码，Safari 偶尔会让它悬住，不能反过来卡住底图。
      try { void img.decode?.().catch(() => {}); } catch { /* 不支持 decode 不影响显示 */ }
      finish(true);
    };
    img.onerror = () => finish(false);
    img.src = src;
    if (img.complete && img.naturalWidth > 0) finish(true);
  });
  preloadCache.set(src, pending);
  return pending;
}

/** 等待图片可用；超时只结束这位调用方的等待，底层下载继续，成功结果仍可被下一次立即复用。 */
export function preloadThemeImage(source: string, timeoutMs = 1800): Promise<boolean> {
  const src = String(source || '').trim();
  if (!src || typeof Image === 'undefined') return Promise.resolve(false);
  const load = startThemeImageLoad(src);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      resolve(ready);
    };
    const timer = globalThis.setTimeout(() => finish(false), Math.max(250, timeoutMs));
    void load.then(finish, () => finish(false));
  });
}

/** 复用同一张预载图片读取原始宽高，供键盘过渡带和完整页面使用同一套 cover 几何。 */
export async function readThemeImageDimensions(source: string, timeoutMs = 2600): Promise<ThemeImageDimensions | null> {
  const src = String(source || '').trim();
  if (!src) return null;
  const cached = dimensionCache.get(src);
  if (cached) return cached;
  if (!await preloadThemeImage(src, timeoutMs)) return null;
  return dimensionCache.get(src) || null;
}

export async function preloadThemeImages(sources: Iterable<string>): Promise<void> {
  const unique = [...new Set([...sources].map((source) => String(source || '').trim()).filter(Boolean))];
  if (!unique.length) return;
  // 启动遮罩只等当前页第一张。其余大图逐张后台暖缓存，避免 2G/手机端同时解码五张全屏图。
  await preloadThemeImage(unique[0], 4500);
  const prefetchRest = async () => {
    for (const source of unique.slice(1)) await preloadThemeImage(source, 6000);
  };
  const idle = (globalThis as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => void) | undefined;
  if (idle) idle(() => { void prefetchRest(); }, { timeout: 1200 });
  else globalThis.setTimeout(() => { void prefetchRest(); }, 350);
}
