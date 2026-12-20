import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { guardedLocalStorageAdapter } from '../utils/storageFailure.ts';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { playerName, gameMilestone, gameEchoLine } from '../utils/gameMilestone';
import { fetchGameEchoes, fetchGameRoleMemoryContexts } from '../utils/memoryService';
import { buildCardSystemStable, buildCardTurnTail, applyCardMacros, cardMacroContext, CARD_PRESET_MAX_CHARS, type GameCard } from '../utils/tavernCard';
import { readGameAssistantVariables, writeGameAssistantVariables } from '../utils/gameAssistant';
import { readTavernGlobalVars, writeTavernGlobalVars } from '../utils/tavernMacros';
import { slimCastMeta, slimLogAvatars, rehydrateAvatarById } from '../utils/gameSnapshotSlim';
import { takeTranscriptWindow, isStatefulGameConn, renderGameTranscript } from '../utils/gameTranscriptWindow';
import { migrateLegacy, saveSlot, loadSlot, clearSlot, listSlots, pruneOrphanSlots, type SlotStore } from '../utils/gameCardSaveSlots';
import { gameCardKpMaxTokens, gameCardKpPresetMaxTokens, gameCardKpTimeoutMs } from '../utils/gameCardKp';
import { ensurePendingGameActivityCheckpoint, fetchExplicitGameSessionEvidence, recordCheckpointedGameActivityEvents, stageCheckpointedGameActivityEvents, type MemoryEventInput } from '../utils/memoryV2';
import { explicitGameEvidenceQueryIsRelevant } from '../utils/gameEvidenceRecall';
import { buildGameCardTurnEvidenceRows } from '../utils/gameCardEvidence';
import { packColdContinuationBlocks } from '../utils/recentConversationContinuity';

// 游戏卡（酒馆卡）· 卡库 + 对局。
// 卡库：导入的卡持久化在 localStorage（封面已压缩、不存原图，一张卡几十KB量级）。
// 对局：玩家(用户本人)对话游戏卡，KP=这张卡自己保存的自定义连接（与系统AI、角色通道均无关）。
// 走 /api/relay-complete 一次性补全，带窗口化历史；开场白是卡自带的（零 token）。
// 卡自带正则只用于**显示层**渲染（如状态栏 HTML），发给模型的永远是原始文本——和酒馆行为一致。
// 一一五一批·缓存纪律（缓存文档①）：KP 的 system 用 buildCardSystemStable（预设+卡定义+constant常驻
// 世界书，同一局逐字不变）；关键词触发条目与 postHistory 走 buildCardTurnTail 挂本轮 user 末尾。
// 每局一把 conversationKey——重型卡提示词在订阅桥接只整付一次，后续轮 resume 只发新消息；
// 中转站按稳定前缀吃自动前缀缓存。三通道都省，行为语义与酒馆一致（常驻进稳定层、触发进动态尾）。

export interface Conn { baseUrl: string; apiKey: string; model: string }

// ── 卡库 ──
interface CardLibState {
  cards: GameCard[];
  kpConnectionIds: Record<string, string>; // 每张卡各记一条自定义 KP 连接
  addCard: (c: Omit<GameCard, 'id' | 'importedAt'>) => string;
  removeCard: (id: string) => void;
  setKpConnectionId: (cardId: string, connectionId: string) => void;
  updateCard: (cardId: string, patch: Partial<GameCard>) => void; // 一〇二七批·卡联网开关等卡级设置
}

export const useGameCards = create<CardLibState>()(
  persist(
    (set) => ({
      cards: [],
      kpConnectionIds: {},
      addCard: (c) => {
        const id = `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        set((s) => ({ cards: [{ ...c, id, importedAt: Date.now() }, ...s.cards] }));
        return id;
      },
      removeCard: (id) => set((s) => {
        const kpConnectionIds = { ...s.kpConnectionIds };
        delete kpConnectionIds[id];
        return { cards: s.cards.filter((x) => x.id !== id), kpConnectionIds };
      }),
      setKpConnectionId: (cardId, connectionId) => set((s) => ({
        kpConnectionIds: { ...s.kpConnectionIds, [cardId]: connectionId },
      })),
      updateCard: (cardId, patch) => set((s) => ({
        cards: s.cards.map((c) => (c.id === cardId ? { ...c, ...patch } : c)),
      })),
    }),
    {
      name: 'fall-gamecards',
      version: 1,
      // 三八五〇批：卡库一张几十KB、最容易在配额紧张时写不进（导入的卡"用着用着消失"）。
      // zustand 默认 storage 静默吞错，换带配额回收+确认级上报的适配器，失败有横幅有遥测。
      storage: createJSONStorage(() => guardedLocalStorageAdapter('游戏卡库')),
    },
  ),
);

// ── 对局 ──
// 同行角色：和用户一起进卡里玩的自家角色（卡的剧情由 KP 通道推进；角色的反应走各自通道，像平行时空跑团）。
export interface CardChar { aiId: string; name: string; color?: string; avatar?: string; persona?: string; chatContext?: string; conversationKey?: string; conn?: Conn | null }
export interface CpLogEntry {
  id: number; role: 'kp' | 'you' | 'char'; text: string; loading?: boolean;
  aiId?: string; name?: string; color?: string; avatar?: string;
}

/**
 * 一〇二六批：开局预设包。老调用仍可直接传纯字符串（=只有稳定半）。
 * stable=稳定半文本（原 presetText 语义）；depthText=预设@depth段原文（开局算好、整局冻结，
 * 每轮经 buildCardTurnTail 的 dynamic 口径宏展开后贴到 user 尾最末）；maxTokens=预设
 * openai_max_tokens 原值（KP 输出上限候选，正整数才生效，见 gameCardKpPresetMaxTokens）。
 * begin 第三参既有字面锁（1152批锚定 begin:(card,conn,presetText,greetIdx,cast)），
 * 新字段经这个 union 进，不动签名。
 */
export interface CardPresetPack { stable: string; depthText?: string; maxTokens?: unknown }

interface CpState {
  phase: 'idle' | 'playing';
  card: GameCard | null;
  conn: Conn | null;
  presetText: string;      // 可选预设总纲（开局时拼好，整局不变）
  presetDepthText: string; // 一〇二六批：预设@depth段原文（开局冻结、进快照；每轮换 dynamic 口径贴 user 尾最末）
  presetMaxTokens: number; // 一〇二六批：预设 openai_max_tokens 数值（0/非正=没配，走通道旧默认）
  cast: CardChar[];        // 同行角色（可为空=单人玩卡）
  sessionKey: string;      // 一一五一批：每局一把会话钥匙(进存档)，订阅桥接按它续同一线程
  // 一一五二批：开局一次性回读的同行角色往局记忆(aiId→一行摘要)。begin 冻结、进存档、resume 原样还原，
  // 整局 cast system 字节稳定；不逐轮重查。卡主持KP无角色身份，不注入。
  echoes: Record<string, string>;
  // 六一二〇批：进入游戏前的正常聊天原话快照。每角色一份、整局冻结；长期记忆另按当轮话题走动态尾。
  chatContexts: Record<string, string>;
  log: CpLogEntry[];
  turns: number;
  thinking: boolean;
  err: string | null;
  // 本机 IDB 首次落盘失败时保留整轮原件；下一次行动必须先修复这批，不能跨轮保存污染快照。
  checkpointBlockedRows: MemoryEventInput[];

  begin: (card: GameCard, conn: Conn | null, presetText: string | CardPresetPack, greetIdx: number, cast: CardChar[]) => void;
  act: (text: string) => void;
  reset: () => void;
  resume: (cards: GameCard[], conn: Conn | null, cardId?: string) => boolean;
}

let _id = 1;
const nid = () => _id++;
let gameCardEvidenceWriteTail: Promise<boolean> = Promise.resolve(true);
function queueGameCardEvidence(rows: MemoryEventInput[], alreadyStaged = false): Promise<boolean> {
  const next = gameCardEvidenceWriteTail.catch(() => false).then(() => rows.length
    ? recordCheckpointedGameActivityEvents(rows, { alreadyStaged })
    : true);
  gameCardEvidenceWriteTail = next;
  return next;
}

// 一一五一批：补 conversationKey（一〇九〇批漫游同型病）——relay-complete 从九七批就转发给订阅桥接续会话；
// 不认 metadata 的中转站由 relay-complete 既有"去 metadata 重试"兜底，行为零变化。
async function relayOnce(conn: Conn, system: string, messages: { role: string; content: string }[], maxTokens: number, conversationKey?: string, timeoutMs = 65000, companionRoleId?: string, checkpointRows: MemoryEventInput[] = [], checkpointPermit = '', coldContinuation = '', deferRotation = false): Promise<{ text: string | null; err?: string; code?: string }> {
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, system, ...apiRelayEconomyFields(conn),
        purpose: companionRoleId ? 'game-card-companion' : 'game-background',
        ...(companionRoleId ? {
          roleId: companionRoleId, origin: 'game-card', trigger: 'user', rebuildCheckpoint: !deferRotation,
          coldContinuation,
          ...(checkpointPermit ? { rotationCheckpointPermit: checkpointPermit } : {}),
          ...(deferRotation ? { companionDeferRotation: true } : {}),
        } : {}),
        ...(conversationKey ? { conversationKey } : {}),
        ...(timeoutMs > 95000 && !companionRoleId ? { patienceMs: timeoutMs + 5000 } : {}),
        messages, maxTokens,
      }),
      relayTimeoutMs: timeoutMs,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const code = String(res?.code || '');
      const permit = String(res?.checkpointPermit || '');
      if (companionRoleId && !checkpointPermit && code === 'rotation-checkpoint-required' && /^[0-9a-f-]{36}$/i.test(permit)) {
        await gameCardEvidenceWriteTail.catch(() => false);
        const saved = await ensurePendingGameActivityCheckpoint(companionRoleId, checkpointRows, { forceProbe: true });
        if (!saved) return relayOnce(conn, system, messages, maxTokens, conversationKey, timeoutMs, companionRoleId, checkpointRows, permit, coldContinuation, true);
        return relayOnce(conn, system, messages, maxTokens, conversationKey, timeoutMs, companionRoleId, checkpointRows, permit, coldContinuation);
      }
      return { text: null, err: String(res?.error || `HTTP ${resp.status}`).slice(0, 160), code };
    }
    const u = res?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u);
    const text = String(res?.text || '').trim();
    return { text: text || null };
  } catch (e: any) {
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { text: null, err: timedOut ? `等了${Math.ceil(timeoutMs / 1000)}秒没回来，通道可能太慢` : '网络请求没发出去' };
  }
}

// 历史窗口：开场白永远带上（卡的世界观锚点），加上最近 16 条；发原始文本（不发正则渲染结果）。
// 带同行角色时：你和角色的连续发言合并成一条 user 消息并标名字，KP 消息=assistant（保持 user/assistant 交替，卡吃得顺）。
function windowMessages(log: CpLogEntry[], hasCast: boolean): { role: string; content: string }[] {
  const clean = log.filter((e) => !e.loading && e.text);
  const first = clean[0];
  const tail = clean.slice(1).slice(-16);
  const list = first ? [first, ...tail.filter((e) => e !== first)] : tail;
  const out: { role: string; content: string }[] = [];
  for (const e of list) {
    const role = e.role === 'kp' ? 'assistant' : 'user';
    const content = e.role === 'char'
      ? `${e.name || '同行者'}：${e.text}`
      : (hasCast && e.role === 'you' ? `${playerName()}：${e.text}` : e.text);
    const prev = out[out.length - 1];
    if (prev && prev.role === 'user' && role === 'user') prev.content += '\n' + content;
    else out.push({ role, content });
  }
  return out;
}

// 世界书触发词扫描用的近期文本：最近 4 条 + 本轮输入
function recentText(log: CpLogEntry[], extra: string): string {
  return log.filter((e) => !e.loading).slice(-4).map((e) => e.text).join('\n') + '\n' + extra;
}

// KP 的输出常整段是状态栏数据块/代码围栏，给角色看时剥掉，只留能读的叙事；剥空了就退回去掉标记的原文摘要。
function briefForRole(text: string): string {
  const stripped = text.replace(/\[ST_START\][\s\S]*?\[[A-Z_]+_END\]/g, ' ').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();
  if (stripped) return stripped.slice(0, 500);
  return text.replace(/```/g, ' ').replace(/^\[[A-Z_]+\].*$/gm, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
}

const CHAR_CANNED = [
  '（他看了看眼前的光景，又看了看你，示意你拿主意。）',
  '（她靠近半步，低声说了句「小心」。）',
  '（他挑了挑眉，把想说的话先咽了回去。）',
];
const cannedChar = () => CHAR_CANNED[Math.floor(Math.random() * CHAR_CANNED.length)];
// 同行角色反应：走角色自己的通道；上下文用剥过标记的剧情摘要（不喂卡的重型提示词，省钱且不越权剧透）。
// 一一五二批：echo=开局冻结的这名角色往局记忆一行（空=不注入），整局逐字不变，不破坏 system 稳定。
async function genCastReaction(c: CardChar, cardName: string, log: CpLogEntry[], sessionKey: string, echo: string, chatContext: string, memoryContext: string, checkpointRows: MemoryEventInput[], currentUserEntryId: number): Promise<string> {
  if (!c.conn || !c.conn.baseUrl || !c.conn.apiKey) return cannedChar();
  const conversationKey = String(c.conversationKey || '').trim();
  if (!conversationKey) return '（还没有可恢复的原私聊窗口；这一轮没有另开角色窗口。）';
  // 局内“看过哪条”的本机小账可按局隔离，但真正发给 Provider 的 conversationKey 必须是角色原私聊键。
  // 有状态原窗只补新增（保底3条）；无状态 API 仍发完整6条，按次通道不拿缩字换失忆。
  const transcriptKey = `gamecard-cast-ledger:${c.aiId}:${sessionKey}:${conversationKey}`;
  const stateful = isStatefulGameConn(c.conn);
  const win = takeTranscriptWindow(log.filter((e) => !e.loading && e.text), { key: transcriptKey, stateful, max: 6, min: 3 });
  const recent = renderGameTranscript(win.window, (e) => {
    if (e.role === 'kp') return `剧情：${briefForRole(e.text)}`;
    if (e.role === 'you') return `【${playerName()}】：${e.text}`;
    return `${e.name || '同行者'}：${e.text}`;
  }, (e) => e.role === 'you' && e.id === currentUserEntryId);
  // 服务端会用原私聊逐字 system 覆盖这里的空占位；活动合同只放 user block，绝不拿游戏人设替换原角色。
  const system = '（角色原私聊 system 由服务端会话连续性保险丝提供。）';
  const activityBlock = [
    `【当前活动·剧情卡同行（只作用于这一轮，不替换你的身份、关系或记忆）】`,
    `你正和朋友「${playerName()}」一起进入互动故事卡《${cardName}》；剧情由独立 KP 推进，你仍是原私聊里的同一个你。`,
    chatContext ? `进入卡前你们刚聊到：${chatContext}` : '',
    gameEchoLine(echo),
    '现在轮到你反应：用你自己的性格与说话方式，第一人称给出1~3句反应，可带一两个动作神态。',
    '不替旁白推进剧情、不替朋友做决定、不复述剧情格式。',
  ].filter(Boolean).join('\n');
  const memoryBlock = memoryContext ? `\n\n【这轮从你自己的长期记忆中想起】\n${memoryContext}` : '';
  const deliveredIds = new Set(win.window.map((entry) => entry.id));
  const olderStory = log.filter((entry) => !entry.loading && entry.text && !deliveredIds.has(entry.id));
  const coldContinuation = packColdContinuationBlocks([
    chatContext ? { label: '进入剧情卡前的私聊衔接', text: chatContext } : null,
    echo ? { label: '你自己保存的往局记忆', text: echo } : null,
    olderStory.length ? { label: '本轮提示未重复携带的较早剧情原件', text: olderStory.slice(-20).map((e) => e.role === 'kp' ? `剧情：${briefForRole(e.text)}` : e.role === 'you' ? `${playerName()}：${e.text}` : `${e.name || '同行者'}：${e.text}`).join('\n').slice(-6000) } : null,
  ]);
  const result = await relayOnce(c.conn, system, [{ role: 'user', content: `${activityBlock}\n\n【目前进展】\n${recent}${memoryBlock}\n\n轮到你了，${c.name}。` }], 220, conversationKey, 105000, c.aiId, checkpointRows, '', coldContinuation);
  const { text } = result;
  if (text) win.commit();
  if (!text && result.code === 'role-session-continuity-blocked') {
    return '（原私聊窗口暂时不可恢复；这一轮没有调用角色模型，也没有新建窗口。）';
  }
  return text || cannedChar();
}

// ── 存档（只存能重建的：卡 id + 对局记录）──
// 八七〇批：castMeta 和日志剥掉 base64 头像再落盘（旧写法自定义头像用户一次存档即超 5MB
// 配额、catch 静默吞掉=进度永远存不上）；续局时按 aiId 从角色表回填。
// 二〇五二批：单槽 gamecard-session-v1 → 按卡分槽（utils/gameCardSaveSlots）。以前换一张卡行动
// 一轮，上一张卡整局进度被静默覆盖；现在每卡一槽（上限3槽逐旧驱逐），v1 旧档开机自动搬家。
// 八三三批(V7)：快照补存 presetText——它是开局时拼好的KP预设总纲，恰恰**不可重建**（begin后原选择不留痕）。
// 以前 resume 写死 presetText:'' → 续玩的KP当场丢掉整局预设(口吻/规则/尺度全变)。按 CARD_PRESET_MAX_CHARS 帽住防localStorage膨胀，
// 且与开局构建同帽=首局/续局 presetText 字节一致（一〇二七批起跟随预设稳定层绝对上限 60000，不再单独写死）。
// 一一五二批 echoes 插在 presetText 之前：八三三契约锚定"presetText 收尾"，新字段一律往前排。
interface CpSnapshot { cardId: string; turns: number; log: CpLogEntry[]; castMeta?: { aiId: string; name: string; color?: string; avatar?: string }[]; sessionKey?: string; presetDepthText?: string; presetMaxTokens?: number; savedAt?: number; chatContexts?: Record<string, string>; echoes?: Record<string, string>; presetText?: string }
const slotStore = (): SlotStore => ({
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
  keys: () => Object.keys(localStorage),
});
function saveSnapshot(s: CpState) {
  try {
    if (s.phase !== 'playing' || !s.card) return;
    const snap: CpSnapshot = {
      cardId: s.card.id, turns: s.turns, log: slimLogAvatars(s.log.filter((e) => !e.loading).slice(-60)),
      castMeta: slimCastMeta(s.cast),
      sessionKey: s.sessionKey || undefined, // 一一五一批：续局续用同一把桥接会话钥匙
      savedAt: Date.now(), // 二〇五二批：槽位驱逐与「最新一局」排序依据
      chatContexts: Object.keys(s.chatContexts || {}).length ? s.chatContexts : undefined,
      echoes: Object.keys(s.echoes || {}).length ? s.echoes : undefined, // 一一五二批：往局记忆随档冻结
      // 一〇二六批：预设@depth原文与maxTokens同样不可重建（begin后不留原预设id），随档冻结；
      // 深度文本已在 assemblePresetDepthTail 内吃过2400预算，落档再帽一道防手写超长旧档。
      presetDepthText: s.presetDepthText ? s.presetDepthText.slice(0, 2400) : undefined,
      presetMaxTokens: s.presetMaxTokens || undefined,
      presetText: s.presetText ? s.presetText.slice(0, CARD_PRESET_MAX_CHARS) : undefined,
    };
    saveSlot(slotStore(), s.card.id, JSON.stringify(snap));
  } catch { /* 写不进就算了 */ }
}
function loadSnapshot(cardId: string): CpSnapshot | null {
  try { const raw = loadSlot(slotStore(), cardId); return raw ? JSON.parse(raw) as CpSnapshot : null; } catch { return null; }
}
/** 最新一局的卡（顶部「继续上一局」banner 用）；顺手做 v1 迁移与孤儿槽清理。 */
export function hasSavedCardGame(cards: GameCard[]): GameCard | null {
  try {
    const store = slotStore();
    migrateLegacy(store);
    pruneOrphanSlots(store, cards.map((c) => c.id));
    for (const s of listSlots(store)) {
      const card = cards.find((c) => c.id === s.cardId);
      if (card) return card;
    }
    return null;
  } catch { return null; }
}
/** 有存档的卡 id 集（卡面「有进度」徽章+详情区「继续这局」用）。 */
export function savedCardGameIds(cards: GameCard[]): Set<string> {
  try {
    const valid = new Set(cards.map((c) => c.id));
    return new Set(listSlots(slotStore()).map((s) => s.cardId).filter((id) => valid.has(id)));
  } catch { return new Set(); }
}
function clearSnapshot(cardId: string) { try { clearSlot(slotStore(), cardId); } catch { /* ignore */ } }

// 一一五二批：开局往局回读的在途承诺——act 首轮先等它就位（已就位=瞬时，最多 2.5 秒闸）；
// reset/resume 置空（resume 用快照里的冻结值，不重取）。
let echoLoad: Promise<Record<string, string>> | null = null;

export const useCardPlay = create<CpState>((set, get) => ({
  phase: 'idle', card: null, conn: null, presetText: '', presetDepthText: '', presetMaxTokens: 0, cast: [], sessionKey: '', echoes: {}, chatContexts: {}, log: [], turns: 0, thinking: false, err: null, checkpointBlockedRows: [],

  begin: (card, conn, presetText, greetIdx, cast) => {
    // 一〇二六批：第三参升 union——纯字符串=旧形态（只有稳定半）；预设包带 @depth 原文与 maxTokens。
    const presetPack: CardPresetPack = typeof presetText === 'string' ? { stable: presetText } : (presetText || { stable: '' });
    // 一一二〇批：带自家角色进卡=真实对局，照同页平行时空 begin 的方式给每个同行角色入账
    // （游戏人生局数+首玩里程碑+共同时间线事件；此前只有 reset 里那条剧情卡里程碑，局账全缺）。
    // 单人玩卡没有角色参与，不入任何账；resume 续档走另一条路，同一局不会重计。
    for (const c of cast) useArcade.getState().recordPlay(c.aiId, 'gamecard');
    const sessionKey = Date.now().toString(36); // 一一五一批：开局发一把钥匙，整局(含续局)共用
    const greetings = [card.firstMes, ...card.alternateGreetings].filter(Boolean);
    // 一〇二六批：开场白走全量宏（卡字段+变量+随机），变量写进本局 stat_data 快照。
    // V3 nickname：{{char}}/<BOT> 角色名优先昵称（卡库展示名仍用 name）。
    const openingVarKey = `gamecard:${card.id || card.name}`;
    const opening = applyCardMacros(greetings[greetIdx] || greetings[0] || '（这张卡没有开场白，直接开始你的行动吧。）', playerName(), card.nickname || card.name, cardMacroContext(card, playerName(), {
      seedKey: sessionKey,
      now: Date.now(),
      vars: readGameAssistantVariables(openingVarKey, card.helperVariables),
      globalVars: readTavernGlobalVars(),
      persistVars: (next) => { writeGameAssistantVariables(openingVarKey, next); },
      persistGlobalVars: (next) => { writeTavernGlobalVars(next); },
    }));
    const chatContexts = Object.fromEntries(cast.filter((c) => c.chatContext).map((c) => [c.aiId, String(c.chatContext).slice(0, 2400)]));
    set({ phase: 'playing', card, conn, presetText: presetPack.stable || '', presetDepthText: presetPack.depthText || '', presetMaxTokens: Number(presetPack.maxTokens) || 0, cast, sessionKey, echoes: {}, chatContexts, log: [{ id: nid(), role: 'kp', text: opening }], turns: 0, thinking: false, err: null, checkpointBlockedRows: [] });
    // 一一五二批：开局一次性回读同行角色的往局记忆。游戏卡开场白是本地文本（零LLM），首次LLM调用在
    // act——act 会先等这把回读就位再发角色反应，整局 system 字节稳定。单人玩卡（无 cast）不查。
    echoLoad = cast.length ? fetchGameEchoes(cast.map((c) => c.aiId)) : null;
    if (echoLoad) void echoLoad.then((echoes) => {
      if (get().sessionKey !== sessionKey) return; // 等待期间已退出/换局
      set({ echoes });
      const current = get();
      // 用户可能在往局记忆回读结束前已经点了首轮。此时日志含尚未stage的行动/同行输出，
      // 延迟回调绝不能抢先把半轮写进快照；成功回合会在IDB pending提交后统一保存。
      if (current.turns === 0 && !current.thinking) saveSnapshot(current);
    });
    saveSnapshot(get());
  },

  act: (text) => {
    const st = get();
    if (st.phase !== 'playing' || st.thinking || !text.trim() || !st.card) return;
    if (st.checkpointBlockedRows.length) {
      const retryRows = st.checkpointBlockedRows;
      set({ thinking: true, err: '正在先修复上一轮的本机剧情原件保护账；修复成功后再继续本轮。' });
      void (async () => {
        const staged = await stageCheckpointedGameActivityEvents(retryRows);
        if (!staged) {
          set({ thinking: false, err: '上一轮剧情原件仍未写入本机保护账；没有开始新一轮，也没有覆盖续局快照。' });
          return;
        }
        void queueGameCardEvidence(retryRows, true);
        set({ checkpointBlockedRows: [], thinking: false, err: null });
        get().act(text);
      })();
      return;
    }
    const t = text.trim();
    const userEntry: CpLogEntry = { id: nid(), role: 'you', text: t };
    set({ log: [...st.log, userEntry], turns: st.turns + 1, thinking: true, err: null });

    void (async () => {
      const { card, presetText, presetDepthText, presetMaxTokens, cast, sessionKey } = get();
      if (!card) return;

      // 1) 同行角色先各自反应（并行、走各自通道；没通道给氛围兜底）——像平行时空那样
      if (cast.length) {
        // 一一五二批：先等开局那把往局回读就位（已就位=瞬时；resume 局走快照冻结值）——绝不逐轮查库。
        const recallQuery = recentText(get().log, t).slice(-1200);
        const memoryP = fetchGameRoleMemoryContexts(cast.map((c) => c.aiId), recallQuery);
        const wantsEvidence = explicitGameEvidenceQueryIsRelevant(t);
        const evidenceP = wantsEvidence
          ? Promise.all(cast.map(async (c) => [c.aiId, await fetchExplicitGameSessionEvidence(c.aiId, t, 'gamecard_turn', sessionKey, 3)] as const))
          : Promise.resolve([] as Array<readonly [string, Awaited<ReturnType<typeof fetchExplicitGameSessionEvidence>>]>);
        const echoes = echoLoad ? await echoLoad : get().echoes;
        const [memories, evidencePairs] = await Promise.all([memoryP, evidenceP]);
        const evidenceByRole = Object.fromEntries(evidencePairs.map(([aiId, rows]) => [aiId, rows.length ? `【本局按需查到的逐回合原件】\n${rows.map((row) => `- [${row.sourceRef}] ${row.excerpt}`).join('\n')}\n【/本局按需查到的逐回合原件】` : '']));
        if (get().phase !== 'playing' || get().sessionKey !== sessionKey) return;
        const ids = cast.map((c) => ({ c, id: nid() }));
        set((s) => ({ log: [...s.log, ...ids.map(({ c, id }) => ({ id, role: 'char' as const, text: '', loading: true, aiId: c.aiId, name: c.name, color: c.color, avatar: c.avatar }))] }));
        const base = get().log.filter((e) => !e.loading);
        const checkpointRows = buildGameCardTurnEvidenceRows({
          cardId: card.id,
          cardName: card.name,
          sessionKey,
          turn: get().turns,
          playerName: playerName(),
          participantAiIds: cast.map((companion) => companion.aiId),
          entries: base.filter((entry) => entry.id >= userEntry.id),
        });
        await Promise.all(ids.map(async ({ c, id }) => {
          const roleMemory = [memories[c.aiId] || '', evidenceByRole[c.aiId] || ''].filter(Boolean).join('\n');
          const r = await genCastReaction(c, card.name, base, sessionKey, echoes[c.aiId] || '', get().chatContexts[c.aiId] || '', roleMemory, checkpointRows, userEntry.id);
          set((s) => ({ log: s.log.map((e) => e.id === id ? { ...e, text: r, loading: false } : e) }));
        }));
        if (get().phase !== 'playing') return;
      }

      // 2) 卡的系统(KP)吃下 你+角色 的这一轮，推进剧情
      const kpId = nid();
      set((s) => ({ log: [...s.log, { id: kpId, role: 'kp', text: '', loading: true }] }));
      // 六一二〇批：KP 只用这张卡开局时选中的自定义连接；不读全局系统AI，也不借同行角色通道。
      const kpConn = get().conn;
      let out: string | null = null;
      let err: string | null = null;
      if (!kpConn) {
        err = '这张卡没有可用的 KP 自定义连接，请结束后为它重新选择。';
        set((s) => ({
          log: s.log.map((e) => e.id === kpId ? { ...e, text: `（${err}）`, loading: false } : e),
          err,
        }));
      } else {
      // 一一五一批：system 换稳定版（整局逐字不变）；触发世界书+postHistory 挂到最后一条 user 消息末尾。
      // postHistory 以前是尾随 system 消息——订阅桥接 resume 续聊轮只重发本轮 user，尾随 system 会被
      // 整个丢掉（卡的后史指令续聊即失效）；折进 user 尾三通道每轮都在，语义与酒馆 squash 口径一致。
      // 一〇二六批·全量宏接入：稳定 system 用「开局时刻(sessionKey 可解码)+sessionKey 种子」快照——
      // 同一局逐轮字节完全相同；时钟/随机不会逐轮抖动。动态尾按本轮真实时刻求值，
      // 变量写宏只在这一层落盘（稳定层写宏只改内存副本，绝不污染同一局 system 字节）。
      const macroVarKey = `gamecard:${card.id || card.name}`;
      const sessionNow = Number.isFinite(parseInt(sessionKey, 36)) ? parseInt(sessionKey, 36) : Date.now();
      const macroLog = get().log.filter((e) => e.id !== kpId && !e.loading && e.text);
      const lastLogEntry = macroLog[macroLog.length - 1];
      const lastYouEntry = [...macroLog].reverse().find((e) => e.role === 'you' || e.role === 'char');
      const lastKpEntry = [...macroLog].reverse().find((e) => e.role === 'kp');
      const sys = buildCardSystemStable(card, presetText, playerName(), cast.map((c) => c.name), {
        seedKey: sessionKey,
        now: sessionNow,
        // 稳定层变量读宏只取卡自带初值（同一局恒定）：stat_data/全局变量每轮被回复改写，
        // 实时读会让稳定 system 逐轮换字节、前缀缓存每轮重写。实时值走下方动态尾。
        vars: JSON.parse(JSON.stringify(card.helperVariables ?? {})),
        globalVars: {},
      });
      const msgs = windowMessages(get().log.filter((e) => e.id !== kpId), cast.length > 0);
      const tail = buildCardTurnTail(card, recentText(get().log.filter((e) => e.id !== kpId), t), playerName(), {
        seedKey: sessionKey,
        now: Date.now(),
        vars: readGameAssistantVariables(macroVarKey, card.helperVariables),
        globalVars: readTavernGlobalVars(),
        persistVars: (next) => { writeGameAssistantVariables(macroVarKey, next); },
        persistGlobalVars: (next) => { writeTavernGlobalVars(next); },
        input: t,
        lastMessage: lastLogEntry?.text,
        lastUserMessage: lastYouEntry?.text,
        lastCharMessage: lastKpEntry?.text,
        lastMessageId: macroLog.length - 1,
      // 卡内书补齐批：局级计时上下文接通——卡内世界书的 sticky/cooldown/delay 开始真实生效；
      // 作用域=本局KP会话键（与主聊天同本 worldbookTiming 账，故事状态按局记账不看通道）。
      // 一〇二六批：预设@depth原文作为第6参进动态尾——在 buildCardTurnTail 里压最末并随本轮
      // dynamic 宏展开（与聊天路 tailOnce('psd') 的逐轮求值同口径；无预设/旧快照=空串零注入）。
      }, { scopeKey: `bg:gamecard-kp:${sessionKey}`, chatDepth: get().log.length }, presetDepthText);
      if (tail) {
        const last = msgs[msgs.length - 1];
        if (last && last.role === 'user') last.content += `\n\n${tail}`;
        else msgs.push({ role: 'user', content: tail });
      }
      // 一〇二六批：KP输出上限先听预设 openai_max_tokens（正整数夹[256,32000]，推理模型保8192地板），
      // 没配/非法值回落通道旧默认——旧字面锁 gameCardKpMaxTokens(kpConn.model) 原样保留作缺省支路。
      const result = await relayOnce(
        kpConn,
        sys,
        msgs,
        gameCardKpPresetMaxTokens(presetMaxTokens, kpConn.model) ?? gameCardKpMaxTokens(kpConn.model),
        `bg:gamecard-kp:${sessionKey}`,
        gameCardKpTimeoutMs(kpConn),
      );
      out = result.text;
      err = result.err || (!out ? '这条 KP 自定义连接没有返回正文；推理模型可稍等后重试' : null);
      set((s) => ({
        log: s.log.map((e) => e.id === kpId ? { ...e, text: out || '（这一轮没生成出来，可以再试一次或换个说法。）', loading: false } : e),
        err: err || null,
      }));
      }
      // KP 没有正文时这一轮并未完成剧情：不能把 fallback 气泡当作已落证据的完整回合，更不能
      // 覆盖上一份可续快照。只有真实正文构成的 evidenceRows 已提交 IDB 后才准保存新快照。
      const completed = get();
      // KP失败时不把本地 fallback 冒充模型正文，但用户本轮和已成功同行反应已经真实进入原角色窗，
      // 必须同样先落原件账；否则下一轮成功快照会把这段带进去，而自动换血仍看不到任何 pending。
      const entries = completed.log.filter((entry) => entry.id >= userEntry.id && entry.id <= kpId
        && !entry.loading && entry.text && (out || entry.id !== kpId));
      const evidenceRows = buildGameCardTurnEvidenceRows({
        cardId: card.id,
        cardName: card.name,
        sessionKey,
        turn: completed.turns,
        playerName: playerName(),
        participantAiIds: cast.map((companion) => companion.aiId),
        entries,
      });
      let evidenceStaged = evidenceRows.length === 0 && cast.length === 0;
      if (evidenceRows.length) {
        evidenceStaged = await stageCheckpointedGameActivityEvents(evidenceRows);
        if (evidenceStaged) void queueGameCardEvidence(evidenceRows, true);
      }
      set({
        thinking: false,
        checkpointBlockedRows: evidenceStaged ? [] : evidenceRows,
        ...(!out
          ? { err: err || '这一轮没有生成正文；已保留上一份完整续局快照。' }
          : !evidenceStaged
            ? { err: '这轮剧情原件暂时没有写入本机保护账；已保留上一份续局快照，稍后会自动重试。' }
            : {}),
      });
      if (out && evidenceStaged) saveSnapshot(get());
    })();
  },

  reset: () => {
    // 二三五批·记忆一套(痛点13)：同行角色玩完整场剧情卡以前零记忆——同类的平行时空在end里记了、
    // 这里漏了(审计实锤不一致)。reset是这局唯一出口：给每个同行成员落一条里程碑；没实际玩(turns<1)不留。
    const st = get();
    if (st.checkpointBlockedRows.length) {
      set({ thinking: true, err: '正在先保存尚未落入本机保护账的最后一轮原件。' });
      void (async () => {
        const staged = await stageCheckpointedGameActivityEvents(st.checkpointBlockedRows);
        if (!staged) {
          set({ thinking: false, err: '最后一轮原件仍未写入本机保护账；本次没有结束对局或清除续局快照。' });
          return;
        }
        void queueGameCardEvidence(st.checkpointBlockedRows, true);
        set({ checkpointBlockedRows: [], thinking: false, err: null });
        get().reset();
      })();
      return;
    }
    try {
      if (st.card && st.cast.length && st.turns >= 1) {
        const stamp = Date.now();
        const others = (self: string) => st.cast.filter((c) => c.aiId !== self).map((c) => c.name).join('、');
        // 一一五三批：摘要带最后一条KP叙事截段(briefForRole剥状态栏后60字)，回读才念得出"上次玩到哪"
        const lastKp = [...st.log].reverse().find((e) => e.role === 'kp' && !e.loading && e.text);
        const storyBit = lastKp ? `，故事收在：${briefForRole(lastKp.text).slice(0, 60)}` : '';
        // 六一二〇批：不只记一句结尾；把本局最近几段真实对话一并写回同一角色记忆库，回聊天页能接着聊。
        const trace = st.log.filter((e) => !e.loading && e.text).slice(-10).map((e) => {
          const who = e.role === 'you' ? playerName() : e.role === 'char' ? (e.name || '同行者') : '剧情';
          return `${who}：${briefForRole(e.text).slice(0, 120)}`;
        }).join('；').slice(0, 760);
        const traceBit = trace ? `这局最近发生过：${trace}。` : '';
        for (const c of st.cast) {
          const mates = others(c.aiId);
          gameMilestone(c.aiId, `gamecard:${st.card.id}:${stamp}:${c.aiId}`,
            `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] 和${playerName()}${mates ? '、还有' + mates : ''}一起玩了剧情卡「${st.card.name}」，一共${st.turns}轮${storyBit}。${traceBit}`, 2);
        }
      }
    } catch { /* 留不上不拦退出 */ }
    if (st.card) clearSnapshot(st.card.id); // 二〇五二批：只清当前卡的槽，别的卡的进度与本局无关
    echoLoad = null;
    set({ phase: 'idle', card: null, conn: null, presetText: '', presetDepthText: '', presetMaxTokens: 0, cast: [], sessionKey: '', echoes: {}, chatContexts: {}, log: [], turns: 0, thinking: false, err: null, checkpointBlockedRows: [] });
  },

  // 二〇五二批：可指定续哪张卡（详情区「继续这局」）；不指定=最新一槽（顶部 banner 语义不变）。
  resume: (cards, conn, cardId) => {
    const wantId = cardId || hasSavedCardGame(cards)?.id;
    if (!wantId) return false;
    const snap = loadSnapshot(wantId);
    if (!snap || !snap.log?.length) return false;
    const card = cards.find((c) => c.id === snap.cardId);
    if (!card) return false;
    // 八七〇批：存档不再带头像，按 aiId 从当前角色表回填（老档带图仍兼容）
    const roleAvatar = new Map(useAppStore.getState().roles.map((r) => [r.id, r.avatar] as const));
    const avatarOf = (aiId: string) => roleAvatar.get(aiId) || undefined;
    const log = rehydrateAvatarById(snap.log.map((e) => ({ ...e, id: nid(), loading: false })), avatarOf);
    echoLoad = null; // 一一五二批：续局不重取，用下面快照里的冻结值——system 字节零抖动
    set({
      // 八三三批(V7)：还原快照里的预设总纲，续玩KP不再"失忆换人"（老档没存过的自然回退空串）
      phase: 'playing', card, conn, presetText: snap.presetText || '', cast: rehydrateAvatarById((snap.castMeta || []).map((m) => ({ ...m })), avatarOf),
      // 一〇二六批：预设深度尾/输出上限随档还原；旧档缺字段回退空串/0——不崩、不注入、走旧默认
      presetDepthText: snap.presetDepthText || '',
      presetMaxTokens: snap.presetMaxTokens || 0,
      log, turns: snap.turns, thinking: false, err: null,
      // 一一五一批：老档没存过钥匙就现发一把（桥接视作新线程，无害）
      sessionKey: snap.sessionKey || Date.now().toString(36),
      chatContexts: snap.chatContexts || {},
      echoes: snap.echoes || {},
      checkpointBlockedRows: [],
    });
    return true;
  },
}));

/** 续局后把重建好的同行角色通道塞回（页面负责用当前角色配置重建 conn）。 */
export function rewireCardCast(cast: CardChar[]) {
  const previous = useCardPlay.getState().chatContexts;
  const chatContexts = { ...previous };
  for (const c of cast) if (!chatContexts[c.aiId] && c.chatContext) chatContexts[c.aiId] = c.chatContext.slice(0, 2400);
  useCardPlay.setState({ cast, chatContexts });
}
