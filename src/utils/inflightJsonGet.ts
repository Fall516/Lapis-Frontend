// 一七四〇批（巡检件）·同 URL 在飞 GET 合并的公共件。
// 首个用户：/api/roam/status——开机时 syncFromBackend 被多个挂载点各调一次、每次并发发
// 「全局+本角色」两条，线上实测 500ms 内同 URL 两两重叠在飞（2026-08-12 瀑布抓包）。
// 语义：只合并【在飞】的重叠请求（落地即出表，下一拍永远拿新鲜数据，无 TTL 无陈读）；
// payload 与网络错误原样分发给各共享方，各自的 .then/.catch 路径一字不改。
// 与 quotaClientCore 的分工：那边是 POST+请求体分键+localStorage 快照；这边是 GET+URL 键+零缓存。
// 1017·B18①：在飞请求加硬超时。旧版一条永不结束的请求会一直占着在飞表，同 URL 之后每一拍轮询都复用它，
// 页面状态就此冻住。超时后：该请求出表（下一拍重新发网）、尽力 abort、向所有共享方抛超时错误；
// 迟到的旧响应落在已结算的 Promise 上被丢弃，绝不会覆盖之后新请求/新角色的结果，也不会把新请求踢出表。

/** 默认 15s：漫游状态每 10s 轮询一次，超时后最迟下一拍重新发起。 */
export const INFLIGHT_JSON_GET_TIMEOUT_MS = 15_000;

export interface InflightJsonGet {
  /** 同 URL 重叠调用共享同一次网络往返；json 解析失败回 {}，网络错误/超时向上抛给每个共享方。 */
  fetchJson(url: string): Promise<any>;
  /** 清空在飞表（测试用/极端场景兜底）。 */
  reset(): void;
}

export function createInflightJsonGet(options: { timeoutMs?: number } = {}): InflightJsonGet {
  const timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : INFLIGHT_JSON_GET_TIMEOUT_MS;
  const inflight = new Map<string, Promise<any>>();
  // 只删除仍属于本次请求的表项：迟到的旧请求不能把同 URL 的新在飞请求踢出表。
  const release = (url: string, request: Promise<any>) => { if (inflight.get(url) === request) inflight.delete(url); };
  return {
    fetchJson(url: string): Promise<any> {
      const existing = inflight.get(url);
      if (existing) return existing;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const request: Promise<any> = new Promise<any>((resolve, reject) => {
        timer = setTimeout(() => {
          release(url, request);
          try { controller?.abort(); } catch { /* abort 失败不影响超时结算 */ }
          reject(new Error(`状态请求超过 ${Math.round(timeoutMs / 1000)} 秒未返回，下一次轮询会重新请求`));
        }, timeoutMs);
        (async () => {
          const r = await fetch(url, controller ? { signal: controller.signal } : undefined);
          return await r.json().catch(() => ({}));
        })().then(resolve, reject);
      }).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
        release(url, request);
      });
      inflight.set(url, request);
      return request;
    },
    reset() {
      inflight.clear();
    },
  };
}
