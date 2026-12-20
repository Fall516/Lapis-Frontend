// 新写成分表：只把已读到的报告换成卡片视图；不估算缺项，字数与 token 不相加。
import type { RecentReplyReport, ReplyChannel, ReplyComposition } from './recentReplyComposition';

export type NewWritePartKey = 'raw' | 'memory' | 'sticker' | 'smartHome' | 'worldbook' | 'persona' | 'handbook'
  | 'continuity' | 'rules' | 'state' | 'other';
export interface NewWritePart { key: NewWritePartKey; label: string; color: string; chars: number; percent: number }
export type Presence = { kind: 'carried'; chars: number } | { kind: 'none' } | { kind: 'unknown' };
export interface NewWriteCard {
  key: string; channel: ReplyChannel; at: number;
  newWrite: number | null; newWriteNote: string | null;
  noDetail: string | null; partial: boolean; legacy: boolean;
  parts: NewWritePart[]; splitTotal: number;
  fixed: { total: number; parts: NewWritePart[] } | null;
  sticker: Presence; smartHome: Presence; memory: Presence;
}
export interface NewWriteTable {
  sampleSize: number; cards: NewWriteCard[];
  averageNewWrite: number | null; newWriteCoverage: number;
  /** 最大头只用分类完整的条计算；basis 是参与计算的条数，partialSplit 是有分类但不完整、被排除的条数。 */
  biggest: { label: string; percent: number } | null; biggestBasis: number; partialSplit: number;
}

export const NEW_WRITE_PARTS: Record<NewWritePartKey, { label: string; color: string }> = {
  raw: { label: '你的原话', color: 'bg-sky' },
  memory: { label: '相关记忆', color: 'bg-lavender' },
  sticker: { label: '表情菜单', color: 'bg-amber' },
  smartHome: { label: '智能家居', color: 'bg-mint' },
  worldbook: { label: '世界书', color: 'bg-sage' },
  persona: { label: '角色设定/人格', color: 'bg-maple' },
  handbook: { label: '情感手册', color: 'bg-rose-warm' },
  continuity: { label: '连续性事实', color: 'bg-peach' },
  rules: { label: '规则/提示行', color: 'bg-rust' },
  state: { label: '状态', color: 'bg-autumn' },
  other: { label: '其它/未拆分', color: 'bg-warm-gray' },
};
const order = Object.keys(NEW_WRITE_PARTS) as NewWritePartKey[];

const recordedGroups: Record<string, NewWritePartKey> = {
  相关记忆: 'memory', 世界书: 'worldbook', 人格辅助: 'persona', 连续性事实: 'continuity', 表情包目录: 'sticker',
  智能家居: 'smartHome', '技艺／能力说明': 'other', 角色设定: 'persona', 规则: 'rules', 状态: 'state',
  活动: 'other', 链接: 'other', 其他: 'other', 分隔符: 'other',
};
const legacyGroups: Record<string, [NewWritePartKey, string?]> = {
  用户原话: ['raw'], 相关记忆: ['memory'], 世界书: ['worldbook'], '人格辅助（动态）': ['persona'],
  连续性事实: ['continuity'], '状态合计（含家居）': ['state', '状态（含智能家居，没拆开）'],
  '规则合计（含表情目录）': ['rules', '规则/提示行（含表情菜单，没拆开）'], '其他尾部 / 分隔符 / 未细分': ['other'],
};

// 情感手册（主动亲近、脆弱的心）在账本里记在「角色设定」分类下，各有自己的逐件明细。这里只按明细把它从角色设定里单列出来，
// 不改任何合计；没记明细、或明细比角色设定的字数还大（对不上账）时不拆。
const HANDBOOK_PIECES = new Set(['proactive-closeness', 'fragile-heart']);
const ROLE_LABEL = '角色设定';

const round1 = (value: number) => Math.round(value * 10) / 10;

function buildParts(entries: Array<[NewWritePartKey, number | null, string?]>) {
  const chars = new Map<NewWritePartKey, number>();
  const labels = new Map<NewWritePartKey, string>();
  for (const [key, value, label] of entries) {
    if (value == null) continue;
    chars.set(key, (chars.get(key) ?? 0) + value);
    if (label) labels.set(key, label);
  }
  const total = [...chars.values()].reduce((sum, value) => sum + value, 0);
  const parts = order.filter(key => (chars.get(key) ?? 0) > 0).map(key => ({
    key, label: labels.get(key) ?? NEW_WRITE_PARTS[key].label, color: NEW_WRITE_PARTS[key].color,
    chars: chars.get(key)!, percent: round1(chars.get(key)! / total * 100),
  }));
  return { parts, total, known: chars.size > 0 };
}

function presence(values: Array<number | null>, confirmable: boolean): Presence {
  const known = values.filter((value): value is number => value !== null);
  const chars = known.reduce((sum, value) => sum + value, 0);
  if (chars > 0) return { kind: 'carried', chars };
  return confirmable ? { kind: 'none' } : { kind: 'unknown' };
}

function card(row: ReplyComposition): NewWriteCard {
  const write = row.channel === 'claude' ? row.tokens.find(item => item.label === '缓存新写')?.value ?? null : null;
  const base = {
    key: row.key, channel: row.channel, at: row.at, newWrite: write,
    newWriteNote: row.channel !== 'claude' ? '该通道账本不记新写'
      : write != null && !row.tokensComplete ? '用量回执未确认完整' : null,
  };
  const composition = row.composition;
  if (composition) {
    const dynamic = (key: NewWritePartKey) => composition.dynamic.items
      .filter(item => recordedGroups[item.label] === key).map(item => item.value);
    const temp = buildParts([['raw', composition.rawUserChars],
      ...composition.dynamic.items.map(item => [recordedGroups[item.label] ?? 'other', item.value] as [NewWritePartKey, number | null])]);
    const handbook = composition.system.pieces
      .filter(piece => piece.category === 'role' && HANDBOOK_PIECES.has(piece.id))
      .reduce((sum, piece) => sum + piece.chars, 0);
    const system = buildParts(composition.system.items.flatMap((item): Array<[NewWritePartKey, number | null]> => {
      const key = recordedGroups[item.label] ?? 'other';
      return item.label === ROLE_LABEL && item.value !== null && handbook > 0 && handbook <= item.value
        ? [[key, item.value - handbook], ['handbook', handbook]] : [[key, item.value]];
    }));
    // 层不完整时，记下的 0 之外还有没归类的字，不能当作「没带」的证据。
    const only = (key: NewWritePartKey) => {
      const values = dynamic(key);
      return presence(values, composition.dynamic.complete && values.length > 0 && values.every(value => value !== null));
    };
    return {
      ...base, noDetail: temp.known ? null : '这条没记录明细', legacy: false,
      partial: !composition.dynamic.complete || composition.rawUserChars === null,
      parts: temp.parts, splitTotal: temp.total,
      fixed: composition.system.total != null ? { total: composition.system.total, parts: system.parts } : null,
      sticker: only('sticker'), smartHome: only('smartHome'), memory: only('memory'),
    };
  }
  const memoryChars = row.characters.find(item => item.label === '相关记忆')?.value ?? null;
  const memory = presence([memoryChars], false);
  if (row.channel !== 'claude') {
    return { ...base, noDetail: '该通道没保存分类明细', legacy: true, partial: false, parts: [], splitTotal: 0,
      fixed: null, sticker: { kind: 'unknown' }, smartHome: { kind: 'unknown' }, memory };
  }
  const temp = buildParts(row.characters.map(item => {
    const [key, label] = legacyGroups[item.label] ?? ['other'];
    return [key, item.value, label] as [NewWritePartKey, number | null, string?];
  }));
  return {
    ...base, noDetail: temp.known ? null : '这条没记录明细', legacy: true,
    partial: row.characters.some(item => item.value === null), parts: temp.parts, splitTotal: temp.total,
    fixed: null, sticker: { kind: 'unknown' }, smartHome: { kind: 'unknown' }, memory,
  };
}

export function newWriteTable(report: RecentReplyReport): NewWriteTable {
  const cards = report.rows.map(card);
  const writes = cards.map(item => item.newWrite).filter((value): value is number => value !== null);
  const split = cards.filter(item => item.parts.length > 0);
  const complete = split.filter(item => !item.partial);
  const totals = new Map<NewWritePartKey, { label: string; chars: number }>();
  for (const item of complete) for (const part of item.parts) {
    const entry = totals.get(part.key) ?? { label: NEW_WRITE_PARTS[part.key].label, chars: 0 };
    entry.chars += part.chars;
    totals.set(part.key, entry);
  }
  const all = [...totals.values()].reduce((sum, entry) => sum + entry.chars, 0);
  const top = [...totals.values()].reduce<{ label: string; chars: number } | null>(
    (best, entry) => !best || entry.chars > best.chars ? entry : best, null);
  return {
    sampleSize: cards.length, cards, newWriteCoverage: writes.length,
    averageNewWrite: writes.length ? Math.round(writes.reduce((sum, value) => sum + value, 0) / writes.length) : null,
    biggest: top && all > 0 ? { label: top.label, percent: round1(top.chars / all * 100) } : null,
    biggestBasis: complete.length, partialSplit: split.length - complete.length,
  };
}

const format = new Intl.NumberFormat('zh-CN');

export function presenceText(name: string, value: Presence) {
  if (value.kind === 'carried') return `${name}：本条带了 ${format.format(value.chars)} 字`;
  return value.kind === 'none' ? `${name}：本条没带` : `${name}：这条没记录明细`;
}

export function newWriteHeadline(table: NewWriteTable) {
  if (!table.sampleSize) return '';
  const n = table.sampleSize;
  const write = table.averageNewWrite == null ? `最近${n}条都没记录新写`
    : `最近${n}条平均新写 ${format.format(table.averageNewWrite)} token`
      + (table.newWriteCoverage < n ? `（${table.newWriteCoverage}条有记录）` : '');
  const basis = table.biggestBasis < n ? `，只算${table.biggestBasis}条完整记录` : '';
  const top = table.biggest ? `临时带上的内容里最大头是「${table.biggest.label}」，约 ${table.biggest.percent}%（按字数${basis}）`
    : table.partialSplit > 0 ? '这几条分类记录都不完整，暂不算最大头' : '这几条都没记录分类明细';
  return `${write}；${top}`;
}
