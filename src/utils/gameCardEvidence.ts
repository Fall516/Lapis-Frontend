import type { MemoryEventInput } from './memoryV2.ts';
import { buildExactGameTurnOriginal, gameEvidenceFramePayload, gameEvidencePartSourceRef, splitExactGameTurnOriginal } from './gameEvidenceOriginal.ts';

export interface GameCardEvidenceEntry {
  role: 'kp' | 'you' | 'char';
  text: string;
  aiId?: string;
  name?: string;
}

interface GameCardTurnEvidenceInput {
  cardId: string;
  cardName: string;
  sessionKey: string;
  turn: number;
  playerName: string;
  participantAiIds: string[];
  entries: GameCardEvidenceEntry[];
  eventAt?: number;
}

const compact = (value: string, max: number) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * 一局视觉小说每完成一轮，只机械保存一份有界原件，不调用任何模型。
 * summary 给普通“最近玩了什么”连续性；payload.original_text 给明确问定义／原话时的按需点查。
 */
export function buildGameCardTurnEvidenceRows(input: GameCardTurnEvidenceInput): MemoryEventInput[] {
  const ids = [...new Set((input.participantAiIds || []).filter(Boolean))];
  if (!ids.length || !input.cardId || !input.sessionKey || input.turn < 1) return [];
  const entries = (input.entries || []).filter((entry) => String(entry.text || '').trim())
    .map((entry, index) => ({ entry, index }));
  const exactOriginal = buildExactGameTurnOriginal({
    game: 'gamecard', card_id: input.cardId, card_name: input.cardName || input.cardId,
    session_key: input.sessionKey, turn: Math.floor(input.turn), participant_ai_ids: ids,
  }, entries.map(({ entry }) => entry));
  const originalParts = splitExactGameTurnOriginal(exactOriginal);
  if (!originalParts.length) return [];
  const playerEntries = entries.filter(({ entry }) => entry.role === 'you').slice(-2);
  const companionEntries = entries.filter(({ entry }) => entry.role === 'char').slice(-6);
  const kpEntries = entries.filter(({ entry }) => entry.role === 'kp');
  const selectedKp = kpEntries.length > 1 ? [kpEntries[0], kpEntries[kpEntries.length - 1]] : kpEntries;
  // 分槽预算后再拼，保证长开场/多同行也不会把最关键的末段剧情从4800字尾部裁掉。
  const lastKpIndex = selectedKp[selectedKp.length - 1]?.index;
  const lines = [...playerEntries, ...companionEntries, ...selectedKp]
    .sort((a, b) => a.index - b.index)
    .map(({ entry, index }) => entry.role === 'you'
      ? `${input.playerName || 'ta'}：${String(entry.text).trim().slice(0, 700)}`
      : entry.role === 'char'
        ? `${entry.name || '同行者'}：${String(entry.text).trim().slice(0, 280)}`
        : `剧情${selectedKp.length > 1 ? (index === lastKpIndex ? '（末段）' : '（前段）') : ''}：${String(entry.text).trim().slice(0, index === lastKpIndex ? 1500 : 650)}`);
  if (!lines.length) return [];
  const userLine = lines.find((line) => line.startsWith(`${input.playerName || 'ta'}：`)) || '';
  const kpLine = [...lines].reverse().find((line) => line.startsWith('剧情')) || '';
  const companionLines = lines.filter((line) => line !== userLine && !line.startsWith('剧情'));
  const summary = [
    `剧情卡「${input.cardName || input.cardId}」第${input.turn}轮`,
    compact(userLine, 220),
    compact(companionLines.join('；'), 260),
    compact(kpLine, 320),
  ].filter(Boolean).join('；').slice(0, 1000);
  const at = Number.isFinite(input.eventAt) ? Number(input.eventAt) : Date.now();
  const baseSourceRef = `gamecard:${input.cardId}:${input.sessionKey}:turn:${Math.floor(input.turn)}`;
  return ids.flatMap((aiId) => originalParts.map((originalText, partIndex) => ({
    ai_id: aiId,
    event_type: 'game',
    event_at: new Date(at).toISOString(),
    source_kind: 'gamecard_turn',
    source_ref: gameEvidencePartSourceRef(baseSourceRef, partIndex),
    room_id: null,
    actor_role: 'shared',
    summary,
    importance: 3,
    eligible_for_memory: false,
    payload: {
      game: 'gamecard',
      card_id: input.cardId,
      card_name: input.cardName,
      session_key: input.sessionKey,
      turn: Math.floor(input.turn),
      participant_ai_ids: ids,
      ...gameEvidenceFramePayload(baseSourceRef, exactOriginal, originalText, partIndex, originalParts.length),
    },
  })));
}
