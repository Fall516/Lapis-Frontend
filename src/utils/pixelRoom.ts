import type { PixelArtData } from './gachaPool';

// ── 五二四〇批C段（正式号 5560）·像素房间 ──
// 用户 0813 14:22 口述：角色房间做成像素图片小房间；点书桌见连载/日记/在听的歌，
// 点床见昨夜的梦，点窗见漫游捡回的东西（举例可发挥），收藏柜摆抽奖藏品、可自选摆哪些。
// 白天/夜晚两张精制像素插画共用同一套热区坐标；收藏品图片只在明确摆上后叠进六个空格。
// 旧文字列表仍由 RoomPage 保留为「列表」视图，本文件只管像素画布与收藏柜挑选算法。

export const ROOM_W = 48;
export const ROOM_H = 32;
export const CABINET_MAX = 6;

export type RoomSpotId = 'window' | 'desk' | 'bed' | 'cabinet' | 'wall';

export interface RoomHotspot {
  id: RoomSpotId;
  label: string;
  hint: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

// 热区用画布像素坐标（与 ROOM_W×ROOM_H 对齐）。契约钉：互不重叠、不出界。
export const ROOM_HOTSPOTS: RoomHotspot[] = [
  { id: 'window', label: '窗', hint: '出门捡回来的', x: 4, y: 2, w: 12, h: 12 },
  { id: 'wall', label: '墙', hint: '贴着的诗', x: 18, y: 2, w: 12, h: 9 },
  { id: 'desk', label: '书桌', hint: '日记 · 连载 · 在听的歌', x: 1, y: 14, w: 17, h: 17 },
  { id: 'cabinet', label: '收藏柜', hint: '抽奖藏品', x: 18, y: 12, w: 14, h: 18 },
  { id: 'bed', label: '床', hint: '昨夜的梦', x: 32, y: 10, w: 16, h: 20 },
];

// 新插画的柜内是 3列×2层，给已摆藏品叠实际小图用（仍在柜热区里，不另占点击面）。
export const CABINET_SLOTS: Array<{ x: number; y: number; w: number; h: number }> = [
  { x: 19.0, y: 14.0, w: 4.0, h: 4.3 },
  { x: 23.7, y: 14.0, w: 3.8, h: 4.3 },
  { x: 28.0, y: 14.0, w: 3.5, h: 4.3 },
  { x: 19.0, y: 19.2, w: 4.0, h: 4.3 },
  { x: 23.7, y: 19.2, w: 3.8, h: 4.3 },
  { x: 28.0, y: 19.2, w: 3.5, h: 4.3 },
];

// 色号 1–f 对应 palette[0–14]。5=窗外天空、c=星/月——这两格昼夜会变，不算家具占用。
const PAL_DAY = [
  '#e8d7bc', // 1 墙
  '#c4a06a', // 2 地板
  '#6b3d28', // 3 深木
  '#a06a42', // 4 中木
  '#7ec8e8', // 5 白天的天
  '#d4788a', // 6 窗帘
  '#f3ead8', // 7 床单/纸
  '#5b7c9a', // 8 被子
  '#fff6ea', // 9 枕头
  '#4a8f5c', // a 植物
  '#f0c84a', // b 灯
  '#ffe9a0', // c 星（白天不用）
  '#b07050', // d 地毯
  '#8b5a3c', // e 窗框
  '#5a4030', // f 阴影
];

const PAL_NIGHT = [
  '#3a3348',
  '#2a2438',
  '#4a3028',
  '#6a4838',
  '#1a2040',
  '#8a4058',
  '#c8b8a8',
  '#3a5068',
  '#e8dcc8',
  '#2a6a3c',
  '#ffd060',
  '#ffe9a0',
  '#6a4038',
  '#5a3a28',
  '#1a1020',
];

function canvas(): string[][] {
  return Array.from({ length: ROOM_H }, () => Array<string>(ROOM_W).fill('0'));
}

function fill(g: string[][], x: number, y: number, w: number, h: number, ch: string) {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(ROOM_W, x + w);
  const y1 = Math.min(ROOM_H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) g[yy][xx] = ch;
  }
}

function plot(g: string[][], x: number, y: number, ch: string) {
  if (y >= 0 && y < ROOM_H && x >= 0 && x < ROOM_W) g[y][x] = ch;
}

function paintFurniture(g: string[][]) {
  // 墙 + 地板 + 踢脚线（整间房的骨架，昼夜只换色不换形）
  fill(g, 0, 0, ROOM_W, 20, '1');
  fill(g, 0, 20, ROOM_W, 12, '2');
  fill(g, 0, 19, ROOM_W, 1, '3');

  // 窗：框 + 玻璃 + 左右帘 + 顶帘 + 窗台
  fill(g, 2, 3, 12, 11, 'e');
  fill(g, 4, 5, 8, 7, '5');
  fill(g, 2, 3, 2, 11, '6');
  fill(g, 12, 3, 2, 11, '6');
  fill(g, 2, 3, 12, 2, '6');
  fill(g, 2, 13, 12, 1, '4');

  // 窗下绿植
  fill(g, 5, 14, 5, 2, 'a');
  fill(g, 6, 16, 3, 3, '3');
  plot(g, 4, 15, 'a');
  plot(g, 10, 15, 'a');

  // 墙上的画框
  fill(g, 18, 4, 9, 7, 'e');
  fill(g, 19, 5, 7, 5, '8');
  fill(g, 20, 6, 5, 3, '7');

  // 床：床头板 + 床架 + 褥子 + 被子 + 枕头
  fill(g, 32, 12, 14, 4, '4');
  fill(g, 31, 16, 16, 12, '3');
  fill(g, 32, 17, 14, 8, '7');
  fill(g, 32, 20, 14, 6, '8');
  fill(g, 33, 17, 6, 3, '9');
  fill(g, 31, 27, 16, 1, 'f');

  // 书桌：桌面 + 腿 + 摊开的纸 + 台灯
  fill(g, 2, 22, 14, 2, '4');
  fill(g, 2, 24, 2, 7, '3');
  fill(g, 14, 24, 2, 7, '3');
  fill(g, 4, 20, 6, 2, '7');
  plot(g, 5, 21, '3');
  fill(g, 12, 17, 4, 2, 'b');
  fill(g, 13, 19, 2, 3, 'e');

  // 收藏柜：柜体 + 两层搁板 + 顶
  fill(g, 18, 17, 12, 14, '3');
  fill(g, 18, 16, 12, 1, '4');
  fill(g, 19, 21, 10, 1, '4');
  fill(g, 19, 25, 10, 1, '4');
  fill(g, 19, 18, 10, 3, 'f');
  fill(g, 19, 22, 10, 3, 'f');
  fill(g, 19, 26, 10, 4, 'f');

  // 地毯
  fill(g, 16, 28, 14, 3, 'd');
}

function paintSkyExtras(g: string[][], night: boolean) {
  // 只画在玻璃格（色号 5）上，家具占用指纹昼夜必须相同。
  if (!night) return;
  const stars: Array<[number, number]> = [[5, 6], [8, 7], [10, 6], [6, 9], [9, 10], [7, 6]];
  for (const [x, y] of stars) {
    if (g[y]?.[x] === '5') plot(g, x, y, 'c');
  }
  // 小月亮：两格，仍落在玻璃里
  if (g[6]?.[10] === '5' || g[6]?.[10] === 'c') plot(g, 10, 6, 'c');
  if (g[6]?.[11] === '5' || g[6]?.[11] === 'c') plot(g, 11, 6, 'c');
  if (g[7]?.[10] === '5' || g[7]?.[10] === 'c') plot(g, 10, 7, 'c');
}

export function buildPixelRoom(night: boolean): PixelArtData {
  const g = canvas();
  paintFurniture(g);
  paintSkyExtras(g, night);
  return {
    palette: night ? PAL_NIGHT : PAL_DAY,
    rows: g.map((row) => row.join('')),
  };
}

/** 家具占用指纹：把天空/星月抹成空，昼夜必须相等。 */
export function occupancyKey(art: PixelArtData): string {
  return art.rows.map((row) => row.replace(/[5c]/gi, '0')).join('|');
}

/** 北京钟：17 点到次日 6 点用夜图，其余用日图（清晨/黄昏仍叠 RoomPage 原罩色）。 */
export function roomIsNight(hour: number): boolean {
  return hour < 6 || hour >= 17;
}

export function hotspotStyle(hs: RoomHotspot): { left: string; top: string; width: string; height: string } {
  return {
    left: `${(hs.x / ROOM_W) * 100}%`,
    top: `${(hs.y / ROOM_H) * 100}%`,
    width: `${(hs.w / ROOM_W) * 100}%`,
    height: `${(hs.h / ROOM_H) * 100}%`,
  };
}

export function slotStyle(slot: { x: number; y: number; w: number; h: number }) {
  return hotspotStyle(slot as RoomHotspot);
}

export interface CabinetPrize {
  id: string;
  at: number;
}

/** 缺省也必须是空柜；只有显式名单中的收藏品才会出现在展示架上。 */
export function resolveCabinetIds(
  prizes: CabinetPrize[],
  cabinetIds: string[] | null | undefined,
  max = CABINET_MAX,
): string[] {
  const have = new Set(prizes.map((p) => p.id));
  if (cabinetIds === null || cabinetIds === undefined) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of cabinetIds) {
    if (!have.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

export function displayedPrizes<T extends CabinetPrize>(
  prizes: T[],
  cabinetIds: string[] | null | undefined,
  max = CABINET_MAX,
): T[] {
  const byId = new Map(prizes.map((p) => [p.id, p]));
  return resolveCabinetIds(prizes, cabinetIds, max).map((id) => byId.get(id)).filter((p): p is T => !!p);
}

/** 点选切换：从空柜开始；满 6 件时再加是空操作（先拿下一件）。 */
export function nextCabinetIds(
  prizes: CabinetPrize[],
  cabinetIds: string[] | null | undefined,
  prizeId: string,
  max = CABINET_MAX,
): string[] | null {
  if (!prizes.some((p) => p.id === prizeId)) return cabinetIds ?? [];
  const current = resolveCabinetIds(prizes, cabinetIds, max);
  if (current.includes(prizeId)) return current.filter((id) => id !== prizeId);
  if (current.length >= max) return cabinetIds ?? [];
  return [...current, prizeId];
}
