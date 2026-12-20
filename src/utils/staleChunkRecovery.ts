// 一〇二六批·陈旧分包静默换版：部署换掉整套哈希文件名后，开着旧版的页面翻到没加载过的
// 分包时，旧 URL 三处（当前发布、等部署窗、14→45 天档案）都取不到——React.lazy 拿到空模块，
// 错误边界把整页送进「崩了一下」恢复卡。其实此刻最该做的是直接换上新版：同标签 replace
// 带 __appv 重进，session 返回证据在开屏分类里就是「返回」，不重播开屏；currentPage 与聊天
// 草稿本来就是持久档，落地还在原页、稿子不丢。
// 安全闸全部前置（缺一即放弃，回到既有手动横幅/恢复卡）：
//  ①服务器健康 + 入口文件 HEAD 三核对（与 reloadWhenServerReady/入口自愈同一套判据）；
//  ②确认服务器入口哈希与本地已加载主包不同名——同版本失败只是网络抖动，reload 取回的
//    是同一份文件，不但无用还会打断正在慢速下载的主模块（一〇一七锁过的合同）；
//  ③一次性 sessionStorage 防环戳：每个目标入口会话内只自动换一次，换过仍失败就交回人工；
//  ④正在输入的可编辑焦点不让行——草稿虽持久化，也不抢用户手里那一下；
//  ⑤在途工作不让行（一〇二六独审补）：私聊/群聊流式回复、待发件箱与固定群聊本地格、
//    服务端持久群聊计划、手动压缩/换窗任务、录音/转写、已附未发文件、生图/截图在途——
//    任何「一刷新就丢或正在烧额度」的活儿在场都判否，交给原恢复卡+手动横幅；
//    汇总判定在 utils/inFlightWork.ts，全只读，读不出按「有在途」挡。
// 本模块只做「确认换版→导航」这一件事；一七二手动链路（pgy:reload-waiting 横幅、恢复卡
// 三键、清缓存）在它判否之后原样接管，一行不少。
import { hasInFlightWork } from './inFlightWork.ts';
import { navigateIfVisible } from './reloadRecovery.ts';

const AUTO_GUARD_KEY = 'pgy-chunk-auto-v1';
const AUTO_GUARD_WINDOW_MS = 30 * 60 * 1000;
const MAIN_JS_RE = /index-[A-Za-z0-9_-]+\.js/;
const ENTRY_RE = /^assets\/index-[A-Za-z0-9_-]+\.js$/;

export interface StaleChunkRecoveryDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  loadedMainName?: () => string | null;
  editableActive?: () => boolean;
  hasInFlightWork?: () => boolean;
  isVisible?: () => boolean;
  readGuard?: () => string | null;
  writeGuard?: (value: string) => void;
  baseUrl?: () => string;
  navigate?: (url: string) => void;
}

const timeoutSignal = (ms: number): AbortSignal | undefined => {
  try { return AbortSignal.timeout(ms); } catch { return undefined; }
};

function loadedMainNameDefault(): string | null {
  try {
    for (const script of Array.from(document.scripts)) {
      const match = String((script as HTMLScriptElement).src || '').match(MAIN_JS_RE);
      if (match) return match[0];
    }
  } catch { /* 取不到当未知处理 */ }
  return null;
}

function editableActiveDefault(): boolean {
  try {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return String((el as HTMLTextAreaElement).value || '').length > 0;
    if (tag === 'INPUT') {
      const type = String((el as HTMLInputElement).type || 'text').toLowerCase();
      const textual = !type || ['text', 'search', 'url', 'tel', 'email', 'password', 'number'].includes(type);
      return textual && String((el as HTMLInputElement).value || '').length > 0;
    }
    return el.isContentEditable === true && String(el.textContent || '').trim().length > 0;
  } catch { return true; } // 读不出焦点状态就不抢导航
}

/**
 * 分包最终失败后的静默换版尝试。返回 true=已发起同标签导航（页面随即卸载）；
 * false=任一闸未过，调用方继续走既有手动恢复。可安全重复调用：并发合并、
 * 同目标防环；绝不 reload、不清缓存、不动用户数据。
 */
let inFlightRecovery: Promise<boolean> | null = null;

export function attemptStaleChunkRecovery(deps: StaleChunkRecoveryDeps = {}): Promise<boolean> {
  // 同一拍可能多个分包一起失败（分包间互相 import）：探测与导航合并成一次，
  // 不允许并发双探双跳。注入依赖时绕过共享槽，测试互不影响。
  if (!deps.fetchImpl && inFlightRecovery) return inFlightRecovery;
  const task = runStaleChunkRecovery(deps).finally(() => {
    if (!deps.fetchImpl && inFlightRecovery === task) inFlightRecovery = null;
  });
  if (!deps.fetchImpl) inFlightRecovery = task;
  return task;
}

function runStaleChunkRecovery(deps: StaleChunkRecoveryDeps): Promise<boolean> {
  const doFetch = deps.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const now = deps.now || (() => Date.now());
  const loadedMainName = deps.loadedMainName || loadedMainNameDefault;
  const editableActive = deps.editableActive || editableActiveDefault;
  // ⑤在途闸缺省走生产真实汇总（inFlightWork）：任一路读不出都按「有在途」挡导航。
  const inFlightWork = deps.hasInFlightWork || (() => { try { return hasInFlightWork(); } catch { return true; } });
  const isVisible = deps.isVisible || (() => {
    try { return document.visibilityState === 'visible'; } catch { return false; }
  });
  const readGuard = deps.readGuard || (() => {
    try { return sessionStorage.getItem(AUTO_GUARD_KEY); } catch { return 'locked'; }
  });
  const writeGuard = deps.writeGuard || ((value: string) => {
    try { sessionStorage.setItem(AUTO_GUARD_KEY, value); } catch { /* 防环戳写不进就放弃自动导航 */ throw new Error('guard store unavailable'); }
  });
  const baseUrl = deps.baseUrl || (() => window.location.href);
  const navigate = deps.navigate || ((url: string) => { navigateIfVisible(url); });

  if (!doFetch) return Promise.resolve(false);
  const task = (async (): Promise<boolean> => {
    if (!isVisible() || editableActive() || inFlightWork()) return false;
    const at = now();

    // ①健康 + 当前真实入口：与手动总闸同一判据，少一项都交给人工。
    const health = await doFetch(`/api/health?chunkRecovery=${at}`, { cache: 'no-store', signal: timeoutSignal(4500) });
    if (!health.ok) return false;
    const data = await health.json().catch(() => null);
    let entry = /^assets\/index-[A-Za-z0-9_-]+\.js$/.test(String(data?.frontend?.entryJs || ''))
      ? String(data.frontend.entryJs) : '';
    if (data?.frontend?.healthy !== true) return false;
    if (!entry) {
      // 换版极短窗口里旧后端可能还没带 entryJs；退回最新 index.html 里引用的真实入口。
      const index = await doFetch(`/index.html?chunkIndex=${at}`, { cache: 'no-store', signal: timeoutSignal(4500) });
      if (!index.ok) return false;
      const html = await index.text().catch(() => '');
      const match = html.match(/\/assets\/(index-[A-Za-z0-9_-]+\.js)/);
      entry = match ? `assets/${match[1]}` : '';
    }
    if (!ENTRY_RE.test(entry)) return false;

    // ②版本确实换了才值得导航；同名入口=同一份文件，reload 只会打断在途下载。
    // 本地主包名读不出时同样判否：分不清版本就不自动跳，守「同版本绝不重载」的底。
    const entryName = entry.slice('assets/'.length);
    const loaded = loadedMainName();
    if (!loaded || loaded === entryName) return false;

    // ③同目标入口本会话只自动换一次；换过仍失败必须回到人工，绝不刷新环。
    let guard: { entry?: string; at?: number } = {};
    try { guard = JSON.parse(readGuard() || '{}') || {}; } catch { guard = {}; }
    if (guard.entry === entry && at - Number(guard.at || 0) < AUTO_GUARD_WINDOW_MS) return false;

    // ①后半：入口文件本身必须真实可取（挡 HTML 冒充与缺件标记脚本）。
    const verify = await doFetch(`/${entry}?__chunkVerify=${at}`, { method: 'HEAD', cache: 'no-store', signal: timeoutSignal(4500) });
    if (!verify.ok || verify.headers.get('x-pgy-asset-missing') === '1'
      || !/(javascript|ecmascript)/i.test(String(verify.headers.get('content-type') || ''))) return false;

    // 探测期间用户切走：放弃，不写防环戳、不挂起。目标入口从未预载，切走期间还可能再换版；
    // 交回原手动恢复卡，横幅回前台会先预载新版再提示。
    if (!isVisible()) return false;
    writeGuard(JSON.stringify({ entry, at }));
    const url = new URL(baseUrl());
    url.searchParams.set('__appv', `${entryName}-${at}`);
    navigate(url.toString());
    return true;
  })();
  return task.catch(() => false);
}

export const __staleChunkRecoveryInternals = { AUTO_GUARD_KEY, AUTO_GUARD_WINDOW_MS, ENTRY_RE };
