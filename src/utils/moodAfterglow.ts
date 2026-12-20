// ── 一〇一六批·防撤退 + 心绪余波（零模型版，借鉴 Serein 的防撤退提醒与心绪余波）──
// 病根：人格只有慢变的 16 维，没有"这几轮的心绪"。被推开/吵架时模型容易秒认错、缩成空泛安抚的
// 助手腔；上一轮自己写过的 [情感:]/[此刻记忆:] 自评落库后也就"忘了"，下一轮情绪不连贯。
// 修法（0 次模型调用）：
//  ① 本地词表识别用户这句是不是"推开/失望/冷掉"的信号 → 下一包给角色一行只有它看得见的软提醒；
//     双冷却（≥6 轮 kind 闸 + ≥10 分钟时间闸）防止每轮都在"提醒"，把角色锚成严肃脸。
//  ② 角色自己最近一条 [情感:]/[此刻记忆:] 自评存本机（≤200 字，2 小时内有效），下一轮以一句
//     "你刚才自己记下的此刻感受"递回去——是底色余波，不是要复述的内容。
// 硬约束：不生成记忆、不代笔、只进动态尾（绝不进 buildRoleSystemPrompt/systemHash）、群聊与游戏助手不注入。

export type ConflictSignal = { hit: boolean; words: string[] };

/** 强信号：出现即算（仍受排除规则约束）。 */
const STRONG_WORDS = [
  '算了', '不想说了', '不说了', '别说了', '你根本不懂', '你不懂', '别管我', '失望', '无所谓',
  '不聊了', '你走吧', '够了', '懒得说', '没意思', '不想理你', '随便你', '随便吧', '爱咋咋地',
];
/** 弱信号：单独出现太常见（"不用了谢谢"/"行吧那就这样"），只在短句（≤12 字）里才算推开。 */
const WEAK_WORDS = ['随便', '行吧', '呵呵', '不用了', '烦', '哦', '嗯'];
/** 反复出现才算：连着说"我没事/没事"，本句之前最近 3 条里也说过 → 算。 */
const REPEAT_WORDS = ['我没事', '没事', '没什么'];
/** 明确开玩笑/撒娇的语气 → 不算（"算了算了哈哈你赢了"）。 */
const JOKE_RE = /哈哈|嘿嘿|嘻嘻|笑死|开玩笑|逗你|逗我|玩笑|233|hhh|😂|🤣|😆|😝|🤭|~{2,}|～{2,}/i;
/** 单字应答（嗯/哦/好/行）——本身不是信号，只有紧接在冲突语境之后才算"冷掉"。 */
const BARE_ACK_RE = /^[嗯哦噢喔好行]{1,2}[。.…~～!！]*$/;
const SHORT_LIMIT = 12;
const LONG_LIMIT = 80;

function clean(s: unknown): string {
  return String(s || '').replace(/\s+/g, '').trim();
}

function strongHits(t: string): string[] {
  return STRONG_WORDS.filter((w) => t.includes(w));
}

function weakHits(t: string): string[] {
  // "烦"单字太泛：先剥掉"麻烦"（麻烦你/不麻烦）再看；"嗯/哦"只做单字应答判断，不在此计。
  const stripped = t.replace(/麻烦/g, '');
  return WEAK_WORDS.filter((w) => (w === '嗯' || w === '哦') ? false : (w === '烦' ? stripped.includes('烦') : t.includes(w)));
}

/**
 * 判断用户这句是不是"推开/失望/冷掉"的冲突信号。
 * 只看字面，不猜心思：命中强词即算；弱词只在短句里算；"没事"要反复才算；
 * 单字"嗯/哦"没有冲突上下文不算；明确开玩笑语气不算。返回命中词便于测试与审计。
 */
export function detectConflictSignal(userText: string, recentUserTexts: string[] = []): ConflictSignal {
  const t = clean(userText);
  if (!t) return { hit: false, words: [] };
  if (JOKE_RE.test(t)) return { hit: false, words: [] };
  const recent = (Array.isArray(recentUserTexts) ? recentUserTexts : []).slice(-3).map(clean).filter(Boolean);
  const len = Array.from(t).length;
  const words: string[] = [];

  if (BARE_ACK_RE.test(t)) {
    // 单字应答：只有紧接在冲突语境之后（上几句里有强词）才算"冷掉"。
    const ctx = recent.flatMap(strongHits);
    if (ctx.length) return { hit: true, words: [`${t}(承接:${ctx[0]})`] };
    return { hit: false, words: [] };
  }

  words.push(...strongHits(t));
  if (len <= SHORT_LIMIT) words.push(...weakHits(t));
  for (const w of REPEAT_WORDS) {
    if (t.includes(w) && recent.some((r) => r.includes(w))) { words.push(`${w}(反复)`); break; }
  }
  // 长篇解释（>80 字）里顺带出现一个强词多半是在认真讲道理，不是推开；两个以上仍算。
  const uniq = [...new Set(words)];
  if (!uniq.length) return { hit: false, words: [] };
  if (len > LONG_LIMIT && uniq.length < 2) return { hit: false, words: [] };
  return { hit: true, words: uniq };
}

/** 仅角色可见的防撤退提醒（软措辞，只是提醒不是台词；全文 ≤120 字，不出现"用户"二字）。 */
export function antiRetreatNudgeLine(): string {
  return '（ta的话可能表示推开或失望。先按字面尊重边界，拒绝不是反话；带着自己的理解、感受和立场沟通，不缩成空洞的助手腔、不立即认错。这只是提醒，不是台词。）';
}

// ── 防撤退时间闸（与 tailKindGate 的"轮数"闸互补）──
// 不用 tailOnceEveryMs：它对无状态作用域（:nostate）直接放行，而"别每十分钟就提醒一次"是行为问题，
// 与 Provider 有没有历史无关。按角色存一个时间戳；无 localStorage（node/隐私模式）时退回内存。
const ANTI_RETREAT_MS = 10 * 60 * 1000;
const antiRetreatAtMem = new Map<string, number>();

function lsGet(key: string): string | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage.getItem(key); } catch { return null; }
}
function lsSet(key: string, value: string): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, value); } catch { /* 存储满/隐私模式：退回内存 */ }
}
function lsDel(key: string): void {
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(key); } catch { /* 同上 */ }
}

const antiRetreatKey = (roleId: string) => `anti-retreat-at:${roleId}`;

/** 只读：距上次真正注入是否已满 10 分钟（从未注过=true）。先查它再过 tailKindGate，免得白烧轮数闸。 */
export function antiRetreatTimeGateOpen(roleId: string, now = Date.now(), ms = ANTI_RETREAT_MS): boolean {
  if (!roleId) return true;
  const raw = lsGet(antiRetreatKey(roleId));
  const last = raw != null ? Number(raw) : (antiRetreatAtMem.get(roleId) ?? NaN);
  if (!Number.isFinite(last) || last <= 0) return true;
  if (last > now + 5 * 60 * 1000) return true; // 时钟回拨/坏档：不把角色锁死
  return now - last >= ms;
}

/** 真正注入后记一笔时间戳。 */
export function markAntiRetreatShown(roleId: string, now = Date.now()): void {
  if (!roleId) return;
  antiRetreatAtMem.set(roleId, now);
  lsSet(antiRetreatKey(roleId), String(now));
}

// ── 心绪余波：角色自己最近一条 [情感:]/[此刻记忆:] 自评 ──
const AFTERGLOW_TTL_MS = 2 * 60 * 60 * 1000;
const AFTERGLOW_MAX_CHARS = 200;
const AFTERGLOW_LINE_CHARS = 80; // 进动态尾那一句只带前 80 字，整行 ≤120 字
export type MoodAfterglowKind = '情感' | '此刻记忆';
export type MoodAfterglowRow = { text: string; at: number; kind: MoodAfterglowKind };
const afterglowMem = new Map<string, MoodAfterglowRow>();
const afterglowKey = (roleId: string) => `mood-afterglow:${roleId}`;

/** 协议落库成功后调用：只存自评原文（≤200 字）+ 时间，不存任何对话内容。 */
export function recordMoodAfterglow(roleId: string, text: string, at = Date.now(), kind: MoodAfterglowKind = '此刻记忆'): void {
  if (!roleId) return;
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, AFTERGLOW_MAX_CHARS);
  if (!t) return;
  const row: MoodAfterglowRow = { text: t, at, kind };
  afterglowMem.set(roleId, row);
  lsSet(afterglowKey(roleId), JSON.stringify(row));
}

/** 读最近一条（不看过期；第 5 批冷首包"忽略 2 小时限制取最近 1 条"用它）。 */
export function readMoodAfterglow(roleId: string): MoodAfterglowRow | null {
  if (!roleId) return null;
  let stored: MoodAfterglowRow | null = null;
  try {
    const raw = lsGet(afterglowKey(roleId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MoodAfterglowRow>;
      const text = String(parsed?.text || '').slice(0, AFTERGLOW_MAX_CHARS);
      const at = Number(parsed?.at) || 0;
      if (text && at > 0) stored = { text, at, kind: parsed?.kind === '情感' ? '情感' : '此刻记忆' };
    }
  } catch { /* 坏档当没有 */ }
  // 手机本机存储满时 lsSet 静默失败：内存里那条更新，不能被存储里的旧余波盖掉——取较新的一条。
  const mem = afterglowMem.get(roleId) || null;
  if (!stored) return mem;
  return mem && mem.at >= stored.at ? mem : stored;
}

export function clearMoodAfterglow(roleId: string): void {
  afterglowMem.delete(roleId);
  lsDel(afterglowKey(roleId));
}

/** 2 小时内有效的余波句；过期/没有=空串（调用方零成本）。 */
export function moodAfterglowLine(roleId: string, now = Date.now()): string {
  const row = readMoodAfterglow(roleId);
  if (!row) return '';
  if (now - row.at > AFTERGLOW_TTL_MS || row.at > now + 5 * 60 * 1000) return '';
  const body = Array.from(row.text).slice(0, AFTERGLOW_LINE_CHARS).join('');
  const prefix = row.kind === '情感' ? '你刚才自己记下的情感自评' : '你刚才自己记下的此刻感受';
  return `（${prefix}：${body}——只是余波，自然流露即可）`;
}
