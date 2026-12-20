import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, X } from 'lucide-react';
import { reloadWhenServerReady } from '../utils/reloadRecovery';
import {
  fetchServiceVersions,
  parseServiceReleaseBaseline,
  reconcileServiceReleases,
  SERVICE_VERSION_BASELINE_KEY,
  type ServiceName,
} from '../utils/serviceVersions';
import { prefetchVersion } from '../utils/versionPrefetch';

// 新版本自动更新：不用 Service Worker，靠轮询入口 index.html 里带哈希的主 bundle 文件名。
// “我这份”必须从当前页真正加载的 <script src> 读，不能把首次拉到的服务器新版当成本地基线；
// 否则 iOS 恢复旧进程时会永远误判“已是最新”。发现不一致后只显示提示条，绝不后台自动整页跳转；
// 用户点提示条时再带版本查询参数导航，并且仍要先过服务器健康探测总闸。
// 只读 index.html(服务器设了 no-store，永远拿最新)，零后端改动、零缓存副作用；取不到就静默跳过。
const MAIN_JS_RE = /index-[A-Za-z0-9_-]+\.js/;

// 一四一〇批·部署提示降噪：机制零改动（90s轮询+回前台即查+一键载入+资源失败人工重试入口全保留），
// 静默期/挡重治的是"什么时候弹"；显示层形态几经反转：
// 三六六〇批（用户0813直令）：顶部消息通知不要做成小小的标签——一律整宽一横条贴在
// 最上端（铺进安全区），磨砂半透明；一四一〇的"悬浮小胶囊"与"同会话降级图标微胶囊"
// 两个小标签形态一并撤销。启动10秒静默期、同版本挡重、服务通知6秒自收照旧。
const QUIET_STARTUP_MS = 10_000;
const SERVICE_NOTICE_MS = 6_000;
// 成功预载才显示可载入；超时保留明确标为未备齐的人工入口，不能冒充已经下载完。
const PREFETCH_NOTICE_CAP_MS = 180_000;
// 横条统一外衣：整宽贴顶+安全区内衬，低不透明度底+磨砂+下缘细线，与全站顶部横幅同语言。
// 四七二〇批（任务板N12，用户12:04直令「有时左有时右——定死顶部居中」）：整宽横条本体与
// pgy-top-float 家族标记原样不动（三六六〇/四〇〇〇/二四七〇契约都在），治的是条内内容左坠——
// 左端放一枚与右侧X等宽的镜像占位（min-w-9），中间区 flex-1 justify-center，纯 flex 保真居中：
// 不用绝对定位，避开 BAR_TOP_STYLE 安全区内衬下 top-1/2 类竖直错位坑，截断语义原样。
const BAR_CLASS = 'pgy-top-float fixed top-0 inset-x-0 z-[60] flex items-center gap-2 py-2 px-4 '
  + 'bg-cream-dark/72 dark:bg-[#1c1a17]/72 backdrop-blur-xl border-b border-accent/25 '
  + 'text-[12px] text-brown dark:text-[#e4ddd4] animate-fade-in';
const BAR_TOP_STYLE = { paddingTop: 'max(0.5rem, env(safe-area-inset-top))' } as const;

async function fetchMainHash(): Promise<{ hash: string; html: string } | null> {
  try {
    const res = await fetch(`/index.html?_=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(MAIN_JS_RE);
    return m ? { hash: m[0], html } : null;
  } catch {
    return null;
  }
}

function loadedMainHash(): string | null {
  for (const s of Array.from(document.scripts)) {
    const m = String(s.src || '').match(MAIN_JS_RE);
    if (m) return m[0];
  }
  return null;
}

// 意图绑定点击时那一版：健康入口已换版就不跳；只有已预载完的才允许挂起到回前台（否则切走即放弃）。
function hardLoadVersion(hash: string, force = false, preloaded = false): Promise<boolean> {
  const u = new URL(window.location.href);
  u.searchParams.set('__appv', `${hash}-${Date.now()}`);
  return reloadWhenServerReady({
    force,
    guardKey: `pgy-appv:${hash}`,
    url: u.toString(),
    expectEntry: `assets/${hash}`,
    resumeAfterHidden: preloaded,
  });
}

export function UpdateBanner({ scale = 1 }: { scale?: number }) {
  // 通知的安全区是物理像素，不能随 App 的全局字号 zoom 一起放大。
  // 直接挂 body 避开页面 zoom/包含块；文字继续按用户字号变化，背景只画一层。
  const barStyle = { ...BAR_TOP_STYLE, fontSize: 12 * (Number.isFinite(scale) && scale > 0 ? scale : 1) };
  const [hasUpdate, setHasUpdate] = useState(false);
  const [serverHash, setServerHash] = useState('');
  const [prefetchReady, setPrefetchReady] = useState(false);
  const updateAuthorityRef = useRef('');
  const [hardReloadWaiting, setReloadWaiting] = useState(false);
  const [provisionalIds, setProvisionalIds] = useState<ReadonlySet<number>>(() => new Set());
  const reloadWaiting = hardReloadWaiting || provisionalIds.size > 0;
  const [serviceNotice, setServiceNotice] = useState<ServiceName[]>([]);
  const [dismissedHash, setDismissedHash] = useState('');
  // 静默期与同版本挡重都是会话级显示状态：不进 localStorage，冷启动回到完整提示，绝不影响送达。
  const [quietOver, setQuietOver] = useState(false);
  const mountedAtRef = useRef(Date.now());

  useEffect(() => {
    const left = QUIET_STARTUP_MS - (Date.now() - mountedAtRef.current);
    if (left <= 0) { setQuietOver(true); return; }
    const t = window.setTimeout(() => setQuietOver(true), left);
    return () => clearTimeout(t);
  }, []);

  // 预载失败先可撤销地显示；只有该失败资源自己确认重取成功（lazySafe 确属自己的重试成功，或
  // preloadAutoRecovery 原地重挂 CSS）才按 ID 撤回，别的成功不会误撤。其它失败沿原持久手动入口。
  useEffect(() => {
    const show = (event: Event) => {
      const id = Number((event as CustomEvent<{ provisionalId?: number }>).detail?.provisionalId);
      if (Number.isSafeInteger(id) && id > 0) {
        setProvisionalIds((before) => new Set(before).add(id));
      } else {
        setReloadWaiting(true);
      }
    };
    const recovered = (event: Event) => {
      const id = Number((event as CustomEvent<{ provisionalId?: number }>).detail?.provisionalId);
      if (!Number.isSafeInteger(id) || id <= 0) return;
      setProvisionalIds((before) => {
        if (!before.has(id)) return before;
        const after = new Set(before);
        after.delete(id);
        return after;
      });
    };
    window.addEventListener('pgy:reload-waiting', show);
    window.addEventListener('pgy:preload-recovered', recovered);
    return () => {
      window.removeEventListener('pgy:reload-waiting', show);
      window.removeEventListener('pgy:preload-recovered', recovered);
    };
  }, []);

  useEffect(() => {
    const loaded = loadedMainHash();
    let stopped = false;
    let sequence = 0;
    const hidden = () => document.visibilityState === 'hidden';
    let current: { hash: string; html: string; controller: AbortController; wait: number; cap: number;
      running: boolean; ready: boolean } | undefined;
    const cancel = () => {
      updateAuthorityRef.current = '';
      if (!current) return;
      current.controller.abort();
      clearTimeout(current.wait); clearTimeout(current.cap);
      current = undefined;
    };

    const check = async () => {
      if (stopped || hidden()) return;
      const request = ++sequence;
      const [latest, services] = await Promise.all([
        fetchMainHash(),
        fetchServiceVersions(AbortSignal.timeout(3500)),
      ]);
      if (stopped || request !== sequence || hidden()) return;
      const h = latest?.hash;
      if (latest && h && loaded && h !== loaded && h !== dismissedHash) {
        if (current?.hash !== h || current.html !== latest.html) {
          cancel();
          current = { hash: h, html: latest.html, controller: new AbortController(), wait: 0, cap: 0, running: false, ready: false };
          setServerHash(h);
          setHasUpdate(false); setPrefetchReady(false);
        }
        const target = current;
        const valid = () => !stopped && current === target && !target.controller.signal.aborted
          && document.visibilityState !== 'hidden';
        const notify = (ready: boolean) => {
          if (!valid()) return;
          setServerHash(h); setPrefetchReady(ready);
          updateAuthorityRef.current = h;
          setHasUpdate(true); // 只提醒；整页跳转仍只来自用户点击并经过原健康门。
        };
        const start = () => {
          target.wait = 0;
          if (!valid() || target.running || target.ready) return;
          target.running = true;
          if (!target.cap) target.cap = window.setTimeout(() => notify(false), PREFETCH_NOTICE_CAP_MS);
          void prefetchVersion(h, latest.html, undefined, undefined, target.controller.signal).then((state) => {
            target.running = false;
            if (!valid()) return;
            if (state.finished && !state.cancelled && state.total > 0 && state.done === state.total && state.failed === 0) {
              target.ready = true; clearTimeout(target.cap); notify(true);
            }
          }).catch(() => { target.running = false; });
        };
        const wait = QUIET_STARTUP_MS - (Date.now() - mountedAtRef.current);
        if (!target.wait) {
          if (wait > 0) target.wait = window.setTimeout(start, wait); else start();
        }
      } else if (latest) {
        cancel(); setHasUpdate(false); setServerHash(''); setPrefetchReady(false);
      }
      if (services) {
        try {
          const previous = parseServiceReleaseBaseline(localStorage.getItem(SERVICE_VERSION_BASELINE_KEY));
          const { next, changed } = reconcileServiceReleases(previous, services);
          localStorage.setItem(SERVICE_VERSION_BASELINE_KEY, JSON.stringify(next));
          if (changed.length) setServiceNotice(changed);
        } catch { /* localStorage不可用不影响版本检查 */ }
      }
    };

    check(); // 启动即用“真正运行的脚本”和服务器比较
    const timer = window.setInterval(check, 90_000); // 每 90s 查一次
    const onVis = () => {
      if (document.visibilityState === 'visible') void check();
      else {
        sequence++; cancel();
        setHasUpdate(false); setPrefetchReady(false); setServerHash('');
      }
    }; // 隐藏时撤销旧队列；切回前台重新核当前版本，不复用永久完成标记。
    // 载入出口发现服务器已换成别的版本：立即重查，走「先预载新版再提示」。
    const recheck = () => { void check(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pgy:version-recheck', recheck);
    return () => {
      stopped = true; sequence++; cancel(); clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pgy:version-recheck', recheck);
    };
  }, [dismissedHash]);

  useEffect(() => {
    if (!serviceNotice.length) return;
    const timer = window.setTimeout(() => setServiceNotice([]), SERVICE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [serviceNotice]);

  if (!hasUpdate && !reloadWaiting && !serviceNotice.length) return null;
  // 启动静默期：版本提示与服务更新通知一并压后（开屏交接的头10秒顶部不冒任何胶囊）；
  // 资源失败重试是功能入口，不受静默期影响。
  // 一五〇〇批：旧条件只压 hasUpdate，服务通知在静默期内照弹——本项目部署极频繁，
  // 后端每次重启的「已更新」胶囊正好撞进开屏头几秒＝顶部冒出清晰小块，现按注释初衷补罩。
  if (!reloadWaiting && !quietOver) return null;

  if (!hasUpdate && !reloadWaiting) {
    const label = serviceNotice.length > 1
      ? '主后端与Claude桥接已更新'
      : serviceNotice[0] === 'bridge' ? 'Claude桥接已更新' : '主后端已更新';
    return createPortal(
      // pgy-top-float（BAR_CLASS 首词）：悬浮球展开期顶部悬浮件统一隐形（二四七〇批，见 index.css 同名规则）
      <div role="status" className={BAR_CLASS} style={barStyle}>
        <span className="min-w-9 shrink-0" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 items-center justify-center gap-1.5">
          <RefreshCw size={12} className="text-accent shrink-0" />
          <span className="min-w-0 truncate">{label} · <span className="text-accent">无需刷新，已经生效</span></span>
        </span>
        <button
          onClick={() => setServiceNotice([])}
          className="min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 shrink-0"
          aria-label="关闭服务更新提示"
        >
          <X size={15} />
        </button>
      </div>, document.body
    );
  }

  // 版本提示与资源失败重试共用同一根顶部横条；重试态文案不同且不受静默期影响。
  const isRetry = !hasUpdate;
  const load = () => {
    // 权威同步撤销；即使React尚未提交隐藏横幅，旧按钮也不能触发导航。
    if (hasUpdate && updateAuthorityRef.current !== serverHash) return;
    if (serverHash) void hardLoadVersion(serverHash, true, prefetchReady);
    else void reloadWhenServerReady({ force: true, guardKey: 'pgy-manual-reload' });
  };
  const dismiss = () => {
    if (hasUpdate) {
      setDismissedHash(serverHash || 'dismissed');
    }
    setHasUpdate(false);
    setReloadWaiting(false);
    setProvisionalIds(new Set());
  };

  return createPortal(
    <div className={`${BAR_CLASS} transition`} style={barStyle}>
      <span className="min-w-9 shrink-0" aria-hidden="true" />
      <button
        onClick={load}
        className="flex min-w-0 flex-1 items-center justify-center gap-1.5 min-h-8 active:scale-[0.99] transition"
      >
        <RefreshCw size={12} className="text-accent shrink-0" />
        {isRetry
          ? <span className="min-w-0 truncate">这一页内容没取到 · <span className="text-accent font-medium">点这里手动重试</span></span>
          : prefetchReady
            ? <span className="min-w-0 truncate">有新版本啦 · <span className="text-accent font-medium">点我载入</span></span>
            : <span className="min-w-0 truncate">新版文件还没备齐 · <span className="text-accent font-medium">稍后再试或手动载入</span></span>}
      </button>
      <button
        onClick={dismiss}
        className="min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 shrink-0"
        aria-label="关闭更新提示"
      >
        <X size={17} />
      </button>
    </div>, document.body
  );
}
