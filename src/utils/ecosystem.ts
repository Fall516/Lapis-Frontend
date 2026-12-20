// 《瓶中生态》——"给AI玩的"文字生态模拟(借鉴 cedareco)。
// 你往瓶子里投放物种(藻/小鱼/大鱼)，算法按离散食物链推演，看捕食/繁衍/崩溃的涌现；角色当观察者点评。
export type SpeciesKey = 'algae' | 'small' | 'big';
export interface Pond { algae: number; small: number; big: number; tick: number }
export const initPond = (): Pond => ({ algae: 40, small: 10, big: 2, tick: 0 });

export const SPECIES: { key: SpeciesKey; name: string; emoji: string; role: string }[] = [
  { key: 'algae', name: '水藻', emoji: '🌿', role: '生产者' },
  { key: 'small', name: '小鱼', emoji: '🐟', role: '吃藻' },
  { key: 'big', name: '大鱼', emoji: '🦈', role: '吃小鱼' },
];

const CAP = 120;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

// 一回合推演：藻(logistic生长-被小鱼吃)、小鱼(靠藻长-自然死-被大鱼吃)、大鱼(靠小鱼长-自然死)。
export function step(p: Pond): Pond {
  const { algae: a, small: s, big: b } = p;
  const na = a + 0.45 * a * (1 - a / CAP) - 0.55 * s;
  const ns = s + 0.10 * s * (a / 60) - 0.20 * s - 0.35 * b;
  const nb = b + 0.14 * b * (s / 40) - 0.16 * b;
  return {
    algae: clamp(Math.round(na), 0, CAP),
    small: clamp(Math.round(ns), 0, 999),
    big: clamp(Math.round(nb), 0, 999),
    tick: p.tick + 1,
  };
}

export function addSpecies(p: Pond, key: SpeciesKey, n: number): Pond {
  return { ...p, [key]: clamp((p[key] || 0) + n, 0, key === 'algae' ? CAP : 999) };
}

// 比较前后两态，报一句"刚发生了什么"(灭绝/爆发/回稳)，没大事返回 ''。
export function diffEvent(prev: Pond, next: Pond): string {
  const gone = (k: SpeciesKey, name: string) => prev[k] > 0 && next[k] === 0 ? `${name}灭绝了` : '';
  const e = gone('big', '大鱼') || gone('small', '小鱼') || gone('algae', '水藻');
  if (e) return e;
  if (next.algae >= CAP && prev.algae < CAP) return '水藻疯长，绿满整瓶';
  if (next.small >= 80 && prev.small < 80) return '小鱼大爆发';
  if (next.big >= 30 && prev.big < 30) return '大鱼多到有点吓人';
  return '';
}

export function pondSummary(p: Pond): string {
  return `藻${p.algae}·小鱼${p.small}·大鱼${p.big}`;
}
