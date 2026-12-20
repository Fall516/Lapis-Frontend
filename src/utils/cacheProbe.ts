// 「缓存断点」自动判定：某个中转站认不认 Anthropic 风格的 cache_control。
// 认(不报错) → 发消息时才给稳定前缀打 cache_control 省钱；不认 → 不打，免得整条请求 400。
// 结果按 连接签名(baseUrl|model|key尾6位) 缓存进 localStorage，默认 7 天复探一次；
// 探测走后端 /api/relay-cache-probe(服务器侧发一个 max_tokens:1 的极小请求，避开浏览器跨域)，几乎不烧 token。

import type { PrivatePreparationGuard } from './privateFirstHandoff';

const KEY = 'xy_cache_support';
const TTL = 7 * 24 * 60 * 60 * 1000; // 7 天

type Conn = { baseUrl: string; apiKey: string; model: string };
type Rec = { ok: boolean; at: number };

function sig(conn: Conn): string {
  return `${conn.baseUrl}|${conn.model}|${conn.apiKey.slice(-6)}`;
}
function readAll(): Record<string, Rec> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
function writeAll(m: Record<string, Rec>): void {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* 隐私模式写不进就算了 */ }
}

// 已知结论：true=认(可打断点) / false=不认(别打) / undefined=还没定论(先别打，触发探测)
export function cacheBreakpointSupported(conn: Conn): boolean | undefined {
  const r = readAll()[sig(conn)];
  if (!r) return undefined;
  if (Date.now() - r.at > TTL) return undefined; // 过期当未知 → 会重探
  return r.ok;
}

const inflight = new Set<string>();

// 若该连接还没有新鲜结论，就后台探测一次并缓存结果(不阻塞发送)。
export function ensureCacheProbe(conn: Conn, guard?: PrivatePreparationGuard): void {
  if (!conn?.baseUrl || !conn?.apiKey || !conn?.model) return;
  // 三六九批：订阅桥接(:8787)不是中转站——断点由桥接自己在CLI侧管理，前端断点本就只对中转站生效。
  // 而这条探测会被服务器放行(relayBlocked豁免桥接)真打进 /v1/chat/completions=真起一次CLI调用烧订阅
  // 额度+建一个多余session；且桥接对探测永远返回供应商无关错误(supported:null不落库)=每次发送都白探。
  // 直接跳过：行为与"无定论不打断点"完全一致，零副作用。
  if (/:8787(\/|$)/.test(conn.baseUrl)) return;
  const s = sig(conn);
  const cur = readAll()[s];
  if (cur && Date.now() - cur.at <= TTL) return; // 有新鲜结论，不重探
  if (inflight.has(s)) return;
  inflight.add(s);
  void (async () => {
    try {
      const probe = () => fetch('/api/relay-cache-probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(conn),
      });
      const started = guard ? await guard(probe) : { started: true as const, value: probe() };
      if (!started.started) return;
      const res = await started.value;
      const d = await res.json().catch(() => ({}));
      // supported: true/false 才落库；null(鉴权/额度等无关错误)不下结论，下次再探。
      if (d && (d.supported === true || d.supported === false)) {
        const m = readAll();
        m[s] = { ok: d.supported, at: Date.now() };
        writeAll(m);
      }
    } catch { /* 探测失败不影响聊天，下次再探 */ }
    finally { inflight.delete(s); }
  })();
}
