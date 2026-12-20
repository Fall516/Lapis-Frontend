// 斗地主引擎（纯逻辑·管对错；AI 只从合法招里挑 + 说台词）。
// 牌点：3..15 = 3,4,…,10,J,Q,K,A,2；16=小王，17=大王。比大小只看点数，不看花色。
// v1 支持：单/对/三/三带一/三带二/顺子/连对/炸弹/王炸（飞机·四带二 v2 再加）。

export type ComboType =
  | 'single' | 'pair' | 'triple' | 'triple1' | 'triple2'
  | 'straight' | 'dstraight' | 'bomb' | 'rocket' | 'invalid';

export interface Combo {
  type: ComboType;
  rank: number;   // 主牌点数（比大小用；三带/连的按主体）
  len: number;    // 顺子/连对的长度（其它=1）
  cards: number[];// 组成点数（升序）
}

const INVALID: Combo = { type: 'invalid', rank: 0, len: 0, cards: [] };

// 统计每个点数出现几张
function countBy(cards: number[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const c of cards) m.set(c, (m.get(c) || 0) + 1);
  return m;
}

// 一组连续点数（顺子/连对用）：必须 3..14（含A，不含2/王），且严格连续
function isConsecutive(ranks: number[]): boolean {
  if (ranks.some((r) => r >= 15)) return false; // 2 和王不能进顺
  for (let i = 1; i < ranks.length; i++) if (ranks[i] !== ranks[i - 1] + 1) return false;
  return true;
}

/** 把一组点数解析成牌型。非法牌型返回 type='invalid'。 */
export function parseCombo(input: number[]): Combo {
  const cards = [...input].sort((a, b) => a - b);
  const n = cards.length;
  if (n === 0) return INVALID;
  const cnt = countBy(cards);
  const vals = [...cnt.keys()].sort((a, b) => a - b);

  if (n === 1) return { type: 'single', rank: cards[0], len: 1, cards };
  if (n === 2) {
    if (cards[0] === 16 && cards[1] === 17) return { type: 'rocket', rank: 17, len: 1, cards };
    if (cnt.get(cards[0]) === 2) return { type: 'pair', rank: cards[0], len: 1, cards };
    return INVALID;
  }
  if (n === 3) {
    if (vals.length === 1) return { type: 'triple', rank: cards[0], len: 1, cards };
    return INVALID;
  }
  if (n === 4) {
    if (vals.length === 1) return { type: 'bomb', rank: cards[0], len: 1, cards };
    // 三带一
    const three = vals.find((v) => cnt.get(v) === 3);
    if (three !== undefined && vals.some((v) => cnt.get(v) === 1)) return { type: 'triple1', rank: three, len: 1, cards };
    return INVALID;
  }
  if (n === 5) {
    // 三带二
    const three = vals.find((v) => cnt.get(v) === 3);
    const two = vals.find((v) => cnt.get(v) === 2);
    if (three !== undefined && two !== undefined) return { type: 'triple2', rank: three, len: 1, cards };
    // 顺子（5 连）
    if (vals.length === 5 && isConsecutive(vals)) return { type: 'straight', rank: vals[vals.length - 1], len: 5, cards };
    return INVALID;
  }
  // n>=5：顺子(全单、≥5连) 或 连对(全对、≥3连、长度=2*对数)
  if (vals.length === n && n >= 5 && isConsecutive(vals)) {
    return { type: 'straight', rank: vals[vals.length - 1], len: n, cards };
  }
  if (n >= 6 && n % 2 === 0 && vals.every((v) => cnt.get(v) === 2) && isConsecutive(vals)) {
    return { type: 'dstraight', rank: vals[vals.length - 1], len: vals.length, cards };
  }
  return INVALID;
}

/** a 能否压过 b。b=null 表示自由出牌（任意合法牌型都行）。 */
export function beats(a: Combo, b: Combo | null): boolean {
  if (a.type === 'invalid') return false;
  if (!b || b.type === 'invalid') return true;
  if (a.type === 'rocket') return true;            // 王炸最大
  if (b.type === 'rocket') return false;
  if (a.type === 'bomb' && b.type !== 'bomb') return true;   // 炸弹压非炸
  if (b.type === 'bomb' && a.type !== 'bomb') return false;
  // 同类才比：类型 + 长度一致，比主牌点数
  if (a.type !== b.type || a.len !== b.len) return false;
  return a.rank > b.rank;
}

// ── AI/提示：从手牌生成能压过 last 的合法招 ──────────────────────
// 返回一批"点数数组"候选（每个都是合法且能压 last）。last=null=自由起手。
export function legalMoves(hand: number[], last: Combo | null): number[][] {
  const cnt = countBy(hand);
  const vals = [...cnt.keys()].sort((a, b) => a - b);
  const out: number[][] = [];
  const push = (cards: number[]) => { const c = parseCombo(cards); if (c.type !== 'invalid' && beats(c, last)) out.push(cards); };

  // 王炸
  if (cnt.get(16) && cnt.get(17)) push([16, 17]);
  // 炸弹
  for (const v of vals) if ((cnt.get(v) || 0) >= 4) push([v, v, v, v]);

  if (!last || last.type === 'single') for (const v of vals) push([v]);
  if (!last || last.type === 'pair') for (const v of vals) if ((cnt.get(v) || 0) >= 2) push([v, v]);
  if (!last || last.type === 'triple') for (const v of vals) if ((cnt.get(v) || 0) >= 3) push([v, v, v]);

  if (!last || last.type === 'triple1') {
    for (const t of vals) if ((cnt.get(t) || 0) >= 3) {
      const kicker = vals.find((k) => k !== t && (cnt.get(k) || 0) >= 1);
      if (kicker !== undefined) push([t, t, t, kicker]);
    }
  }
  if (!last || last.type === 'triple2') {
    for (const t of vals) if ((cnt.get(t) || 0) >= 3) {
      const pair = vals.find((k) => k !== t && (cnt.get(k) || 0) >= 2);
      if (pair !== undefined) push([t, t, t, pair, pair]);
    }
  }
  // 顺子：last=null 时给最短(5连)若干；有 last 时匹配同长度
  const targetLen = last && last.type === 'straight' ? last.len : 5;
  if (!last || last.type === 'straight') {
    const singles = vals.filter((v) => v <= 14); // 顺子不含2/王
    for (let i = 0; i + targetLen <= singles.length; i++) {
      const seg = singles.slice(i, i + targetLen);
      if (isConsecutive(seg)) push(seg);
    }
  }
  // 连对：匹配同长度（对数）
  if (!last || last.type === 'dstraight') {
    const targetPairs = last && last.type === 'dstraight' ? last.len : 3;
    const pairVals = vals.filter((v) => v <= 14 && (cnt.get(v) || 0) >= 2);
    for (let i = 0; i + targetPairs <= pairVals.length; i++) {
      const seg = pairVals.slice(i, i + targetPairs);
      if (isConsecutive(seg)) push(seg.flatMap((v) => [v, v]));
    }
  }
  return out;
}

// ── 发牌 ────────────────────────────────────────────────────
// 用带唯一 id 的牌（同点数4张、王各1）；返回三家手牌(点数)+底牌。rng 传 [0,1) 随机数生成器。
export function deal(rng: () => number): { hands: number[][]; bottom: number[] } {
  const deck: number[] = [];
  for (let v = 3; v <= 15; v++) for (let s = 0; s < 4; s++) deck.push(v);
  deck.push(16, 17);
  // Fisher-Yates
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const hands = [deck.slice(0, 17), deck.slice(17, 34), deck.slice(34, 51)].map((h) => h.sort((a, b) => a - b));
  const bottom = deck.slice(51).sort((a, b) => a - b);
  return { hands, bottom };
}

// 二六二〇批：终局按地主制换算某座次的输赢——斗地主不是"谁打空谁一人赢"，
// 地主打空=两农民都输；任一农民打空=两农民都赢（地主输）。给连胜账用。
export function seatWon(landlord: number, winner: number, seat: number): boolean {
  const landlordWon = winner === landlord;
  return seat === landlord ? landlordWon : !landlordWon;
}

// 点数→显示名
export function cardName(v: number): string {
  if (v === 16) return '小王';
  if (v === 17) return '大王';
  if (v === 11) return 'J';
  if (v === 12) return 'Q';
  if (v === 13) return 'K';
  if (v === 14) return 'A';
  if (v === 15) return '2';
  return String(v);
}
export const comboName: Record<ComboType, string> = {
  single: '单张', pair: '对子', triple: '三张', triple1: '三带一', triple2: '三带二',
  straight: '顺子', dstraight: '连对', bomb: '炸弹', rocket: '王炸', invalid: '不合法',
};
