// ── Fall塔罗：抽牌、选阵与解读材料（一一〇六批，001 P1「空间塔罗占卜」）──
// 数据见 tarotDeck.data.ts（改编自 Tarot Ritual，ISC）。本文件是Fall自己的纯函数：
//  · 抽牌零模型、零网络：用 32 字节随机种子驱动确定性洗牌，同一种子永远得到同一手牌——原件只需保存种子+牌阵，
//    重开、换设备、换入口都能逐字复原，不会"刷新就重抽"。
//  · 解读材料 buildTarotReadingBrief：把牌阵/牌位/牌义整理成给角色看的一段事实文本（有界、非 JSON），
//    由调用方沿现有隐藏续写/群聊消息管线送达真实角色；本文件不发起任何模型请求。
import { TAROT_DECK, TAROT_SPREADS, type TarotCard, type TarotSpread } from './tarotDeck.data.ts';

export { TAROT_DECK, TAROT_SPREADS, TAROT_SUITS } from './tarotDeck.data.ts';
export type { TarotCard, TarotSpread, TarotSpreadSlot, TarotSuit } from './tarotDeck.data.ts';

export const TAROT_CARDS_BY_ID: Record<string, TarotCard> = Object.fromEntries(TAROT_DECK.map((c) => [c.id, c]));
export const TAROT_SPREADS_BY_ID: Record<string, TarotSpread> = Object.fromEntries(TAROT_SPREADS.map((s) => [s.id, s]));

export interface TarotDrawnCard { cardId: string; reversed: boolean }
export interface TarotReadingInput { spreadId: string; seed: string; question: string }

/** 问题分类（与原数据同源的词面规则），只用于推荐牌阵，不做任何判断性输出。 */
const QUESTION_CATEGORIES: Array<{ key: string; re: RegExp }> = [
  { key: 'love', re: /感情|恋爱|爱情|分手|复合|暗恋|表白|结婚|婚姻|伴侣|对象|喜欢我|暧昧|前任|桃花|脱单|相亲|异地恋|夫妻|男朋友|女朋友|爱人|关系/i },
  { key: 'decision', re: /选择|决定|要不要|该不该|还是|抉择|纠结|犹豫|去还是|留还是|买不买|做不做/i },
  { key: 'career', re: /工作|事业|职业|面试|升职|晋升|跳槽|辞职|创业|项目|同事|领导|老板|offer|转行|职场|绩效|实习/i },
  { key: 'wealth', re: /财|钱|投资|理财|收入|薪资|工资|债务|负债|生意|赚|亏损|股票|基金/i },
  { key: 'study', re: /考试|学业|论文|申校|考研|考公|高考|留学|面试官|复习|成绩|录取/i },
  { key: 'health', re: /健康|身体|疾病|手术|康复|体检|失眠|疲劳|痊愈/i },
  { key: 'daily', re: /今天|今日|日运|每日|最近运势|近期运势|今天运势/i },
];
export function classifyTarotQuestion(q: string): string {
  const text = String(q || '');
  for (const c of QUESTION_CATEGORIES) if (c.re.test(text)) return c.key;
  return 'general';
}
/** 按问题推荐牌阵；返回理由供界面展示，用户随时可改选。 */
export function recommendTarotSpread(question: string): { spread: TarotSpread; reason: string; category: string } {
  const category = classifyTarotQuestion(question);
  const by = TAROT_SPREADS_BY_ID;
  switch (category) {
    case 'love': return { spread: by.relationship, reason: '问题关乎一段连结——关系牌阵能同时照见你、对方，以及这段连结本身。', category };
    case 'decision': return { spread: by.celtic, reason: '这是一个值得郑重对待的抉择——凯尔特十字会在决定之前把经纬摊开。', category };
    case 'career': case 'wealth': case 'study': return { spread: by.horseshoe, reason: '现实层面的经营——马蹄铁阵从过去到结果逐层展开。', category };
    case 'health': return { spread: by.horseshoe, reason: '身心的问题宜细看现状、隐匿因素与建议。塔罗只是心灵层面的参照，不能替代医疗诊断。', category };
    case 'daily': return { spread: by.single, reason: '日常一问，一张牌最清澈。', category };
    default: return { spread: by.three, reason: '时间之流三牌足以勾勒来路与去向。', category };
  }
}

/** 32 字节随机种子（十六进制 64 位字符）；浏览器与 Node 20+ 都有 globalThis.crypto。 */
export function newTarotSeed(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
// FNV-1a 把任意种子字符串折成 4 个 32 位状态，再用 sfc32 产生均匀随机数：纯整数运算，各平台结果一致。
function seedState(seed: string): [number, number, number, number] {
  const out: number[] = [];
  for (let k = 0; k < 4; k++) {
    let h = 0x811c9dc5 ^ (k * 0x9e3779b9);
    for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    out.push(h >>> 0);
  }
  return out as [number, number, number, number];
}
function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); d = (d + 1) | 0; t = (t + d) | 0; c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}
/** 洗好整副牌，卡背位置与正逆位在本次选牌期间固定。 */
export function shuffledTarotCards(seed: string): TarotDrawnCard[] {
  const rnd = sfc32(...seedState(String(seed)));
  for (let i = 0; i < 12; i++) rnd(); // 预热
  const ids = TAROT_DECK.map((c) => c.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  return ids.map((cardId) => ({ cardId, reversed: rnd() < 0.5 }));
}
/** 旧自动抽牌保持同一种子的原顺序与正逆位；历史原件不会被重抽。 */
export function drawTarotCards(spreadId: string, seed: string): TarotDrawnCard[] {
  const spread = TAROT_SPREADS_BY_ID[spreadId];
  if (!spread) throw new Error(`unknown spread ${spreadId}`);
  return shuffledTarotCards(seed).slice(0, spread.count);
}
/** 按用户点击的卡背位置和顺序取牌，绝不以默认前N张代替用户选择。 */
export function selectTarotCards(spreadId: string, seed: string, positions: readonly number[]): TarotDrawnCard[] {
  const spread = TAROT_SPREADS_BY_ID[spreadId];
  if (!spread) throw new Error(`unknown spread ${spreadId}`);
  if (positions.length !== spread.count || new Set(positions).size !== positions.length
    || positions.some((position) => !Number.isInteger(position) || position < 0 || position >= TAROT_DECK.length)) {
    throw new Error('请按牌阵张数选择不同的牌');
  }
  const deck = shuffledTarotCards(seed);
  return positions.map((position) => ({ ...deck[position] }));
}

export interface TarotReadingLike { question: string; spreadId: string; cards: TarotDrawnCard[]; createdAt?: string | number }
const BRIEF_MAX_CHARS = 4200;
/** 给角色的解读材料：事实陈述 + 温和边界，非 JSON、有界；调用方负责沿现有管线送达，不新增模型路径。 */
export function buildTarotReadingBrief(reading: TarotReadingLike, opts?: { askerName?: string; group?: boolean }): string {
  const spread = TAROT_SPREADS_BY_ID[reading.spreadId];
  const who = opts?.askerName ? `${opts.askerName}` : '对方';
  const lines: string[] = [];
  lines.push(`（${who}刚在塔罗板块抽了一次牌，想听你的解读。这是真实抽到的牌，不是你编的：`);
  lines.push(`问题：${String(reading.question || '').trim().slice(0, 200) || '（没有写具体问题，就当作此刻的一般指引）'}`);
  lines.push(`牌阵：${spread ? `${spread.zh}（${spread.en}，${spread.count} 张）——${spread.desc}` : reading.spreadId}`);
  reading.cards.forEach((c, i) => {
    const card = TAROT_CARDS_BY_ID[c.cardId];
    const slot = spread?.slots[i];
    if (!card) { lines.push(`${i + 1}. ${slot?.label || `第${i + 1}张`}：（未知牌 ${c.cardId}）`); return; }
    const pos = slot ? `${slot.label}（${slot.hint}）` : `第${i + 1}张`;
    const orient = c.reversed ? '逆位' : '正位';
    lines.push(`${i + 1}. ${pos}：${card.zh} ${card.en}·${orient}。关键词：${c.reversed ? card.keywordsRev : card.keywordsUp}。传统牌义：${c.reversed ? card.rev : card.up}`);
  });
  lines.push(opts?.group
    ? '请用你自己的方式把这副牌读给大家听：先看整体的气，再逐张/逐位说，最后给一个贴着问题的落点。牌义只是参照，重点是你的理解和对ta处境的体贴；不要念说明书，也不要把结论说成注定。涉及健康、财务、法律的事要提醒以现实判断和专业意见为准。）'
    : '请用你自己的方式读这副牌给ta听：先说整体的气，再逐张/逐位说，最后给一个贴着ta问题的落点。牌义只是参照，重点是你的理解和对ta的体贴；不要念说明书，也不要把结论说成注定。涉及健康、财务、法律的事要提醒以现实判断和专业意见为准。别提"板块""系统"这类词，就像你们面对面摊开牌一样聊。）');
  const text = lines.join('\n');
  return text.length > BRIEF_MAX_CHARS ? `${text.slice(0, BRIEF_MAX_CHARS - 1)}…` : text;
}

/** 牌面短描述（界面用）。 */
export function tarotCardTitle(c: TarotDrawnCard): string {
  const card = TAROT_CARDS_BY_ID[c.cardId];
  return card ? `${card.zh}${c.reversed ? '（逆位）' : ''}` : c.cardId;
}
