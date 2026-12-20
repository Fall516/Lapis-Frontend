// 《一起钓鱼》——文字模拟小游戏(ai-game-framework 精神)：算法管概率/图鉴/金币，角色只在旁边说反应。
// 稀有度加权抽取，纯函数好测；store 用 Math.random() 喂 castRoll。
// 对标开源 ai-fishing-game 补上的三大机制：多钓点解锁 / 四季轮换(每20竿) / 幸运时刻。
export type Rarity = 'junk' | 'common' | 'uncommon' | 'rare' | 'legendary';

export interface Fish {
  id: string; name: string; emoji: string; rarity: Rarity; weight: number;
  spot?: string; // 有 spot 的是该钓点专属鱼；没有的是各钓点共享的基础鱼池
}

// weight 越大越常见；junk=杂物(靴子/罐头)增添趣味。
export const FISH: Fish[] = [
  { id: 'boot', name: '旧靴子', emoji: '🥾', rarity: 'junk', weight: 7 },
  { id: 'can', name: '空罐头', emoji: '🥫', rarity: 'junk', weight: 6 },
  { id: 'seaweed', name: '一团水草', emoji: '🌿', rarity: 'junk', weight: 5 },
  { id: 'minnow', name: '小鱼苗', emoji: '🐟', rarity: 'common', weight: 20 },
  { id: 'crucian', name: '鲫鱼', emoji: '🐟', rarity: 'common', weight: 18 },
  { id: 'shrimp', name: '河虾', emoji: '🦐', rarity: 'common', weight: 14 },
  { id: 'carp', name: '鲤鱼', emoji: '🐠', rarity: 'uncommon', weight: 11 },
  { id: 'crab', name: '螃蟹', emoji: '🦀', rarity: 'uncommon', weight: 9 },
  { id: 'catfish', name: '鲶鱼', emoji: '🐡', rarity: 'uncommon', weight: 7 },
  { id: 'squid', name: '鱿鱼', emoji: '🦑', rarity: 'rare', weight: 5 },
  { id: 'octopus', name: '章鱼', emoji: '🐙', rarity: 'rare', weight: 4 },
  { id: 'pufferfish', name: '河豚', emoji: '🐡', rarity: 'rare', weight: 3 },
  { id: 'koi', name: '锦鲤', emoji: '🎏', rarity: 'legendary', weight: 1 },
  { id: 'chest', name: '沉底宝箱', emoji: '🎁', rarity: 'legendary', weight: 1 },
];

// ── 钓点 ──
// 免费两个起步，后两个用共享钱包金币解锁；每个钓点有 2-3 条专属鱼(基础鱼池共享)。
export interface Spot { id: string; name: string; emoji: string; price: number; blurb: string }
export const SPOTS: Spot[] = [
  { id: 'moonpond', name: '月光池塘', emoji: '🌙', price: 0, blurb: '家门口的老地方' },
  { id: 'reedriver', name: '芦苇河', emoji: '🌾', price: 0, blurb: '芦苇荡里藏好货' },
  { id: 'mistlake', name: '雾汽湖', emoji: '🌫️', price: 120, blurb: '雾里似乎有什么在游' },
  { id: 'wreckbay', name: '沉船湾', emoji: '⚓', price: 300, blurb: '老船长的宝藏传说' },
];
export const SPOT_BY_ID: Record<string, Spot> = Object.fromEntries(SPOTS.map((s) => [s.id, s]));
export const DEFAULT_SPOT = 'moonpond';
export const FREE_SPOTS = SPOTS.filter((s) => s.price === 0).map((s) => s.id);

// 各钓点专属鱼(9 条)：只在对应钓点的鱼池里出现，图鉴要集齐得跑遍四个钓点。
export const SPOT_FISH: Fish[] = [
  { id: 'moon-carp', name: '月影鲤', emoji: '🌙', rarity: 'rare', weight: 4, spot: 'moonpond' },
  { id: 'glow-shrimp', name: '萤光小虾', emoji: '✨', rarity: 'uncommon', weight: 8, spot: 'moonpond' },
  { id: 'reed-perch', name: '青苇鲈', emoji: '🐟', rarity: 'uncommon', weight: 8, spot: 'reedriver' },
  { id: 'redfin', name: '红鳍鲌', emoji: '🐠', rarity: 'rare', weight: 4, spot: 'reedriver' },
  { id: 'silver-mist', name: '银雾鱼', emoji: '🌫️', rarity: 'rare', weight: 5, spot: 'mistlake' },
  { id: 'lake-monster', name: '湖怪幼体', emoji: '🦕', rarity: 'legendary', weight: 1, spot: 'mistlake' },
  { id: 'old-coin', name: '古金币', emoji: '🪙', rarity: 'rare', weight: 5, spot: 'wreckbay' },
  { id: 'anglerfish', name: '深海鮟鱇', emoji: '🎣', rarity: 'rare', weight: 4, spot: 'wreckbay' },
  { id: 'ghost-sail', name: '幽灵船帆鱼', emoji: '👻', rarity: 'legendary', weight: 1, spot: 'wreckbay' },
];

// 全部鱼(基础 + 各钓点专属)：图鉴按这个总表点亮。
export const ALL_FISH: Fish[] = [...FISH, ...SPOT_FISH];
export const FISH_BY_ID: Record<string, Fish> = Object.fromEntries(ALL_FISH.map((f) => [f.id, f]));

// ── 季节 ──
// 每 20 竿换一季(castCount 持久化)：几条基础鱼休渔(钓不到)、一条当季鱼加倍出没。
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const CASTS_PER_SEASON = 20;
export const SEASON_LABEL: Record<Season, string> = { spring: '🌸春', summer: '☀️夏', autumn: '🍂秋', winter: '❄️冬' };
// off=当季休渔的基础鱼；boost=当季加倍出没(weight×2)。专属鱼不受季节影响。
export const SEASON_RULES: Record<Season, { off: string[]; boost: string; tip: string }> = {
  spring: { off: ['pufferfish', 'octopus'], boost: 'carp', tip: '鲤鱼跃春水' },
  summer: { off: ['catfish', 'koi'], boost: 'shrimp', tip: '夏夜河虾多' },
  autumn: { off: ['shrimp', 'squid'], boost: 'crab', tip: '秋风起蟹脚肥' },
  winter: { off: ['crab', 'shrimp', 'carp'], boost: 'catfish', tip: '寒潭鲶鱼冬眠浅' },
};
export function seasonOf(castCount: number): Season {
  return SEASONS[Math.floor(Math.max(0, castCount) / CASTS_PER_SEASON) % SEASONS.length];
}

export const RARITY_LABEL: Record<Rarity, string> = {
  junk: '杂物', common: '普通', uncommon: '少见', rare: '稀有', legendary: '传说',
};
export const RARITY_COLOR: Record<Rarity, string> = {
  junk: '#9a8f80', common: '#7d9a6a', uncommon: '#4f95c0', rare: '#a06fc0', legendary: '#d29a3a',
};
export const RARITY_COINS: Record<Rarity, number> = {
  junk: 1, common: 3, uncommon: 8, rare: 20, legendary: 100,
};

// 只算能吃/能卖的"鱼获"(不含 junk)，用于图鉴总数(含各钓点专属)。
export const CATCHABLE = ALL_FISH.filter((f) => f.rarity !== 'junk');

// 当前钓点+季节下实际能钓到的鱼池：基础鱼过季节筛选(休渔剔除/当季加权)，再加本钓点专属鱼。
export function poolFor(spotId: string, season: Season): Fish[] {
  const rule = SEASON_RULES[season];
  const base = FISH
    .filter((f) => !rule.off.includes(f.id))
    .map((f) => (f.id === rule.boost ? { ...f, weight: f.weight * 2 } : f));
  const exclusive = SPOT_FISH.filter((f) => f.spot === spotId);
  return [...base, ...exclusive];
}

export function totalWeight(pool: Fish[]): number { return pool.reduce((s, f) => s + f.weight, 0); }

// rand ∈ [0,1)：在当前钓点+季节的鱼池里按权重挑一条。永远返回一条(兜底最后一条)。
export function castRoll(rand: number, spotId: string = DEFAULT_SPOT, season: Season = 'spring'): Fish {
  const pool = poolFor(spotId, season);
  const total = totalWeight(pool);
  let x = Math.max(0, Math.min(0.999999, rand)) * total;
  for (const f of pool) { if (x < f.weight) return f; x -= f.weight; }
  return pool[pool.length - 1];
}

export function coinsOf(f: Fish): number { return RARITY_COINS[f.rarity]; }
export function isCatch(f: Fish): boolean { return f.rarity !== 'junk'; }

// ── 幸运时刻 ──
// 原版 ai-fishing-game 的六种幸运时刻照搬：分裂鱼钩/点石成金/渔获热潮/河神祝福/千载难逢涨潮/蚌中生珠。
// (原版「河神祝福=几竿不耗饵」，我们没有鱼饵系统 → 映射成不耗精力。)
// 每钓上一条鱼(非杂物)约 8% 触发一件好事，六选一等概率；纯函数吃 rand 好测。
export type LuckyId = 'split' | 'gold' | 'boom' | 'bless' | 'tide' | 'pearl';
export interface LuckyEvent { id: LuckyId; name: string; emoji: string; desc: string }
export const PEARL_COINS = 40; // 蚌中生珠直接掏出的财宝金币
export const FIRST_FIND_BONUS = 5; // 首次发现新鱼种的额外奖励(原版：首次发现给额外点数)
export const LUCKY_EVENTS: LuckyEvent[] = [
  { id: 'split', name: '分裂鱼钩', emoji: '🪝', desc: '这一竿一次上了 3 条，全部入账！' },
  { id: 'gold', name: '点石成金', emoji: '✨', desc: '这条的卖价 ×3！' },
  { id: 'boom', name: '渔获热潮', emoji: '🔥', desc: '接下来 3 竿金币翻倍！' },
  { id: 'bless', name: '河神祝福', emoji: '🌊', desc: '接下来 3 竿不耗精力！' },
  { id: 'tide', name: '千载难逢涨潮', emoji: '🌀', desc: '涨潮送来一条破纪录的大家伙！' },
  { id: 'pearl', name: '蚌中生珠', emoji: '🦪', desc: `从河蚌里掏出一颗珍珠，+${PEARL_COINS}💰！` },
];
export const LUCKY_BY_ID: Record<LuckyId, LuckyEvent> = Object.fromEntries(LUCKY_EVENTS.map((e) => [e.id, e])) as Record<LuckyId, LuckyEvent>;
export const LUCKY_CHANCE = 0.08;
// rand ∈ [0,1)：8% 命中，命中后均分给六种事件；没中返回 null。
export function rollLucky(rand: number): LuckyEvent | null {
  if (rand >= LUCKY_CHANCE) return null;
  const idx = Math.min(LUCKY_EVENTS.length - 1, Math.floor((rand / LUCKY_CHANCE) * LUCKY_EVENTS.length));
  return LUCKY_EVENTS[idx];
}
// 千载难逢涨潮：在当前钓点+季节鱼池的「稀有以上」里按权重抽一条破纪录大鱼。
export function rollRarePlus(rand: number, spotId: string = DEFAULT_SPOT, season: Season = 'spring'): Fish {
  const pool = poolFor(spotId, season).filter((f) => f.rarity === 'rare' || f.rarity === 'legendary');
  if (!pool.length) return castRoll(rand, spotId, season); // 理论上不会空，兜底
  const total = totalWeight(pool);
  let x = Math.max(0, Math.min(0.999999, rand)) * total;
  for (const f of pool) { if (x < f.weight) return f; x -= f.weight; }
  return pool[pool.length - 1];
}
