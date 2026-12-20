// 二八七〇批：懒加载「取包成功但导出为空」防崩垫（0813真机漫游页连崩4次件·client-errors实录
// "undefined is not an object (evaluating 'e._result.default')"，p=roaming，旧包 index-DkZk74gY）。
// 病根：跨部署的陈旧设备按旧分包图导航时，import() 可能正常 resolve 却拿不到命名导出
// （m.X === undefined）——React.lazy 渲染 _result.default 当场崩；而 main.tsx 的
// unhandledrejection 网与 vite:preloadError 只接得住「取包失败（rejection）」形态，这一类漏防。
// 修法：导出为空＝归一成既有「分包加载失败」错误类（消息带 ChunkLoadError 指纹）——
// AppErrorBoundary 的「Page paused」恢复卡＋顶部横幅＋回首页/刷新/清缓存三键原样复用；
// clientErrorReport 的①号抑制规则同样认得它（已自愈的部署换包噪音不进错误台账）。
// 严守一七二批最终红线：本文件绝不 reload/replace，一切导航只能由用户亲手点击触发。
// 唯一例外＝staleChunkRecovery（一〇二六批）：确认部署换代、服务器健康、无在途工作、
// 无输入焦点时的同标签一次性静默换版。本文件自身仍不导航，只把崩溃交给错误边界。
import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import { beginLazyPreloadAttempt, createLazyPreloadOwner, endLazyPreloadAttempt, settleLazyPreloadOwner } from './preloadNoticeIdentity.ts';

const LAZY_RETRY_DELAY_MS = 450;

/** 纯函数（可单测）：把动态导入的模块归一成 React.lazy 需要的 { default }；导出为空即抛既有错误类。 */
export function resolveLazyExport<T>(picked: T | null | undefined, name: string): { default: T } {
  if (picked == null) {
    throw new Error(`ChunkLoadError: 陈旧分包导出错位（${name}）——部署换新包后，这台设备上旧页面引用的模块已对不上；点「刷新」取新版即可，聊天和记忆不受影响`);
  }
  return { default: picked };
}

/** 纯函数（可单测，二九一〇批补缺）：模块本体为空时短路，不让 pick 在 undefined 上炸。
 *  真实形态：vite:preloadError 被一七二红线 preventDefault 后，构建产物里 __vitePreload 的
 *  catch 不再抛错、以 undefined 模块继续（弱网/断网翻页、chunk 或其 CSS 依赖没取到都会走这条），
 *  此时 pick(m) 是在 undefined 上取属性——原生 TypeError（"evaluating 'm.X'"）绕过归一通道：
 *  恢复卡显示天书、边界正则不亮横幅、噪音抑制不认得又进错误台账。
 *  空模块与空导出同判，统一交给 resolveLazyExport 的既有 ChunkLoadError 归一。 */
export function pickLazyExport<M, T>(m: M | null | undefined, pick: (m: M) => T | undefined): T | undefined {
  return m == null ? undefined : pick(m);
}

/**
 * 八一五·瞬时分包失败短重试：Vite 的 preloadError 被页面恢复层 preventDefault 后会把失败的
 * import 归一成 undefined；旧实现立刻把整页送进错误边界。手机网络短抖、Caddy/部署换包恰好
 * 交接的几百毫秒都属于可恢复故障，因此在 React.lazy 内部原地再取一次。只重试一次、默认
 * 450ms，不 reload、不改路由、不碰缓存和用户数据；第二次仍失败才沿用原 Page paused 恢复卡。
 * 提示撤回按在途窗口精确归属（见 preloadNoticeIdentity），并发时也只撤确属自己的那份。
 */
export async function loadLazyExportWithRetry<M, T>(
  load: () => Promise<M>,
  pick: (m: M) => T | undefined,
  name: string,
  options: { attempts?: number; retryDelayMs?: number; wait?: (ms: number) => Promise<void>; onRecovered?: (id: number) => void } = {},
): Promise<{ default: T }> {
  const attempts = Math.max(1, Math.min(2, Math.floor(options.attempts ?? 2)));
  const retryDelayMs = Math.max(0, Math.min(2_000, options.retryDelayMs ?? LAZY_RETRY_DELAY_MS));
  const wait = options.wait || ((ms: number) => new Promise<void>((resolveWait) => window.setTimeout(resolveWait, ms)));
  const owner = createLazyPreloadOwner(options.onRecovered);
  let lastError: unknown = null;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const attemptId = beginLazyPreloadAttempt(owner);
    let moduleWasEmpty = false;
    let resolved: { default: T } | null = null;
    try {
      const moduleValue = await load();
      moduleWasEmpty = moduleValue == null;
      resolved = resolveLazyExport(pickLazyExport(moduleValue, pick), name);
    } catch (error) {
      lastError = error;
    } finally {
      // Vite preventDefault 后的 JS 失败表现为模块为空；只有这一形态参与在途窗口的归属。
      endLazyPreloadAttempt(attemptId, { empty: moduleWasEmpty });
    }
    if (resolved) {
      settleLazyPreloadOwner(owner, true);
      return resolved;
    }
    if (attempt + 1 < attempts) await wait(retryDelayMs);
  }
  settleLazyPreloadOwner(owner, false);
  throw lastError instanceof Error ? lastError : new Error(String(lastError || `ChunkLoadError: ${name}`));
}

/** 懒加载页面/组件的统一入口：与 React.lazy 用法等价，只多一道模块+导出判空。
 *  M 从 import() 推断、T 从 pick 推断——组件 props 类型原样流回调用点，零 any 塌陷。 */
export function lazySafe<M, T extends ComponentType<any>>(
  load: () => Promise<M>,
  pick: (m: M) => T | undefined,
  name = '页面分包',
): LazyExoticComponent<T> {
  return lazy(() => loadLazyExportWithRetry(load, pick, name));
}
