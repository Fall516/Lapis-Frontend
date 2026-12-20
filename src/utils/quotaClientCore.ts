// 一七〇〇批（巡检件）·额度类 POST 接口的公共取数核。
// 由一三五四批 subQuotaClient 抽出：进行中请求按键去重合并 + localStorage「上次读数」
// 快照秒显，是同一套机制在 /api/sub-quota 与 /api/relay-quota 两个端点的复用。
// 纪律：显示层缓存，不改任何请求语义（请求体按调用方原样序列化）；不触碰服务端与提示词缓存。

export type QuotaBody = Record<string, unknown>;
export type QuotaCacheHit = { payload: any; at: number };

export interface QuotaClientOptions {
  endpoint: string;
  cachePrefix: string;
  /** Includes response body; a suspended transport must not hold the shared slot forever. */
  timeoutMs?: number;
  /** 键函数默认=键序归一化后的完整 JSON；请求体含明文密钥的端点可换摘要键。 */
  keyOf?: (body: QuotaBody) => string;
  /** 在 response.ok 且无 error 标记之上追加的入快照条件（如 relay 要求 available!=null）。 */
  cacheIf?: (payload: any) => boolean;
  /**
   * 二〇二〇批：入库裁剪——快照只服务「下次开机水化显示」，而 sub-quota 载荷里
   * 大头是无人水化消费的诊断/轮换元数据（线上实测单快照 42KB，其中 codex.recentTurns
   * 5.2KB + stats 6.8KB + rotationMeta 4KB + rotatedAt 2.7KB）。此函数只改 localStorage
   * 存储形态；fetchQuota 的返回值永远是完整载荷（真实应答路径的台账喂养、账户名等
   * 需要全量字段）。不传=按原样入库（relay 端点载荷本来就小）。
   */
  snapshotOf?: (payload: any) => any;
  /** Oversized display copies stay in bounded memory, leaving durable user data room. */
  maxLocalSnapshotBytes?: number;
}

// 键序归一化：同值不同序必须命中同一键，否则去重与快照双双失效
// （一三五四上线首验抓到的真毛病：主页卡 {internalBridge,baseUrl,model} 与顶条
// {baseUrl,model,internalBridge} 曾各走各的网络往返）。
export const sortedBodyKey = (body: QuotaBody): string => {
  const source = body ?? {};
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(source).sort()) sorted[k] = source[k];
  return JSON.stringify(sorted);
};

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
};

export interface QuotaClient {
  /** 读上次成功读数（无缓存/损坏返回 null，绝不抛错阻塞渲染）。 */
  readCache(body: QuotaBody): QuotaCacheHit | null;
  /**
   * 统一取数：同一请求体的并发调用共享同一网络往返；合格载荷落快照供下次开机秒显。
   * 载荷/错误语义与直接 fetch 完全一致（json 解析失败回 {}，网络错误向上抛）。
   */
  fetchQuota(body: QuotaBody): Promise<any>;
  /** 仅测试用：清空进行中表，避免用例间串味。 */
  resetInflightForTest(): void;
}

export function createQuotaClient(options: QuotaClientOptions): QuotaClient {
  const { endpoint, cachePrefix } = options;
  const keyOf = options.keyOf ?? sortedBodyKey;
  const cacheIf = options.cacheIf ?? (() => true);
  const snapshotOf = options.snapshotOf ?? ((payload: any) => payload);
  const inflight = new Map<string, Promise<any>>();
  const memorySnapshots = new Map<string, QuotaCacheHit>();
  const memorySnapshotBytes = new Map<string, number>();

  const writeCache = (key: string, payload: any) => {
    const store = storage();
    try {
      const snapshot = { at: Date.now(), payload: snapshotOf(payload) };
      const raw = JSON.stringify(snapshot);
      if (options.maxLocalSnapshotBytes !== undefined) {
        // Keep the complete display shape, including red flags and recent
        // attempts. This is neither a source ledger nor model input.
        memorySnapshots.delete(key);
        memorySnapshotBytes.delete(key);
        memorySnapshots.set(key, JSON.parse(raw));
        memorySnapshotBytes.set(key, raw.length * 2);
        while (memorySnapshots.size > 8 || [...memorySnapshotBytes.values()].reduce((n, bytes) => n + bytes, 0) > 512 * 1024) {
          const oldest = memorySnapshots.keys().next().value!;
          memorySnapshots.delete(oldest);
          memorySnapshotBytes.delete(oldest);
        }
        if ((raw.length + cachePrefix.length + key.length) * 2 > options.maxLocalSnapshotBytes) {
          // The older durable copy of this same identity is now superseded by the
          // fresher in-memory one; leaving it would pin stale bytes forever.
          if (store && store.getItem(cachePrefix + key) !== null) store.removeItem(cachePrefix + key);
          return;
        }
      }
      if (!store) return;
      store.setItem(cachePrefix + key, raw);
    } catch {
      /* 存储满/隐私模式：秒显退化为原行为，不影响功能 */
    }
  };

  return {
    readCache(body) {
      const memory = memorySnapshots.get(keyOf(body));
      if (memory) return memory;
      const store = storage();
      if (!store) return null;
      try {
        const raw = store.getItem(cachePrefix + keyOf(body));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || typeof parsed.at !== 'number' || parsed.payload == null) return null;
        return parsed as QuotaCacheHit;
      } catch {
        return null;
      }
    },
    fetchQuota(body) {
      const key = keyOf(body);
      const existing = inflight.get(key);
      if (existing) return existing;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout>;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('额度读取超时，请重试'));
        }, options.timeoutMs ?? 20000);
      });
      const work = (async () => {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          const payload = await response.json().catch(() => ({}));
          if (!controller.signal.aborted && response.ok && payload && typeof payload === 'object' && !payload.error && cacheIf(payload)) {
            writeCache(key, payload);
          }
          return payload;
      })();
      const request = Promise.race([work, timeout]).finally(() => {
        clearTimeout(timer);
        inflight.delete(key);
      });
      inflight.set(key, request);
      return request;
    },
    resetInflightForTest() {
      inflight.clear();
      memorySnapshots.clear();
      memorySnapshotBytes.clear();
    },
  };
}
