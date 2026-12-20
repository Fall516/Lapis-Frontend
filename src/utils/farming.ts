// 《一起种地》——文字模拟养成(ai-game-framework 精神)：算法管成长/经济，角色只在收获时说话。
// 真·实时成长：按 (现在 - 种下时刻 + 浇水加成) 算成长阶段，所以离开再回来作物会长大。纯函数好测。
// 对标开源 aifarm-oss 补上的抽卡机制：神秘种子(普通/奇幻两类，同原版)、成熟前始终显示神秘幼苗、
// 收获时才按稀有度权重揭晓(N/R/SR/SSR/SP 五档，同原版)、浇水=临时运气可叠加有上限封顶(同原版)。
// 原版的 土地升级/偷菜/宠物/牧场/熔炼 未移植。
export interface Crop {
  id: string; name: string; ripe: string; seedCost: number; growMs: number; sellPrice: number;
  gachaOnly?: boolean; // 只能从神秘种子里开出来，种子铺不直卖
}
export const CROPS: Crop[] = [
  { id: 'radish', name: '萝卜', ripe: '🥕', seedCost: 5, growMs: 60_000, sellPrice: 12 },
  { id: 'tomato', name: '番茄', ripe: '🍅', seedCost: 8, growMs: 90_000, sellPrice: 20 },
  { id: 'corn', name: '玉米', ripe: '🌽', seedCost: 10, growMs: 120_000, sellPrice: 26 },
  { id: 'strawberry', name: '草莓', ripe: '🍓', seedCost: 14, growMs: 150_000, sellPrice: 38 },
  { id: 'sunflower', name: '向日葵', ripe: '🌻', seedCost: 16, growMs: 180_000, sellPrice: 44 },
  { id: 'pumpkin', name: '南瓜', ripe: '🎃', seedCost: 20, growMs: 210_000, sellPrice: 60 },
  // ↓ 抽卡限定：只能从神秘/奇幻种子里揭晓
  { id: 'blueberry', name: '月光蓝莓', ripe: '🫐', seedCost: 0, growMs: 150_000, sellPrice: 90, gachaOnly: true },
  { id: 'rainbowmelon', name: '彩虹西瓜', ripe: '🍉', seedCost: 0, growMs: 150_000, sellPrice: 180, gachaOnly: true },
  { id: 'stardust', name: '星尘花', ripe: '💫', seedCost: 0, growMs: 150_000, sellPrice: 400, gachaOnly: true },
];
export const CROP_BY_ID: Record<string, Crop> = Object.fromEntries(CROPS.map((c) => [c.id, c]));

// ── 稀有度(原版五档 N/R/SR/SSR/SP) ──
export type CropRarity = 'N' | 'R' | 'SR' | 'SSR' | 'SP';
export const CROP_RARITY: Record<string, CropRarity> = {
  radish: 'N', tomato: 'N', corn: 'N',
  strawberry: 'R', sunflower: 'R',
  pumpkin: 'SR', blueberry: 'SR',
  rainbowmelon: 'SSR',
  stardust: 'SP',
};
export const RARITY_TIERS: CropRarity[] = ['N', 'R', 'SR', 'SSR', 'SP'];
export const CROP_RARITY_COLOR: Record<CropRarity, string> = {
  N: '#8a9a7d', R: '#4f95c0', SR: '#a06fc0', SSR: '#d29a3a', SP: '#d0608a',
};
const CROPS_OF_RARITY: Record<CropRarity, Crop[]> = {
  N: CROPS.filter((c) => CROP_RARITY[c.id] === 'N'),
  R: CROPS.filter((c) => CROP_RARITY[c.id] === 'R'),
  SR: CROPS.filter((c) => CROP_RARITY[c.id] === 'SR'),
  SSR: CROPS.filter((c) => CROP_RARITY[c.id] === 'SSR'),
  SP: CROPS.filter((c) => CROP_RARITY[c.id] === 'SP'),
};

// ── 神秘种子(原版：种子分普通与奇幻两类；种下=神秘幼苗，收获才揭晓) ──
export type SeedKind = 'mystery' | 'fantasy';
export interface MysterySeed { kind: SeedKind; name: string; emoji: string; cost: number; growMs: number; blurb: string }
export const MYSTERY_SEEDS: Record<SeedKind, MysterySeed> = {
  mystery: { kind: 'mystery', name: '神秘种子', emoji: '🌰', cost: 10, growMs: 150_000, blurb: '长出什么收获才知道' },
  fantasy: { kind: 'fantasy', name: '奇幻种子', emoji: '🔮', cost: 22, growMs: 180_000, blurb: '出高稀有度的底子更好' },
};
export const LUCK_CAP = 10; // 浇水临时运气上限(原版：可叠加、有上限封顶)

// 稀有度权重：奇幻种子底子更好；每点运气把权重从 N 往高稀有度挪(封顶 LUCK_CAP)。
export function rarityWeights(kind: SeedKind, luck: number): Record<CropRarity, number> {
  const base: Record<CropRarity, number> = kind === 'fantasy'
    ? { N: 38, R: 30, SR: 20, SSR: 9, SP: 3 }
    : { N: 62, R: 25, SR: 10, SSR: 2.5, SP: 0.5 };
  const l = Math.max(0, Math.min(LUCK_CAP, luck));
  return {
    N: Math.max(6, base.N - l * 3),
    R: base.R + l * 0.9,
    SR: base.SR + l * 1.2,
    SSR: base.SSR + l * 0.6,
    SP: base.SP + l * 0.3,
  };
}

// 收获揭晓：rand1 定稀有度、rand2 在该稀有度池里挑一样。纯函数好测。
export function rollMysteryCrop(kind: SeedKind, luck: number, rand1: number, rand2: number): { crop: Crop; rarity: CropRarity } {
  const w = rarityWeights(kind, luck);
  const total = RARITY_TIERS.reduce((s, t) => s + w[t], 0);
  let x = Math.max(0, Math.min(0.999999, rand1)) * total;
  let rarity: CropRarity = 'N';
  for (const t of RARITY_TIERS) { if (x < w[t]) { rarity = t; break; } x -= w[t]; }
  const pool = CROPS_OF_RARITY[rarity].length ? CROPS_OF_RARITY[rarity] : CROPS_OF_RARITY.N;
  const crop = pool[Math.min(pool.length - 1, Math.floor(Math.max(0, Math.min(0.999999, rand2)) * pool.length))];
  return { crop, rarity };
}

export interface Plot {
  cropId: string | null; plantedAt: number; boostMs: number; lastWater: number;
  seedKind?: SeedKind; // 神秘/奇幻种子标记；没有=老式指定种植(向后兼容)
  luck?: number;       // 神秘幼苗攒的浇水运气(0..LUCK_CAP)
}
export const emptyPlot = (): Plot => ({ cropId: null, plantedAt: 0, boostMs: 0, lastWater: 0 });
// 这块地上种着东西吗(指定作物 或 神秘幼苗)
export function isPlanted(plot: Plot): boolean { return !!plot.cropId || !!plot.seedKind; }
// 这块地的总成长时长：神秘种子看种子档，指定种植看作物
export function growMsOf(plot: Plot): number {
  if (plot.seedKind) return MYSTERY_SEEDS[plot.seedKind].growMs;
  const c = plot.cropId ? CROP_BY_ID[plot.cropId] : null;
  return c ? c.growMs : 0;
}

export const STAGE_EMOJI = ['🌱', '🌿', '🪴']; // 0 刚种 / 1 发芽 / 2 成长；3=成熟用作物 emoji(神秘幼苗成熟是🎁待揭晓)
export const START_COINS = 30;
export const WATER_BOOST_MS = 12_000;   // 浇一次水推进 12 秒成长
export const WATER_COOLDOWN_MS = 6_000; // 每块地 6 秒才能再浇

export function elapsedEff(plot: Plot, now: number): number {
  if (!isPlanted(plot)) return 0;
  return Math.max(0, now - plot.plantedAt) + plot.boostMs;
}
// 成长阶段 0..3；空地返回 -1
export function stageOf(plot: Plot, now: number): number {
  if (!isPlanted(plot)) return -1;
  const step = growMsOf(plot) / 3;
  if (!step) return -1;
  return Math.min(3, Math.floor(elapsedEff(plot, now) / step));
}
export function isRipe(plot: Plot, now: number): boolean { return stageOf(plot, now) >= 3; }
// 距离成熟还剩多少毫秒(已熟=0)
export function msToRipe(plot: Plot, now: number): number {
  if (!isPlanted(plot)) return 0;
  return Math.max(0, growMsOf(plot) - elapsedEff(plot, now));
}
export function canWater(plot: Plot, now: number): boolean {
  return isPlanted(plot) && !isRipe(plot, now) && now - plot.lastWater >= WATER_COOLDOWN_MS;
}
export function plotEmoji(plot: Plot, now: number): string {
  const st = stageOf(plot, now);
  if (st < 0) return '';
  // 神秘幼苗：成熟前始终不露真身——原版「收获时才揭晓」；成熟=🎁等着开
  if (plot.seedKind) return st >= 3 ? '🎁' : st >= 1 ? '❓' : '🌱';
  if (st >= 3) return CROP_BY_ID[plot.cropId as string].ripe;
  return STAGE_EMOJI[st];
}
