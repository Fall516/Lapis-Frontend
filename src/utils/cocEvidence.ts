import type { MemoryEventInput } from './memoryV2.ts';
import { buildExactGameTurnOriginal, gameEvidenceFramePayload, gameEvidencePartSourceRef, splitExactGameTurnOriginal } from './gameEvidenceOriginal.ts';

export interface CocEvidenceEntry {
  role: 'kp' | 'you' | 'dice' | 'mate' | 'handout';
  text: string;
  aiId?: string;
  name?: string;
}

interface CocTurnEvidenceInput {
  scenarioId: string;
  scenarioTitle: string;
  sessionKey: string;
  turn: number;
  playerName: string;
  participantAiIds: string[];
  entries: CocEvidenceEntry[];
  eventAt?: number;
}

const compact = (value: string, max: number) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

/** COC 每轮有界原件账：零模型、幂等，不直接进入普通聊天动态尾。 */
export function buildCocTurnEvidenceRows(input: CocTurnEvidenceInput): MemoryEventInput[] {
  const ids = [...new Set((input.participantAiIds || []).filter(Boolean))];
  const turn = Math.max(0, Math.floor(Number(input.turn) || 0));
  if (!ids.length || !input.scenarioId || !input.sessionKey) return [];

  const entries = (input.entries || []).filter((entry) => String(entry.text || '').trim())
    .map((entry, index) => ({ entry, index }));
  const title = input.scenarioTitle || input.scenarioId;
  const exactOriginal = buildExactGameTurnOriginal({
    game: 'coc', scenario_id: input.scenarioId, scenario_title: title,
    session_key: input.sessionKey, turn, participant_ai_ids: ids,
  }, entries.map(({ entry }) => entry));
  const originalParts = splitExactGameTurnOriginal(exactOriginal);
  if (!originalParts.length) return [];
  const playerEntries = entries.filter(({ entry }) => entry.role === 'you').slice(-2);
  const diceEntries = entries.filter(({ entry }) => entry.role === 'dice').slice(-4);
  const mateEntries = entries.filter(({ entry }) => entry.role === 'mate').slice(-6);
  const handoutEntries = entries.filter(({ entry }) => entry.role === 'handout').slice(-2);
  const kpEntries = entries.filter(({ entry }) => entry.role === 'kp');
  const selectedKp = kpEntries.length > 1 ? [kpEntries[0], kpEntries[kpEntries.length - 1]] : kpEntries;
  // 分槽预算把“玩家/骰子/同行/末KP/最新讲义”都留住，禁止整串slice把回合结论和原讲义裁掉。
  const lastKpIndex = selectedKp[selectedKp.length - 1]?.index;
  const lines = [...playerEntries, ...diceEntries, ...mateEntries, ...selectedKp, ...handoutEntries]
    .sort((a, b) => a.index - b.index)
    .map(({ entry, index }) => entry.role === 'you' ? `${input.playerName || 'ta'}：${String(entry.text).trim().slice(0, 520)}`
      : entry.role === 'dice' ? `骰子：${String(entry.text).trim().slice(0, 260)}`
        : entry.role === 'mate' ? `${entry.name || '同行调查员'}：${String(entry.text).trim().slice(0, 260)}`
          : entry.role === 'handout' ? `讲义${entry.name ? `《${entry.name}》` : ''}：${String(entry.text).trim().slice(0, 520)}`
            : `KP${selectedKp.length > 1 ? (index === lastKpIndex ? '（末段）' : '（前段）') : ''}：${String(entry.text).trim().slice(0, index === lastKpIndex ? 1100 : 480)}`);
  if (!lines.length) return [];

  const playerLine = lines.find((line) => line.startsWith(`${input.playerName || 'ta'}：`)) || '';
  const mateLines = lines.filter((line) => !line.startsWith('KP') && !line.startsWith('骰子：') && !line.startsWith('讲义') && line !== playerLine);
  const kpLine = [...lines].reverse().find((line) => line.startsWith('KP')) || '';
  const handoutLine = [...lines].reverse().find((line) => line.startsWith('讲义')) || '';
  const summary = [
    `COC「${title}」${turn === 0 ? '开场' : `第${turn}轮`}`,
    compact(playerLine, 220),
    compact(mateLines.join('；'), 280),
    compact(kpLine, 320),
    compact(handoutLine, 180),
  ].filter(Boolean).join('；').slice(0, 1000);
  const at = Number.isFinite(input.eventAt) ? Number(input.eventAt) : Date.now();
  const baseSourceRef = `coc:${input.scenarioId}:${input.sessionKey}:turn:${turn}`;
  return ids.flatMap((aiId) => originalParts.map((originalText, partIndex) => ({
    ai_id: aiId,
    event_type: 'game',
    event_at: new Date(at).toISOString(),
    source_kind: 'coc_turn',
    source_ref: gameEvidencePartSourceRef(baseSourceRef, partIndex),
    room_id: null,
    actor_role: 'shared',
    summary,
    importance: 3,
    eligible_for_memory: false,
    payload: {
      game: 'coc',
      scenario_id: input.scenarioId,
      scenario_title: title,
      session_key: input.sessionKey,
      turn,
      participant_ai_ids: ids,
      ...gameEvidenceFramePayload(baseSourceRef, exactOriginal, originalText, partIndex, originalParts.length),
    },
  })));
}
