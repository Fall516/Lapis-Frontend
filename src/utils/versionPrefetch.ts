// 前台发现更新时提前预载入口所列资源，减少切换时下载等待；不执行JS、不应用CSS、不导航。
// Chromium/WebKit夹具验证此preload方式可复用HTTP缓存；系统仍可能回收缓存，不能保证下次免下载。
// 只合并在途工作，不把曾经成功的Promise当成永久缓存凭证。换版/隐藏/卸载会撤销本轮排队。

export interface VersionPrefetchState {
  hash: string;
  total: number;
  done: number;
  failed: number;
  finished: boolean;
  cancelled?: boolean;
}

export type AssetWarmer = (url: string, signal?: AbortSignal) => Promise<boolean>;

const ASSET_RE = /(?:src|href)="(\/assets\/[A-Za-z0-9._-]+\.(?:js|css))"/g;
const CONCURRENCY = 3;
const WARM_TIMEOUT_MS = 90_000;

export function versionAssetUrls(html: string): string[] {
  return [...new Set([...String(html || '').matchAll(ASSET_RE)].map((m) => m[1]))];
}

export const preloadIntoHttpCache: AssetWarmer = (url, signal) => new Promise<boolean>((resolve) => {
  if (signal?.aborted) { resolve(false); return; }
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = url.endsWith('.css') ? 'style' : 'script';
  link.crossOrigin = 'anonymous';
  link.href = url;
  let timer = 0;
  let settled = false;
  const abort = () => settle(false);
  const settle = (ok: boolean) => {
    if (settled) return;
    settled = true;
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    link.onload = link.onerror = null;
    link.remove(); resolve(ok);
  };
  link.onload = () => settle(true);
  link.onerror = () => settle(false);
  timer = window.setTimeout(() => settle(false), WARM_TIMEOUT_MS);
  signal?.addEventListener('abort', abort, { once: true });
  document.head.appendChild(link);
});

let active: { hash: string; html: string; signal?: AbortSignal; controller: AbortController;
  promise: Promise<VersionPrefetchState> } | undefined;

export function prefetchVersion(hash: string, html: string,
  onProgress?: (state: VersionPrefetchState) => void, warm: AssetWarmer = preloadIntoHttpCache,
  signal?: AbortSignal): Promise<VersionPrefetchState> {
  if (active && active.hash === hash && active.html === html && active.signal === signal
    && !active.controller.signal.aborted) return active.promise;
  active?.controller.abort();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const urls = versionAssetUrls(html);
  const state: VersionPrefetchState = { hash, total: urls.length, done: 0, failed: 0, finished: false };
  const progress = () => { try { onProgress?.({ ...state }); } catch { /* observer cannot break queue cleanup */ } };
  const run = Promise.resolve().then(async () => {
    let next = 0;
    const worker = async () => {
      while (!controller.signal.aborted && next < urls.length) {
        const url = urls[next++];
        let ok = false;
        try { ok = await warm(url, controller.signal); } catch { ok = false; }
        if (controller.signal.aborted) break;
        if (!ok) state.failed += 1;
        state.done += 1;
        progress();
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
    state.finished = true;
    if (controller.signal.aborted) state.cancelled = true;
    progress();
    return { ...state };
  }).finally(() => {
    signal?.removeEventListener('abort', abort);
    if (active?.controller === controller) active = undefined;
  });
  active = { hash, html, signal, controller, promise: run };
  return run;
}
