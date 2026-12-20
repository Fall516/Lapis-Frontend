// 一一一一批·取包失败原地重取（用户反馈「这一页内容没取到」横条老是出现，聊天其实完整）。
// 线上实录：同版本、文件都在服务器上，iOS 回前台头一瞬网络未就绪，取包失败后横条长挂。
// 做法：失败的样式表（按地址归档，见 preloadNoticeIdentity）先等页面可见、联网、健康+入口探测
// 通过（与 reloadRecovery 手动总闸同口径），再原地重挂同一份样式表；成功只撤回该地址自己的提示 ID。
// HEAD 确认 404/缺件＝部署换代，立即停手交给新版本提示/staleChunkRecovery；有限次带退避仍失败
// 也停手，横条与手动重试入口原样保留。
// JS 不在此重取：WebKit/Chromium 的模块表会记住失败的 JS 地址，同址再 import 不发请求直接失败
// （一一一一批真实浏览器夹具实测），且 Vite 会把这里的 import 也包进 preload 助手、失败时被
// 一七二红线吞成空模块冒充成功。该模块只有整页重进才能取回，所以 JS 失败保留手动入口。
// 一七二批最终红线：本文件绝不 reload/replace/导航，不改路由、缓存或用户数据。
import {
  notePreloadNotice,
  pendingPreloadResources,
  preloadAssetBasename,
  subscribePreloadResources,
  withdrawPreloadNotices,
  type PreloadResourceFailure,
} from './preloadNoticeIdentity.ts';

const RETRY_BACKOFF_MS = [600, 1_500, 4_000, 10_000] as const;
export const MAX_PRELOAD_RESOURCE_RETRIES = RETRY_BACKOFF_MS.length;
const PROBE_TIMEOUT_MS = 4_500;
const STYLESHEET_TIMEOUT_MS = 10_000;
const ENTRY_RE = /^assets\/[A-Za-z0-9._-]+\.js$/;
const STYLESHEET_PATH_RE = /^\/assets\/[A-Za-z0-9._-]+\.css$/;

export interface PreloadAutoRecoveryDeps {
  origin: string;
  fetchImpl: typeof fetch;
  isVisible: () => boolean;
  isOnline: () => boolean;
  /** 页面可见性/联网可能变化时回调（online、visibilitychange、pageshow）。 */
  listen: (callback: () => void) => () => void;
  sleep: (ms: number) => Promise<void>;
  remountStylesheet: (url: string) => Promise<boolean>;
  onRecovered: (ids: number[]) => void;
  /** 每份样式表的最终结局（撤回/部署缺件/有限次用尽），只供结构化观测。 */
  onOutcome?: (outcome: { url: string; result: 'auto-withdrawn' | 'deploy-404' | 'kept'; tries: number; count: number }) => void;
}

type ItemState = 'pending' | 'recovered' | 'missing' | 'exhausted';
interface Item { url: string; path: string; ids: Set<number>; tries: number; state: ItemState }

const timeoutSignal = (ms: number): AbortSignal | undefined => {
  try { return AbortSignal.timeout(ms); } catch { return undefined; }
};

/** 与手动总闸同口径：服务健康、前端健康、当前入口真实可取（挡 HTML 冒充与缺件标记）。 */
export async function probeFrontendReady(fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const now = Date.now();
    const signal = timeoutSignal(PROBE_TIMEOUT_MS);
    const response = await fetchImpl(`/api/health?preloadProbe=${now}`, { cache: 'no-store', signal });
    if (!response.ok) return false;
    const health = await response.json();
    const entry = String(health?.frontend?.entryJs || '');
    if (health?.frontend?.healthy !== true || !ENTRY_RE.test(entry)) return false;
    const asset = await fetchImpl(`/${entry}?__preloadVerify=${now}`, { method: 'HEAD', cache: 'no-store', signal });
    return asset.ok && asset.headers.get('x-pgy-asset-missing') !== '1'
      && /(javascript|ecmascript)/i.test(String(asset.headers.get('content-type') || ''));
  } catch {
    return false;
  }
}

function untilUsable(deps: PreloadAutoRecoveryDeps, stopped: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const usable = () => deps.isVisible() && deps.isOnline();
    if (usable()) { resolve(); return; }
    const off = deps.listen(() => {
      if (stopped() || !usable()) return;
      off();
      resolve();
    });
  });
}

function resolveStylesheet(failure: PreloadResourceFailure, origin: string): URL | null {
  try {
    const url = new URL(failure.url, origin);
    return url.origin === origin && STYLESHEET_PATH_RE.test(url.pathname) && !url.search && !url.hash ? url : null;
  } catch {
    return null;
  }
}

export function createPreloadAutoRecovery(deps: PreloadAutoRecoveryDeps) {
  const items = new Map<string, Item>();
  let running: Promise<void> | null = null;
  let stopped = false;
  const pending = () => [...items.values()].filter((item) => item.state === 'pending');
  const outcome = (item: Item, result: 'auto-withdrawn' | 'deploy-404' | 'kept', count: number) => {
    try { deps.onOutcome?.({ url: item.url, result, tries: item.tries, count }); } catch { /* 观测异常不影响恢复 */ }
  };

  const refetch = async (item: Item): Promise<ItemState> => {
    let head: Response;
    try {
      head = await deps.fetchImpl(`${item.path}?__preloadVerify=${Date.now()}`, { method: 'HEAD', cache: 'no-store', signal: timeoutSignal(PROBE_TIMEOUT_MS) });
    } catch { return 'pending'; }
    if (head.status === 404 || head.status === 410 || head.headers.get('x-pgy-asset-missing') === '1') return 'missing';
    if (!head.ok || !/text\/css/i.test(String(head.headers.get('content-type') || ''))) return 'pending';
    try {
      return (await deps.remountStylesheet(item.url)) ? 'recovered' : 'pending';
    } catch { return 'pending'; }
  };

  const loop = async () => {
    while (!stopped) {
      const waiting = pending();
      if (!waiting.length) return;
      const round = Math.min(...waiting.map((item) => item.tries));
      await deps.sleep(RETRY_BACKOFF_MS[Math.min(round, RETRY_BACKOFF_MS.length - 1)]);
      await untilUsable(deps, () => stopped);
      if (stopped) return;
      const batch = pending();
      for (const item of batch) item.tries += 1;
      if (await probeFrontendReady(deps.fetchImpl)) {
        for (const item of batch) {
          if (stopped || item.state !== 'pending') continue;
          const result = await refetch(item);
          if (item.state !== 'pending') continue;
          item.state = result;
          if (result === 'recovered') {
            const ids = [...item.ids];
            item.ids.clear();
            try { deps.onRecovered(ids); } catch { /* 提示层异常不影响已取回的资源 */ }
            outcome(item, 'auto-withdrawn', ids.length);
          } else if (result === 'missing') outcome(item, 'deploy-404', item.ids.size);
        }
      }
      for (const item of batch) {
        if (item.state !== 'pending' || item.tries < MAX_PRELOAD_RESOURCE_RETRIES) continue;
        item.state = 'exhausted';
        outcome(item, 'kept', item.ids.size);
      }
    }
  };

  const kick = () => {
    if (running || stopped) return;
    running = loop().catch(() => {}).finally(() => {
      running = null;
      if (pending().length) kick();
    });
  };

  return {
    add(failure: PreloadResourceFailure) {
      if (stopped) return;
      const url = resolveStylesheet(failure, deps.origin);
      if (!url) return;
      let item = items.get(url.href);
      if (!item) {
        item = { url: url.href, path: url.pathname, ids: new Set(), tries: 0, state: 'pending' };
        items.set(url.href, item);
      }
      item.ids.add(failure.id);
      // 新失败事件给新的有限预算；已确认缺件（部署换代）的不再自动重取。
      if (item.state === 'recovered' || item.state === 'exhausted') { item.state = 'pending'; item.tries = 0; }
      kick();
    },
    async idle() { while (running) await running; },
    stop() { stopped = true; },
  };
}

function remountStylesheet(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const stale = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).filter((link) => link.href === url);
    const fresh = document.createElement('link');
    fresh.rel = 'stylesheet';
    fresh.crossOrigin = '';
    fresh.href = url;
    let timer = 0;
    const finish = (ok: boolean) => {
      window.clearTimeout(timer);
      // 新样式表就位后再摘掉失败的旧节点，层叠顺序不变；Vite 去重仍认得同地址的 stylesheet。
      if (ok) for (const link of stale) link.remove();
      else fresh.remove();
      resolve(ok);
    };
    fresh.addEventListener('load', () => finish(true), { once: true });
    fresh.addEventListener('error', () => finish(false), { once: true });
    timer = window.setTimeout(() => finish(false), STYLESHEET_TIMEOUT_MS);
    const anchor = stale[stale.length - 1];
    if (anchor) anchor.after(fresh);
    else document.head.appendChild(fresh);
  });
}

function browserDeps(): PreloadAutoRecoveryDeps {
  return {
    origin: window.location.origin,
    fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init)) as typeof fetch,
    isVisible: () => document.visibilityState !== 'hidden',
    isOnline: () => navigator.onLine !== false,
    listen: (callback) => {
      window.addEventListener('online', callback);
      window.addEventListener('pageshow', callback);
      document.addEventListener('visibilitychange', callback);
      return () => {
        window.removeEventListener('online', callback);
        window.removeEventListener('pageshow', callback);
        document.removeEventListener('visibilitychange', callback);
      };
    },
    sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
    remountStylesheet,
    onRecovered: (ids) => withdrawPreloadNotices(ids),
    onOutcome: ({ url, result, tries, count }) => notePreloadNotice({ result, kind: 'css', asset: preloadAssetBasename(url), tries, count }),
  };
}

/** main.tsx 启动时安装一次：接管已归档与之后归档的样式表失败。 */
export function installPreloadAutoRecovery(deps?: PreloadAutoRecoveryDeps): () => void {
  if (!deps && (typeof window === 'undefined' || typeof document === 'undefined')) return () => {};
  const recovery = createPreloadAutoRecovery(deps || browserDeps());
  for (const failure of pendingPreloadResources()) recovery.add(failure);
  const unsubscribe = subscribePreloadResources((failure) => recovery.add(failure));
  return () => { unsubscribe(); recovery.stop(); };
}
