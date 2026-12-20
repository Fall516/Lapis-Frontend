// 通知流的小账本：缓存 + "上次看到哪"（全局 localStorage，不按角色分——通知流本来就是汇总所有角色的动态）。
// 纯本地读写零请求；Layout 顶条小红点 / 空间页小铃铛都从这里读未读数，不发任何网络请求。

export interface NotifItem {
  id: string;      // 去重/标识（来源+行id）
  kind: 'concern' | 'anniv' | 'roam' | 'letter' | 'forum' | 'capsule';
  title: string;
  body: string;
  ts: number;      // 排序用时间戳（纪念日=那天的0点，可能在未来几天内）
  page: string;    // 点了跳哪个板块页
  aiId?: string;
}

const CACHE_KEY = 'fall-notif-cache';
// 二八三批·探子#1：已读线从"单个时间戳"改成"已看过的通知id集合"（原因见 markNotifSeen 上方说明）。
const SEEN_IDS_KEY = 'fall-notif-seen-ids';

export function loadNotifCache(): { items: NotifItem[]; at: number } | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && Array.isArray(p.items)) return { items: p.items as NotifItem[], at: Number(p.at) || 0 };
  } catch { /* 坏缓存当没有 */ }
  return null;
}

export function saveNotifCache(items: NotifItem[]): void {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ items, at: Date.now() })); } catch { /* 存不下就算了 */ }
}

export function getNotifSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_IDS_KEY);
    if (raw) { const a = JSON.parse(raw); if (Array.isArray(a)) return new Set(a.map(String)); }
  } catch { /* 坏数据当空 */ }
  return new Set();
}

/** 打开通知流后调用：把当前列表里的通知 id 都记成"已看过"。
 *  二八三批·探子#1：以前存单个时间戳 max(now, 列表最大ts)——纪念日/未来牵挂的 ts 在未来(最多45天)，
 *  一进页面就把已读线推到未来 → 之后真·新动态(ts=now)因 now<未来已读线永远不算未读、红点不亮，直到那天过去。
 *  改存 id 集合：未来纪念日看过一次进集合=不再反复标红，也绝不压制新动态。只存当前列表的id(列表本身滚掉旧项)→天然有界。 */
export function markNotifSeen(ids: string[]): void {
  try {
    const uniq = Array.from(new Set((ids || []).map(String))).slice(0, 500);
    localStorage.setItem(SEEN_IDS_KEY, JSON.stringify(uniq));
  } catch { /* ignore */ }
}

/** 未读条数（只读缓存，零请求）。顶条小红点/铃铛角标用。未读=当前列表里 id 不在"已看过"集合里的。 */
export function notifUnreadCount(): number {
  const c = loadNotifCache();
  if (!c) return 0;
  const seen = getNotifSeenIds();
  return c.items.filter((i) => !seen.has(String(i.id))).length;
}
