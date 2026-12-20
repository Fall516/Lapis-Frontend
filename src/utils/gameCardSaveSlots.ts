// 游戏卡 · 分卡存档槽（二〇五二批）。
// 病根：对局存档原来是全局单槽 gamecard-session-v1——玩A卡中途「返回」留档（设计正确），
// 一旦换B卡行动一轮，A卡整局进度被**静默覆盖**。一七七一批内置试玩卡让"多卡并玩"从小概率
// 变成常态动线，这坑必须拔。本模块管槽位布局（纯函数+注入式storage，node 可直测）：
//   · v2 按卡分槽：gamecard-session-v2:<cardId>，互不覆盖；
//   · 槽位上限 3：按快照 savedAt 逐旧驱逐（防 localStorage 膨胀——快照单个几十KB量级）；
//   · v1 旧档一次性迁移进对应卡槽（迁移后删 v1，绝不双写）；
//   · 孤儿槽清理：卡已从卡库删除的槽随手扫掉。
// 快照本体的字段语义（833/1151/1152 批锚）不归这里管，这里只搬运字符串。

export const LEGACY_SAVE_KEY = 'gamecard-session-v1';
export const SLOT_PREFIX = 'gamecard-session-v2:';
export const MAX_SLOTS = 3;

/** 注入式最小存储面（真身=window.localStorage 适配；测试给 Map 假身）。 */
export interface SlotStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  keys(): string[];
}

export const slotKey = (cardId: string) => SLOT_PREFIX + cardId;

interface SlotMeta { key: string; cardId: string; savedAt: number; turns: number }

/** 扫出所有槽（新→旧）。JSON 烂/缺 cardId 的槽按坏账清掉，不让它占位。 */
export function listSlots(store: SlotStore): SlotMeta[] {
  const out: SlotMeta[] = [];
  for (const k of store.keys()) {
    if (!k.startsWith(SLOT_PREFIX)) continue;
    try {
      const j = JSON.parse(store.getItem(k) || '');
      if (typeof j?.cardId !== 'string' || !j.cardId || !Array.isArray(j?.log) || !j.log.length) { store.removeItem(k); continue; }
      out.push({ key: k, cardId: j.cardId, savedAt: typeof j.savedAt === 'number' ? j.savedAt : 0, turns: typeof j.turns === 'number' ? j.turns : 0 });
    } catch { store.removeItem(k); }
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}

/** v1 旧档一次性搬进对应卡槽；该卡已有 v2 槽（更新）则旧档直接作废。 */
export function migrateLegacy(store: SlotStore): void {
  const raw = store.getItem(LEGACY_SAVE_KEY);
  if (raw === null) return;
  try {
    const j = JSON.parse(raw);
    if (typeof j?.cardId === 'string' && j.cardId && Array.isArray(j?.log) && j.log.length && store.getItem(slotKey(j.cardId)) === null) {
      store.setItem(slotKey(j.cardId), raw);
    }
  } catch { /* 烂旧档只删不搬 */ }
  store.removeItem(LEGACY_SAVE_KEY);
}

/** 落一槽；超上限按 savedAt 驱逐最旧（刚写入的这槽即便最旧也不自噬）。 */
export function saveSlot(store: SlotStore, cardId: string, json: string): void {
  store.setItem(slotKey(cardId), json);
  const slots = listSlots(store);
  for (const s of slots.slice(MAX_SLOTS)) if (s.cardId !== cardId) store.removeItem(s.key);
}

export function loadSlot(store: SlotStore, cardId: string): string | null {
  return store.getItem(slotKey(cardId));
}

export function clearSlot(store: SlotStore, cardId: string): void {
  store.removeItem(slotKey(cardId));
}

/** 卡库里已不存在的卡，其槽位一并扫掉；返回清了几个。 */
export function pruneOrphanSlots(store: SlotStore, validCardIds: string[]): number {
  const valid = new Set(validCardIds);
  let n = 0;
  for (const s of listSlots(store)) if (!valid.has(s.cardId)) { store.removeItem(s.key); n++; }
  return n;
}
