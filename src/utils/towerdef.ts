// 《字里塔防》——"给AI玩的"文字塔防(借鉴 random-imitator-td)。
// 一条路，怪一波波往你的基地走；你花金币造塔(每回合自动输出)，撑过 MAX_WAVE 波。算法算伤害/推进/漏怪，角色喊话助威。
export interface Enemy { id: number; hp: number; maxhp: number; speed: number; dmg: number; reward: number; emoji: string; progress: number }
export interface Towers { arrow: number; cannon: number }

export const TOWERS = {
  arrow: { key: 'arrow' as const, label: '箭塔', emoji: '🏹', cost: 5, dps: 4 },
  cannon: { key: 'cannon' as const, label: '炮塔', emoji: '💣', cost: 12, dps: 10 },
};
export const BASE_HP = 20;
export const MAX_WAVE = 8;
export const START_COINS = 15;

export const initTowers = (): Towers => ({ arrow: 0, cannon: 0 });
export function totalDps(t: Towers): number { return t.arrow * TOWERS.arrow.dps + t.cannon * TOWERS.cannon.dps; }
export function waveClearBonus(n: number): number { return 8 + n * 3; }

// 第 n 波(n 从 1 起)的怪：越后越多越硬越快。idBase 保证 id 唯一。
export function makeWave(n: number, idBase: number): Enemy[] {
  const count = 3 + n;
  const hp = 8 + n * 5;
  const arr: Enemy[] = [];
  for (let i = 0; i < count; i++) {
    arr.push({ id: idBase + i, hp, maxhp: hp, speed: 6 + Math.floor(n * 0.8), dmg: 1, reward: 2 + n, emoji: ['👾', '🐛', '👹'][i % 3], progress: 0 });
  }
  return arr;
}

export interface TickResult { enemies: Enemy[]; baseHP: number; coins: number; kills: number; leaked: number }
// 一回合：先集火(前排=progress最大的先挨打)，再推进；到底=漏怪扣基地血。dps 是本回合总输出。
export function resolveTick(enemies: Enemy[], dps: number, baseHP: number): TickResult {
  const order = [...enemies].sort((a, b) => b.progress - a.progress); // 前排优先挨打
  let dmg = dps, coins = 0, kills = 0;
  const survived: Enemy[] = [];
  for (const e of order) {
    if (dmg > 0) {
      const applied = Math.min(dmg, e.hp);
      const hp = e.hp - applied; dmg -= applied;
      if (hp <= 0) { coins += e.reward; kills++; continue; }
      survived.push({ ...e, hp });
    } else survived.push(e);
  }
  let nbHP = baseHP, leaked = 0;
  const remain: Enemy[] = [];
  for (const e of survived) {
    const np = e.progress + e.speed;
    if (np >= 100) { nbHP -= e.dmg; leaked++; } else remain.push({ ...e, progress: np });
  }
  return { enemies: remain, baseHP: nbHP, coins, kills, leaked };
}
