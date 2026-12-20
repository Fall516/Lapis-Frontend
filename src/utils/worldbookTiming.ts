// ── 七六〇批·世界书 sticky/cooldown/delay 计时账 ──
// 病根：导入解析和类型注释里早就有这三个字段（sticky=激活后保持N条消息、cooldown=激活后N条内
// 不再激活、delay=聊到至少N条后才允许激活），但引擎从未生效——酒馆卡写好的"事件粘性/彩蛋冷却/
// 后期剧情"全部退化成普通关键词条目。本模块只负责"记住每个条目激活到第几条消息"，判定逻辑在
// scanTriggeredWorldbook（utils/tavern.ts）里执行。
//
// 设计红线（对照《缓存与记忆策略-定稿》）：
// 1. 时钟=聊天消息条数（会话内user+assistant总数），不用墙钟——和字段的酒馆原语义一致，
//    且离线几天回来不会把"保持4条"错判成过期。
// 2. 账本独立于 xy-tail-dedup-v1：那本账的轮号/指纹服务缓存去重（神圣结构，写着"五条消息≈1%额度"
//    的命根），这里是行为计时，两本账互不读写、互不干扰。
// 3. 只存"作用域键 + 条目指纹 → 两个数字"（粘到第几条/冷却到第几条），绝不存条目正文。
// 4. 只作用于动态尾条目；100%常驻↑/↓Char走稳定缓存层，永远不受这三个字段影响
//    （否则system逐轮变化=前缀缓存整包作废）。
// 5. 作用域键=会话键（不带通道后缀）：粘性/冷却是"这段故事"的状态，中途Claude↔GPT换通道
//    不该让警报重新拉响。

const KEY = 'xy-wb-timed-v1';
const MAX_SCOPES = 48; // 与tailDedup同口径：防群聊多成员×多群长草
const MAX_ENTRIES_PER_SCOPE = 120; // 单会话计时条目封顶：溢出删"最早到期"的
const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 仅存储卫生（清死会话），计时本身不看墙钟

type TimedState = { s: number; c: number }; // 粘到第几条(含) / 冷却到第几条(含)；0=无
const byScope = new Map<string, Map<string, TimedState>>();
const touchedByScope = new Map<string, number>();
let saveQueued = false;

type SavedScope = [scopeKey: string, touchedAt: number, rows: Array<[fp: string, s: number, c: number]>];

function saveNow(): void {
  saveQueued = false;
  try {
    if (typeof localStorage === 'undefined') return;
    const rows: SavedScope[] = [...byScope.entries()]
      .map(([scopeKey, m]): SavedScope => [scopeKey, touchedByScope.get(scopeKey) || Date.now(), [...m.entries()].map(([fp, t]) => [fp, t.s, t.c])])
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_SCOPES);
    localStorage.setItem(KEY, JSON.stringify({ v: 1, rows }));
  } catch { /* 隐私模式/存储满退回内存态，不阻塞聊天 */ }
}

function saveSoon(): void {
  if (saveQueued) return;
  saveQueued = true;
  if (typeof queueMicrotask === 'function') queueMicrotask(saveNow);
  else setTimeout(saveNow, 0);
}

function load(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || raw.v !== 1 || !Array.isArray(raw.rows)) return;
    const cutoff = Date.now() - TTL_MS;
    for (const row of (raw.rows as SavedScope[]).slice(0, MAX_SCOPES)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || row[0].length > 500) continue;
      const touchedAt = Number(row[1]) || 0;
      if (touchedAt < cutoff) continue;
      const m = new Map<string, TimedState>();
      if (Array.isArray(row[2])) {
        for (const pair of row[2].slice(-MAX_ENTRIES_PER_SCOPE)) {
          if (!Array.isArray(pair) || typeof pair[0] !== 'string' || pair[0].length > 60) continue;
          const s = Math.max(0, Math.floor(Number(pair[1]) || 0));
          const c = Math.max(0, Math.floor(Number(pair[2]) || 0));
          if (s > 0 || c > 0) m.set(pair[0], { s, c });
        }
      }
      byScope.set(row[0], m);
      touchedByScope.set(row[0], touchedAt);
    }
  } catch { /* 坏档忽略，退回内存态 */ }
}

load();
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
}

/** 条目指纹：长度+djb2全文哈希（与tailDedup同法）——改一个字指纹必变，账本零正文。 */
function fp(content: string): string {
  const t = String(content || '').replace(/\s+/g, '').toLowerCase();
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return `${t.length}:${h.toString(36)}`;
}

/** 查某条目当前计时状态；无表或从未激活→null。depth只用于顺手清掉早已双过期的行。 */
export function wbTimedPeek(scopeKey: string, content: string, depth: number): TimedState | null {
  if (!scopeKey) return null;
  const m = byScope.get(scopeKey);
  if (!m) return null;
  const key = fp(content);
  const st = m.get(key);
  if (!st) return null;
  if ((st.s <= 0 || depth > st.s) && (st.c <= 0 || depth > st.c)) {
    m.delete(key); // 双过期即清行：账本不积灰，无需等TTL
    saveSoon();
    return null;
  }
  return st;
}

/** 条目在第depth条消息激活：登记粘性/冷却窗口（粘性期内的延续轮不要调这里——窗口自首次激活固定）。 */
export function wbTimedActivate(scopeKey: string, content: string, depth: number, stickyN: number, cooldownN: number): void {
  if (!scopeKey || (stickyN <= 0 && cooldownN <= 0)) return;
  let m = byScope.get(scopeKey);
  if (!m) {
    if (byScope.size >= MAX_SCOPES) {
      const oldest = [...touchedByScope.entries()].sort((a, b) => a[1] - b[1])[0]?.[0];
      if (oldest !== undefined) { byScope.delete(oldest); touchedByScope.delete(oldest); }
    }
    m = new Map();
    byScope.set(scopeKey, m);
  }
  const s = stickyN > 0 ? depth + stickyN : 0;
  const c = cooldownN > 0 ? depth + Math.max(0, stickyN) + cooldownN : 0; // 冷却从粘性结束后起算
  m.set(fp(content), { s, c });
  if (m.size > MAX_ENTRIES_PER_SCOPE) {
    const rows = [...m.entries()].sort((a, b) => Math.max(a[1].s, a[1].c) - Math.max(b[1].s, b[1].c));
    for (let i = 0; i < rows.length >> 2; i++) m.delete(rows[i][0]);
  }
  touchedByScope.set(scopeKey, Date.now());
  saveSoon();
}

/** 仅测试用：清空内存账本（node环境无localStorage，天然不落盘）。 */
export function wbTimedResetForTests(): void {
  byScope.clear();
  touchedByScope.clear();
}
