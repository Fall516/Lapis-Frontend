// 整页导航最终总闸（一七二批）：健康探测只能降低风险，无法保证“探通后的下一秒”网络不再抖。
// 因此自动调用一律只发提示事件，绝不 reload/replace；只有用户亲手点击传 force=true 才探活并导航。
// 唯一例外＝staleChunkRecovery（一〇二六批）：确认部署换代、服务器健康、无在途工作、
// 无输入焦点时的同标签一次性静默换版，全程仍受同一份健康+入口 HEAD 三核对约束。
//
// 1111：本文件是全前端唯一的整页导航出口（visibleNavigation1111 合同枚举全部调用点）。
// 探测要等网络，用户可能在等待中切走；iOS 随即挂起 App，后台发起的导航要等回前台才收到 HTML，
// 生产实测一次 32.5 秒。所以真正 replace/reload 的那一刻必须同步确认页面可见；不可见就等回前台，
// 需要探测的整套重跑（挂起后旧连接可能已失效），不需要的直接走，且只导航一次。
// 挂起期间可能又上线一版：回前台时健康入口不是点击时那一版（无目标时＝当前运行版），或点击时
// 新版本就没预载完，都不跳——载入未预载的版本正是「正在恢复页面」卡住的根因；交回横幅先预载再提示。

export interface SafeReloadOptions {
  force?: boolean;          // true 只允许来自用户亲手点击；即使手动也永远不跳过真实健康探测
  url?: string;             // 新版本需要带 __appv 时用 replace；缺省为普通 reload
  guardKey?: string;
  minIntervalMs?: number;
  expectEntry?: string;     // 用户点的那一版（assets/index-*.js）；健康入口不是它就不跳
  resumeAfterHidden?: boolean; // 点击时已预载完才可挂起到回前台；false=探测中被切走即放弃
}

// 与 pwaStartupEvidence.ts 的读取方同一键（合同测试核对）。
export const NAV_VISIBILITY_KEY = 'pgy-nav-visible-v1';

let probeInFlight = false;
let pendingNavigation: Promise<void> | null = null;

// 非浏览器环境（无 document）没有前后台之分，按可见处理。
export function pageVisible(): boolean {
  try { return typeof document === 'undefined' || document.visibilityState === 'visible'; } catch { return false; }
}

/** 已可见立即兑现；否则在下一次真正回到前台（visibilitychange→visible、pageshow 或 focus，均先复查可见）时兑现。 */
export function whenPageVisible(): Promise<void> {
  if (pageVisible()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (!pageVisible()) return;
      document.removeEventListener('visibilitychange', done);
      window.removeEventListener('pageshow', done);
      window.removeEventListener('focus', done);
      resolve();
    };
    document.addEventListener('visibilitychange', done);
    window.addEventListener('pageshow', done);
    window.addEventListener('focus', done);
  });
}

const MAIN_ENTRY_RE = /\/(assets\/index-[A-Za-z0-9_-]+\.js)(?:$|[?#])/;
function loadedEntry(): string {
  try {
    for (const script of Array.from(document.scripts || [])) {
      const match = String(script.src || '').match(MAIN_ENTRY_RE);
      if (match) return match[1];
    }
  } catch { /* 读不出当未知 */ }
  return '';
}

// 导航进行中的可见性只记数字：s=发起时刻，b=最后一次处于/回到前台的时刻，f=b 之前累计在前台的毫秒数，
// h=0 未隐藏过 / 1 隐藏后又回来 / 2 最后观察到的是隐藏。新页面随启动上报带回，巡检据此算累计前台等待。
function recordNavigationVisibility(): void {
  try {
    const start = Date.now();
    const record = { v: 1, s: start, b: start, h: 0, f: 0 };
    const save = () => { try { sessionStorage.setItem(NAV_VISIBILITY_KEY, JSON.stringify(record)); } catch { /* 诊断不阻断导航 */ } };
    save();
    document.addEventListener('visibilitychange', () => {
      const now = Date.now();
      if (document.visibilityState === 'visible') {
        if (record.h === 2) { record.b = now; record.h = 1; }
      } else if (record.h !== 2) {
        record.f += Math.max(0, now - record.b);
        record.h = 2;
      }
      save();
    });
  } catch { /* 诊断不阻断导航 */ }
}

/** 唯一整页导航出口：同步复查可见才导航，返回是否已发起；beforeNavigate 只在真正导航前同步执行。 */
export function navigateIfVisible(url?: string, beforeNavigate?: () => void): boolean {
  if (!pageVisible()) return false;
  beforeNavigate?.();
  recordNavigationVisibility();
  if (url) window.location.replace(url);
  else window.location.reload();
  return true;
}

/** 不需要重新探测的导航（操作本身已在前台确认）：可见立即走，隐藏则回前台再走；并发调用合并为一次。 */
export async function navigateWhenVisible(url?: string): Promise<void> {
  if (pendingNavigation) return pendingNavigation;
  if (navigateIfVisible(url)) return;
  const task = (async () => {
    try {
      for (;;) {
        await whenPageVisible();
        if (navigateIfVisible(url)) return;
      }
    } finally {
      // 页面若从 bfcache 回来，之后的操作要能再次导航。
      pendingNavigation = null;
    }
  })();
  pendingNavigation = task;
  return task;
}

export async function reloadWhenServerReady(options: SafeReloadOptions = {}): Promise<boolean> {
  if (!options.force) {
    window.dispatchEvent(new CustomEvent('pgy:reload-waiting'));
    return false;
  }
  if (probeInFlight) return false;

  const guardKey = options.guardKey || 'pgy-safe-reload-at';

  probeInFlight = true;
  let resumed = false;
  try {
    for (;;) {
      const now = Date.now();
      const signal = AbortSignal.timeout(3500);
      const response = await fetch(`/api/health?reloadProbe=${now}`, {
        cache: 'no-store',
        signal,
      });
      if (!response.ok) throw new Error(`health ${response.status}`);

      // health 的 200 只证明服务进程活着；和启动恢复闸一样，必须确认页面与当前入口也可用。
      const health = await response.json();
      const entry = String(health?.frontend?.entryJs || '');
      if (health?.frontend?.healthy !== true || !/^assets\/[A-Za-z0-9._-]+\.js$/.test(entry)) throw new Error('frontend unhealthy');
      const bound = options.expectEntry || (resumed ? loadedEntry() : '');
      if ((options.expectEntry || resumed) && entry !== bound) {
        // 不是失败：服务器已换成没预载过的版本，交回横幅先预载再提示。
        window.dispatchEvent(new CustomEvent('pgy:version-recheck'));
        return false;
      }
      const asset = await fetch(`/${entry}?__reloadVerify=${now}`, { method: 'HEAD', cache: 'no-store', signal });
      if (!asset.ok || asset.headers.get('x-pgy-asset-missing') === '1'
        || !/(javascript|ecmascript)/i.test(String(asset.headers.get('content-type') || ''))) throw new Error('frontend entry unavailable');

      const navigated = navigateIfVisible(options.url, () => {
        try {
          const stamp = String(Date.now());
          sessionStorage.setItem(guardKey, stamp);
          localStorage.setItem(guardKey, stamp);
        } catch { /* 不影响安全放行 */ }
      });
      if (navigated) return true;
      if (options.url && options.resumeAfterHidden !== true) return false;
      await whenPageVisible();
      resumed = true;
    }
  } catch {
    window.dispatchEvent(new CustomEvent('pgy:reload-waiting'));
    return false;
  } finally {
    probeInFlight = false;
  }
}
