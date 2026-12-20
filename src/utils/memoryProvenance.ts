/**
 * 记忆正文与“它从哪来、是谁说的”分开处理。
 *
 * 老数据大多没有独立 actor_role；这里宁可保守写“说话人未标明”，也绝不把未知内容
 * 猜成 ta 的原话。标签只描述来源，不改正文，也不是让任何人照固定话术扮演。
 */
export type MemoryProvenanceKind =
  | 'user_quote'
  | 'assistant_quote'
  | 'shared_experience'
  | 'assistant_experience'
  | 'board_record'
  | 'manual_record'
  | 'conversation_digest'
  | 'unknown';

export interface MemoryProvenanceInput {
  content?: unknown;
  actorRole?: unknown;
  sourceId?: unknown;
  sourceRef?: unknown;
  sourceKind?: unknown;
  category?: unknown;
  derivedKind?: unknown;
}

const PROVENANCE_LABEL_TOKEN_RE = /〔(?:ta当时说|我当时说|共同经历|我的跨板块经历|板块记录|手动记忆|对话整理|旧记·说话人未标明)〕/;
const USER_QUOTE_RE = /^(?:ta明确说|ta说|对方明确说|对方说|用户明确说|用户说)\s*[:：]/i;
const ASSISTANT_QUOTE_RE = /^(?:我说|我答应|我承诺|我提议|我当时说)\s*[:：]/;
const BOARD_LABEL_RE = /^\s*\[(?:日记|心情|碎碎念|纪念日|待办|心愿|点歌|梦境|问答|共读|读书笔记|加密手记|零花钱|专注|时光胶囊|盲诗|论坛|牵挂)\]/;
const DATE_LABEL_RE = /^\s*\[(?:今天|昨天|前天|\d+天前|两周前左右|\d{1,4}年|\d{1,2}月|\d{4}[-/])[^]]*]\s*/;

const ASSISTANT_EXPERIENCE_KINDS = new Set([
  'roam', 'diary', 'forum', 'workbench', 'auto_wake', 'pet', 'phone', 'world',
  'game', 'fishing', 'farming', 'plan', 'mood', 'feature',
]);

const GROUP_KINDS = new Set(['group_chat', 'group_message', 'shared_experience']);
const CHAT_KINDS = new Set(['chat', 'chat_message']);

function clean(value: unknown): string {
  return String(value || '').trim();
}

export function memoryProvenanceKind(input: MemoryProvenanceInput): MemoryProvenanceKind {
  const raw = clean(input.content);
  if (PROVENANCE_LABEL_TOKEN_RE.test(raw)) {
    if (raw.includes('〔ta当时说〕')) return 'user_quote';
    if (raw.includes('〔我当时说〕')) return 'assistant_quote';
    if (raw.includes('〔共同经历〕')) return 'shared_experience';
    if (raw.includes('〔我的跨板块经历〕')) return 'assistant_experience';
    if (raw.includes('〔板块记录〕')) return 'board_record';
    if (raw.includes('〔手动记忆〕')) return 'manual_record';
    if (raw.includes('〔对话整理〕')) return 'conversation_digest';
    return 'unknown';
  }

  const actor = clean(input.actorRole).toLowerCase();
  const sourceId = clean(input.sourceId || input.sourceRef);
  const sourceKind = clean(input.sourceKind).toLowerCase();
  const category = clean(input.category);
  const derivedKind = clean(input.derivedKind).toLowerCase();
  const body = raw.replace(DATE_LABEL_RE, '').trim();

  // 明确的说话人证据优先于来源大类。
  if (actor === 'user' || USER_QUOTE_RE.test(body)) return 'user_quote';
  if (actor === 'assistant' || ASSISTANT_QUOTE_RE.test(body)) return 'assistant_quote';
  if (actor === 'shared' || GROUP_KINDS.has(sourceKind) || /^distill-room:/.test(sourceId)) return 'shared_experience';

  // 板块内容是事实记录，不等于任何人的逐字原话。
  if (sourceId.startsWith('board:') || sourceKind === 'board' || BOARD_LABEL_RE.test(raw)) return 'board_record';
  if (sourceId === 'manual' || derivedKind === 'manual') return 'manual_record';

  // 对话蒸馏/当轮速记是“整理后的记忆”，不能再冒充 ta 原话。
  if (/^(?:distill|turngate):/.test(sourceId) || CHAT_KINDS.has(sourceKind)
    || category === '对话' || category === '群聊') return 'conversation_digest';

  if (ASSISTANT_EXPERIENCE_KINDS.has(sourceKind)
    || /^(?:roam|coc|game|fishing|farming|auto-wake|forum|workbench):/.test(sourceId)
    || /^companion_(?:explore|game|diary|felt|daily_plan)/.test(category)) return 'assistant_experience';

  return 'unknown';
}

export function memoryProvenanceLabel(input: MemoryProvenanceInput): string {
  switch (memoryProvenanceKind(input)) {
    case 'user_quote': return '〔ta当时说〕';
    case 'assistant_quote': return '〔我当时说〕';
    case 'shared_experience': return '〔共同经历〕';
    case 'assistant_experience': return '〔我的跨板块经历〕';
    case 'board_record': return '〔板块记录〕';
    case 'manual_record': return '〔手动记忆〕';
    case 'conversation_digest': return '〔对话整理〕';
    default: return '〔旧记·说话人未标明〕';
  }
}

export function formatMemoryWithProvenance(content: string, input: Omit<MemoryProvenanceInput, 'content'> = {}): string {
  const body = String(content || '').trim();
  if (!body || PROVENANCE_LABEL_TOKEN_RE.test(body)) return body;
  return `${memoryProvenanceLabel({ ...input, content: body })} ${body}`;
}

export function hasMemoryProvenanceLabel(content: string): boolean {
  return PROVENANCE_LABEL_TOKEN_RE.test(String(content || '').trim());
}
