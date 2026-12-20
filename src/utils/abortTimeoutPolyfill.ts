// 二三四二批：AbortSignal.timeout 老浏览器补齐。
// 病根（0813 凌晨 client-errors 实锤，真实手机连撞两次）：全库 120+ 处 fetch 用
// AbortSignal.timeout(ms) 做超时，但它是 2022 年的新 API（Safari 16 / Chrome 103 起）——
// 老设备上是 undefined，调用直接 TypeError，async 函数里等于整个请求没发就炸，
// 首页入口链上炸成未捕获 rejection。逐点改 120+ 处必与他窗撞车，
// 这里在入口一次性补齐：缺就用 AbortController+setTimeout 造同义信号，一文件治全库。
// 语义对齐原生：到点 abort，reason 尽力给 TimeoutError 名号的 DOMException
// （连 abort(reason)/DOMException 构造器都没有的更老环境就退化为无 reason abort，
// fetch 一样会中断，各调用点的 try/catch 兜底路径不变）。
(() => {
  try {
    const AS: any = typeof AbortSignal !== 'undefined' ? AbortSignal : null;
    if (!AS) return;
    if (typeof AS.timeout !== 'function') {
      AS.timeout = (ms: number): AbortSignal => {
        const c = new AbortController();
        setTimeout(() => {
          try {
            c.abort(new DOMException('signal timed out', 'TimeoutError'));
          } catch {
            try { c.abort(); } catch { /* 连 abort 都没有就只能算了 */ }
          }
        }, Math.max(0, Number(ms) || 0));
        return c.signal;
      };
    }
    // 七〇一〇批：Safari 17.4 之前没有 AbortSignal.any。此前有父 signal 时，调用点用
    // `AbortSignal.any?.(...) || signal`，老 iPhone 会直接丢掉自己的 2 秒超时，后台哨兵遂一路
    // 等到服务器 90 秒闸并误亮“上游错误”。入口补齐组合信号，任一路取消都必须真正生效。
    if (typeof AS.any !== 'function') {
      AS.any = (signals: Iterable<AbortSignal>): AbortSignal => {
        const c = new AbortController();
        const abortFrom = (signal: AbortSignal) => {
          if (c.signal.aborted) return;
          try { c.abort(signal.reason); } catch { c.abort(); }
        };
        for (const signal of signals || []) {
          if (signal.aborted) { abortFrom(signal); break; }
          signal.addEventListener('abort', () => abortFrom(signal), { once: true });
        }
        return c.signal;
      };
    }
  } catch { /* polyfill 是保命垫，自己绝不能成为新故障源 */ }
})();

export {};
