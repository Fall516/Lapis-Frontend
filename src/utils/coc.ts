// 克苏鲁的呼唤（Call of Cthulhu 7 版）跑团 · 骰子/规则引擎——纯逻辑、可单测。
// 权威在这里：**App 掷骰、判成功等级、算 SAN 损失**；守密人(KP=某个角色)只拿到结果去叙事，
// 绝不自己骰点/编数值——和「猜数字」里 App 攥着秘密数字同一个道理，AI 骰不了假、也不会乱杀人。
// 只用 Math.random（浏览器/Node 都有），不依赖任何库。

// ── 成功等级 ──
export type SuccessLevel =
  | 'critical' // 大成功（骰出 1）
  | 'extreme'  // 极难成功（≤ 技能/5）
  | 'hard'     // 困难成功（≤ 技能/2）
  | 'regular'  // 普通成功（≤ 技能）
  | 'fail'     // 失败
  | 'fumble';  // 大失败

export const LEVEL_LABEL: Record<SuccessLevel, string> = {
  critical: '大成功', extreme: '极难成功', hard: '困难成功',
  regular: '普通成功', fail: '失败', fumble: '大失败',
};
// 成功等级是否算「成功」
export function isSuccess(level: SuccessLevel): boolean {
  return level === 'critical' || level === 'extreme' || level === 'hard' || level === 'regular';
}

// ── 掷骰基元 ──
function d(sides: number): number { return Math.floor(Math.random() * sides) + 1; }
export function rollDie(sides: number): number { return d(sides); }
export function rollSum(n: number, sides: number): number { let t = 0; for (let i = 0; i < n; i++) t += d(sides); return t; }
export function rollD100(): number { return Math.floor(Math.random() * 100) + 1; }

// 解析并投掷骰子表达式："1d6"、"1d4+1"、"2d6"、"1d3-1"、"6"(定值)、"0"(无)。用于伤害 / SAN 损失。
export function rollExpr(expr: string): number {
  const s = String(expr).replace(/\s+/g, '').toLowerCase();
  if (/^\d+$/.test(s)) return parseInt(s, 10);         // 纯数字=定值
  const m = s.match(/^(\d*)d(\d+)([+-]\d+)?$/);
  if (!m) return 0;
  const n = m[1] ? parseInt(m[1], 10) : 1;
  const sides = parseInt(m[2], 10);
  const mod = m[3] ? parseInt(m[3], 10) : 0;
  return Math.max(0, rollSum(n, sides) + mod);
}

// ── 技能检定 ──
// 判定一次技能检定的成功等级（已知骰值 roll 与技能值 skill）。CoC7e 规则。
export function levelOf(roll: number, skill: number): SuccessLevel {
  const fumbleFloor = skill < 50 ? 96 : 100; // 大失败：技能<50 → 96–100；技能≥50 → 仅 100
  if (roll >= fumbleFloor) return 'fumble';
  if (roll === 1) return 'critical';
  if (roll <= Math.floor(skill / 5)) return 'extreme';
  if (roll <= Math.floor(skill / 2)) return 'hard';
  if (roll <= skill) return 'regular';
  return 'fail';
}

export interface CheckResult { roll: number; skill: number; skillName: string; level: SuccessLevel; success: boolean; }
export function skillCheck(skillName: string, skill: number): CheckResult {
  const roll = rollD100();
  const level = levelOf(roll, skill);
  return { roll, skill, skillName, level, success: isSuccess(level) };
}

// ── 理智检定（SAN check）──
// roll ≤ 当前 SAN → 成功（损失小）；否则失败（损失大）。lossSuccess/lossFail 形如 "0"/"1"/"1d4"/"1d6"。
export interface SanResult {
  roll: number; san: number; success: boolean;
  loss: number; newSan: number; lossExpr: string;
  insane: boolean; // 单次损失 ≥5 → 触发临时性疯狂
}
export function sanCheck(san: number, lossSuccess: string, lossFail: string): SanResult {
  const roll = rollD100();
  const success = roll <= san;
  const lossExpr = success ? lossSuccess : lossFail;
  const loss = rollExpr(lossExpr);
  const newSan = Math.max(0, san - loss);
  return { roll, san, success, loss, lossExpr, newSan, insane: loss >= 5 };
}

// ── 伤害加值（DB）/ 体格 ──
export function dbFor(str: number, siz: number): string {
  const t = str + siz;
  if (t <= 64) return '-2';
  if (t <= 84) return '-1';
  if (t <= 124) return '0';
  if (t <= 164) return '+1d4';
  if (t <= 204) return '+1d6';
  if (t <= 284) return '+2d6';
  return '+3d6';
}

// ── 调查员卡随机生成 ──
export interface Investigator {
  name: string;
  occupation: string;
  age: number;
  attrs: Record<string, number>; // 力量/体质/体型/敏捷/外貌/智力/意志/教育
  luck: number;
  sanMax: number; san: number;
  hpMax: number; hp: number;
  mpMax: number; mp: number;
  db: string;
  skills: Record<string, number>;
  note?: string; // 一句人物小传（可由 KP 补，也可空）
}

// 属性显示顺序（UI 按此排八维属性）
export const ATTR_KEYS = ['力量', '体质', '体型', '敏捷', '外貌', '智力', '意志', '教育'] as const;

// 技能基础值（CoC7e 常见项）。母语/闪避后面按属性算。
const SKILL_BASE: Record<string, number> = {
  侦查: 25, 聆听: 20, 图书馆使用: 20, 话术: 5, 说服: 10, 魅惑: 15,
  心理学: 10, 潜行: 20, 妙手: 10, 急救: 30, 医学: 1, 神秘学: 5,
  历史: 5, 科学: 1, 斗殴: 25, 手枪: 20, 恐吓: 15, 驾驶: 20, 攀爬: 20, 侦察追踪: 10, 会计: 5,
};

// 职业模板：给若干技能加成（叠加在基础值上）。
export interface Occupation { name: string; bonus: Record<string, number>; }
export const OCCUPATIONS: Occupation[] = [
  { name: '记者', bonus: { 话术: 45, 图书馆使用: 40, 侦查: 30, 心理学: 25, 说服: 30, 历史: 20 } },
  { name: '私家侦探', bonus: { 侦查: 45, 聆听: 40, 话术: 30, 手枪: 30, 潜行: 30, 心理学: 30 } },
  { name: '医生', bonus: { 医学: 55, 急救: 40, 科学: 40, 心理学: 30, 图书馆使用: 30 } },
  { name: '大学教授', bonus: { 图书馆使用: 55, 历史: 45, 神秘学: 40, 科学: 35, 说服: 25 } },
  { name: '警探', bonus: { 手枪: 45, 斗殴: 35, 侦查: 40, 心理学: 30, 恐吓: 40, 聆听: 30 } },
  { name: '古董商', bonus: { 图书馆使用: 40, 历史: 45, 神秘学: 35, 话术: 30, 会计: 30 } },
];

// 名字池（随手取，不讲究）
const SURNAMES = '沈陆江白顾苏林温谢裴阮姜方钟宋庄邵'.split('');
const GIVEN = ['砚舟', '停云', '疏桐', '望川', '知微', '照野', '归尘', '听雪', '南乔', '慎之', '未晞', '拾光', '慕言', '临溪'];

function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }

// 生成一张调查员卡。可传入名字/职业，否则随机。
export function genInvestigator(opts?: { name?: string; occupation?: string }): Investigator {
  const attrs: Record<string, number> = {
    力量: rollSum(3, 6) * 5,
    体质: rollSum(3, 6) * 5,
    体型: (rollSum(2, 6) + 6) * 5,
    敏捷: rollSum(3, 6) * 5,
    外貌: rollSum(3, 6) * 5,
    智力: (rollSum(2, 6) + 6) * 5,
    意志: rollSum(3, 6) * 5,
    教育: (rollSum(2, 6) + 6) * 5,
  };
  const luck = rollSum(3, 6) * 5;
  const sanMax = attrs['意志'];
  const hpMax = Math.floor((attrs['体质'] + attrs['体型']) / 10);
  const mpMax = Math.floor(attrs['意志'] / 5);
  const db = dbFor(attrs['力量'], attrs['体型']);

  const occ = opts?.occupation
    ? (OCCUPATIONS.find((o) => o.name === opts.occupation) || pick(OCCUPATIONS))
    : pick(OCCUPATIONS);

  const skills: Record<string, number> = {};
  for (const [k, v] of Object.entries(SKILL_BASE)) skills[k] = v;
  skills['母语'] = attrs['教育'];
  skills['闪避'] = Math.floor(attrs['敏捷'] / 2);
  for (const [k, add] of Object.entries(occ.bonus)) skills[k] = (skills[k] ?? 0) + add;
  // 技能上限 99
  for (const k of Object.keys(skills)) skills[k] = Math.min(99, skills[k]);

  const name = opts?.name || (pick(SURNAMES) + (pick(GIVEN) || '林'));
  const age = 23 + Math.floor(Math.random() * 22);

  return { name, occupation: occ.name, age, attrs, luck, sanMax, san: sanMax, hpMax, hp: hpMax, mpMax, mp: mpMax, db, skills };
}

// 供 UI 用：调查员卡上最值得显示/可检定的技能顺序
export const SKILL_ORDER = [
  '侦查', '聆听', '图书馆使用', '心理学', '话术', '说服', '魅惑', '恐吓',
  '潜行', '闪避', '急救', '医学', '神秘学', '历史', '科学', '斗殴', '手枪', '驾驶', '攀爬', '母语',
];
