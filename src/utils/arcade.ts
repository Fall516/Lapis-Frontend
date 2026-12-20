// 游戏大厅底座（arcade）：每个角色一份「游戏人生」——跨游戏共享的金币钱包、精力、奖杯。
// 呼应「[给AI玩的游戏=角色自己玩、角色是主角]」：进度都记在角色名下，角色像有爱好的活人，攒钱、集奖杯、会累。
// 本文件只放纯数据/常量/判定；持久化与状态在 stores/arcadeStore.ts。

// ── 精力 ──
export const ENERGY_MAX = 100;
export const ENERGY_REGEN_MS = 3 * 60 * 1000; // 每 3 分钟回 1 点（约 5 小时回满）
// 各动作的精力消耗（软策略：不够也能玩，只是角色会说累）
export const ENERGY_COST = {
  fishCast: 3,   // 钓鱼抛一竿
  farmAct: 2,    // 种地一次动作（种/收）
  session: 8,    // 开一局（跑团/塔防/打工等）
} as const;

// ── 奖杯目录（跨游戏）──
export interface Trophy { id: string; name: string; emoji: string; desc: string; game: string; }
export const TROPHIES: Trophy[] = [
  // 钓鱼
  { id: 'fish-first', name: '初次垂钓', emoji: '🎣', desc: '钓上第一条鱼', game: '钓鱼' },
  { id: 'fish-legend', name: '传说之鱼', emoji: '🐉', desc: '钓到一条传说级', game: '钓鱼' },
  { id: 'fish-ten', name: '老练钓手', emoji: '🐟', desc: '累计钓上 10 条', game: '钓鱼' },
  // 种地
  { id: 'farm-first', name: '第一茬', emoji: '🌱', desc: '收获第一颗作物', game: '种地' },
  { id: 'farm-rich', name: '大丰收', emoji: '🌾', desc: '收获一颗高价作物', game: '种地' },
  // 跑团
  { id: 'coc-survive', name: '幸存者', emoji: '🕯️', desc: '跑完一局克苏鲁', game: '跑团' },
  { id: 'coc-madness', name: '窥见真相', emoji: '👁️', desc: '一局里理智大幅崩落', game: '跑团' },
  // 猜数字
  { id: 'guess-win', name: '神机妙算', emoji: '🔢', desc: '猜中对方的数字', game: '猜数字' },
  // 塔防
  { id: 'td-win', name: '守土有功', emoji: '🏰', desc: '守住基地撑过全部波次', game: '塔防' },
  // 通用（财富/常客，自动点亮）
  { id: 'wealth-500', name: '小富之家', emoji: '💰', desc: '钱包攒到 500 金币', game: '通用' },
  { id: 'wealth-2000', name: '富甲一方', emoji: '💎', desc: '钱包攒到 2000 金币', game: '通用' },
  { id: 'plays-20', name: '游戏常客', emoji: '🎮', desc: '累计玩了 20 局', game: '通用' },
  { id: 'variety-5', name: '样样都玩', emoji: '🎨', desc: '玩过 5 种不同的游戏', game: '通用' },
];
export const TROPHY_BY_ID: Record<string, Trophy> = Object.fromEntries(TROPHIES.map((t) => [t.id, t]));

// 财富/常客类奖杯：根据存档数值自动判定该点亮哪些（返回应有的奖杯 id 列表）。
export function autoTrophies(coins: number, totalPlays: number, distinctGames: number): string[] {
  const out: string[] = [];
  if (coins >= 500) out.push('wealth-500');
  if (coins >= 2000) out.push('wealth-2000');
  if (totalPlays >= 20) out.push('plays-20');
  if (distinctGames >= 5) out.push('variety-5');
  return out;
}

// ── 跨游戏商店 ──
// 角色花共享金币买东西。功能类道具会真的反馈进游戏(鱼竿/护符→钓鱼更容易稀有；有机肥→种地更快)，
// 摆件/称号纯收藏(摆进 TA 的小屋)。呼应「角色是主角、有自己的游戏人生」。
export type ItemKind = 'consumable' | 'permanent' | 'decor';
export interface ShopItem {
  id: string; name: string; emoji: string; desc: string; price: number;
  kind: ItemKind; effect: 'energy' | 'rod' | 'luck' | 'fertilizer' | 'decor';
}
export const SHOP_ITEMS: ShopItem[] = [
  { id: 'energy-drink', name: '精力饮料', emoji: '🥤', desc: '立刻把精力灌满', price: 50, kind: 'consumable', effect: 'energy' },
  { id: 'rod', name: '碳素鱼竿', emoji: '🎣', desc: '钓鱼更容易钓上稀有货（永久）', price: 220, kind: 'permanent', effect: 'rod' },
  { id: 'charm', name: '幸运护符', emoji: '🍀', desc: '钓鱼手气再旺一点，和鱼竿叠加（永久）', price: 180, kind: 'permanent', effect: 'luck' },
  { id: 'fertilizer', name: '有机肥', emoji: '🌿', desc: '以后种的作物长得更快（约快 1/4，永久）', price: 160, kind: 'permanent', effect: 'fertilizer' },
  { id: 'decor-cat', name: '猫咪摆件', emoji: '🐈', desc: '摆进 TA 的小屋·收藏', price: 120, kind: 'decor', effect: 'decor' },
  { id: 'decor-tank', name: '星空鱼缸', emoji: '🐠', desc: '摆件·收藏', price: 280, kind: 'decor', effect: 'decor' },
  { id: 'decor-gramophone', name: '老唱片机', emoji: '🎷', desc: '摆件·收藏', price: 240, kind: 'decor', effect: 'decor' },
  { id: 'title-fishking', name: '称号·钓鱼王', emoji: '👑', desc: '一个体面的头衔', price: 500, kind: 'decor', effect: 'decor' },
];
export const ITEM_BY_ID: Record<string, ShopItem> = Object.fromEntries(SHOP_ITEMS.map((i) => [i.id, i]));
