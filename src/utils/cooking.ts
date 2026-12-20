// 《上桌吃饭》——"给AI玩的"一起做饭文字游戏(借鉴 shangzhuochifan)。
// 一步步做菜，算法判每步好坏+算满意度，角色当"尝饭的伴侣"给真实反馈。
export interface CookStep { label: string; emoji: string }
export interface Dish { id: string; name: string; emoji: string; difficulty: number; steps: CookStep[] }

export const DISHES: Dish[] = [
  { id: 'tomato_egg', name: '番茄炒蛋', emoji: '🍅', difficulty: 1, steps: [{ label: '打蛋液', emoji: '🥚' }, { label: '切番茄', emoji: '🔪' }, { label: '热油下蛋', emoji: '🍳' }, { label: '下番茄翻炒', emoji: '🍅' }, { label: '调味装盘', emoji: '🧂' }] },
  { id: 'mapo_tofu', name: '麻婆豆腐', emoji: '🌶️', difficulty: 2, steps: [{ label: '豆腐切块焯水', emoji: '🧊' }, { label: '炒肉末豆瓣', emoji: '🌶️' }, { label: '下豆腐轻推', emoji: '♨️' }, { label: '勾芡', emoji: '🥣' }, { label: '撒花椒装盘', emoji: '🧂' }] },
  { id: 'braise_pork', name: '红烧肉', emoji: '🥩', difficulty: 3, steps: [{ label: '焯水去腥', emoji: '💧' }, { label: '炒糖色', emoji: '🍬' }, { label: '下肉煸炒', emoji: '🥩' }, { label: '加料慢炖', emoji: '♨️' }, { label: '收汁装盘', emoji: '🍲' }] },
  { id: 'dumpling', name: '包饺子', emoji: '🥟', difficulty: 2, steps: [{ label: '和面醒面', emoji: '🌾' }, { label: '调馅', emoji: '🥬' }, { label: '擀皮', emoji: '⭕' }, { label: '包饺子', emoji: '🥟' }, { label: '下锅煮', emoji: '♨️' }] },
];

export type Tone = 'good' | 'ok' | 'bad';
export interface StepResult { tone: Tone; delta: number; note: string }

export function doStepRoll(roll: number): StepResult {
  if (roll < 0.2) return { tone: 'bad', delta: -8, note: '有点手忙脚乱，差点翻车' };
  if (roll < 0.6) return { tone: 'ok', delta: 6, note: '稳稳完成这一步' };
  return { tone: 'good', delta: 14, note: '这一步做得漂亮！' };
}

export const BASE_SCORE = 40;
export function finalScore(deltas: number[]): number {
  return Math.max(0, Math.min(100, BASE_SCORE + deltas.reduce((a, b) => a + b, 0)));
}
export function scoreLabel(s: number): string {
  if (s >= 85) return '色香味俱全，光盘！';
  if (s >= 65) return '挺好吃的，有进步～';
  if (s >= 45) return '能吃，下次会更好';
  return '卖相一言难尽…但心意收到了';
}
