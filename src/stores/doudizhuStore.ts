import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { parseCombo, beats, legalMoves, comboName, cardName, seatWon, type Combo } from '../utils/doudizhu';
import { DDZ_SAVE_KEY, decodeDdzSnapshot, encodeDdzSnapshot } from '../utils/ddzSave';
import { noteStreak, gameEchoLine } from '../utils/gameMilestone';

// 斗地主对局 store：算法(doudizhu.ts)管牌型对错，这里管流程(叫地主/回合/胜负)，AI 只从合法招里挑一手+说台词。
interface Conn { baseUrl: string; apiKey: string; model: string }
interface Player {
  aiId: string; name: string; isUser: boolean; color?: string;
  hand: number[];          // 点数(升序，含重复)
  conn?: Conn;             // AI 走的中转站连接
  persona?: string;        // 一句人设，喂给出牌提示让台词有性格
  echo?: string;           // 二七〇〇批：开局冻结的往局回忆行(整局字节稳定，随档存续，续局不重取)
  say?: string;            // 最近一句台词
  lastCards?: number[] | null; // 桌面上它最近出的牌(null=不要)
}
interface LogItem { player: number; text: string }

interface DdzState {
  phase: 'idle' | 'bidding' | 'playing' | 'over';
  players: Player[];        // 0=用户，1、2=AI
  landlord: number;         // 地主下标(-1未定)
  bottom: number[];         // 底牌3张
  turn: number;             // 轮到谁
  lastPlay: { player: number; combo: Combo } | null; // 当前要压过的(null=自由出)
  selected: number[];       // 用户选中的手牌下标
  log: LogItem[];
  winner: number | null;    // 赢家下标
  thinking: boolean;        // AI 出牌中(禁用户操作)
  hintCards: number[] | null; // 提示高亮的手牌下标(点数)
  err: string | null;
  sessionKey: string;       // 二二四一批：每局一把桥接会话钥匙(两个AI各自成线：bg:ddz:<aiId>:<key>)

  startGame: (ai: { aiId: string; name: string; color?: string; conn?: Conn; persona?: string; echo?: string }[]) => void;
  decideBid: (userGrab: boolean) => void;
  toggleSelect: (i: number) => void;
  clearSelect: () => void;
  userPlay: () => void;
  userPass: () => void;
  hint: () => void;
  aiTurn: () => Promise<void>;
  /** 二三四三批·挂起：离开页面用——只停内存对局，存档留着给「继续这局」。 */
  suspend: () => void;
  /** 二三四三批·续局：存档里的两个AI按位配上刚重建的 conn/persona（存档里刻意没有它们）。 */
  resume: (ai: { aiId: string; name: string; color?: string; conn?: Conn; persona?: string }[]) => boolean;
  reset: () => void;
}

// ── 二三四三批·中途续局 ──
// 斗地主是家族里最后一个裸奔长对局：一局十几分钟，以前页面卸载 reset 直接清光。
// 存档纪律与生态瓶2051同款：只存 playing 阶段的稳定拍（每次落子/不要/收底牌后，thinking 恒 false）；
// 打完（over）即清档；conn/persona 不落盘，续局从角色表现配；sessionKey 随档续桥接线程（2241）。
export function savedDdzSnapshot() {
  try { return decodeDdzSnapshot(localStorage.getItem(DDZ_SAVE_KEY)); } catch { return null; }
}
function clearDdzSave() {
  try { localStorage.removeItem(DDZ_SAVE_KEY); } catch { /* ignore */ }
}
function saveDdzNow(s: DdzState) {
  if (s.phase !== 'playing' || s.winner !== null) return;
  try {
      localStorage.setItem(DDZ_SAVE_KEY, encodeDdzSnapshot({
      players: s.players.map((p) => ({ aiId: p.aiId, name: p.name, isUser: p.isUser, color: p.color, hand: p.hand, lastCards: p.lastCards, echo: p.echo })),
      landlord: s.landlord, bottom: s.bottom, turn: s.turn,
      lastPlayer: s.lastPlay ? s.lastPlay.player : null,
      lastCards: s.lastPlay ? s.lastPlay.combo.cards : null,
      log: s.log, sessionKey: s.sessionKey, savedAt: Date.now(),
    }));
  } catch { /* 存不了就算了，不挡玩 */ }
}

let ddzGeneration = 0;
let ddzPendingAction: { generation: number; controller: AbortController } | null = null;
const ddzTurnTimers = new Set<ReturnType<typeof setTimeout>>();
function invalidateDdzActions(): void {
  ddzGeneration++;
  ddzPendingAction?.controller.abort();
  ddzPendingAction = null;
  for (const timer of ddzTurnTimers) clearTimeout(timer);
  ddzTurnTimers.clear();
}
function ddzPositionVersion(state: DdzState): string {
  return JSON.stringify([state.sessionKey, state.phase, state.turn, state.landlord, state.bottom,
    state.players.map(player => [player.aiId, player.isUser, player.hand, player.name, player.persona, player.echo,
      player.conn?.baseUrl, player.conn?.model, player.conn?.apiKey]), state.lastPlay]);
}
function scheduleDdzTurn(get: () => DdzState, delay: number): void {
  const generation = ddzGeneration, position = ddzPositionVersion(get());
  const timer = setTimeout(() => {
    ddzTurnTimers.delete(timer);
    if (generation !== ddzGeneration || ddzPositionVersion(get()) !== position) return;
    void get().aiTurn();
  }, delay);
  ddzTurnTimers.add(timer);
}

// 二六二〇批·记忆补岛：终局给两位AI各记一笔连胜账（对齐五子棋/21点的 noteStreak 纪律，
// 连赢≥3且破纪录才落一条里程碑记忆）。此前斗地主输赢完全不进记忆，是棋牌里唯一的孤岛。
function noteDdzStreaks(players: Player[], landlord: number, winner: number) {
  for (let i = 1; i <= 2; i++) noteStreak(players[i].aiId, 'doudizhu', seatWon(landlord, winner, i) ? 'win' : 'lose');
}

// 从手牌里按点数各删一张
function removeValues(hand: number[], values: number[]): number[] {
  const h = [...hand];
  for (const v of values) { const idx = h.indexOf(v); if (idx >= 0) h.splice(idx, 1); }
  return h.sort((a, b) => a - b);
}
// 手牌强度(估叫地主)：王/2/炸弹加权
function handStrength(hand: number[]): number {
  let s = 0;
  const cnt = new Map<number, number>();
  for (const c of hand) cnt.set(c, (cnt.get(c) || 0) + 1);
  for (const [v, n] of cnt) { if (v >= 16) s += 6; else if (v === 15) s += 3; else if (v === 14) s += 1.5; if (n >= 4) s += 8; }
  return s;
}
// 一手牌的展示名："炸弹(9)" / "顺子 3-7" / "对2"
function playName(cards: number[]): string {
  const c = parseCombo(cards);
  if (c.type === 'rocket') return '王炸！';
  if (c.type === 'bomb') return `炸弹·${cardName(c.rank)}`;
  const names = cards.map(cardName).join(' ');
  return `${comboName[c.type]}(${names})`;
}
const rng = () => Math.random();

// 让某个 AI 从 legalMoves 里挑一手 + 说台词。失败/非法则兜底(自由→最小一手；否则要不起)。
// 二二四一批·点评通道经济化：free 标志从 system 挪进 user，system 一局内字节稳定；
// 补 conversationKey=bg:ddz:<aiId>:<sessionKey>——斗地主是全家族最高频(两个AI每人每圈一次)，
// 以前每手牌都整付 1800 字人设；现在同一局共用一条桥接线程，线程里攒着它自己前几手的牌面，
// 模型白得"记牌"上下文，出牌更连贯，台词还能接自己上一手的梗。
async function aiChoose(p: Player, moves: number[][], free: boolean, lastDesc: string, sessionKey: string, signal?: AbortSignal): Promise<{ cards: number[] | null; say: string }> {
  const smallest = moves.length ? moves[0] : null; // legalMoves 大致按点数升序
  const fallback = { cards: free ? smallest : null, say: free ? '' : '要不起～' };
  if (!p.conn || !p.conn.baseUrl || !p.conn.apiKey || !moves.length) return fallback;
  const list = moves.map((mv, i) => `${i}. ${playName(mv)}`).join('\n');
  const handStr = p.hand.map(cardName).join(' ');
  // 二七〇〇批：往局回忆行（开局冻结，整局字节稳定）——TA能在牌桌上自然提起上回的连胜/翻车
  const system = `你正在打斗地主，你是「${p.name}」。${p.persona ? '关于你：' + p.persona.slice(0, 1800) + '。' : ''}${p.echo ? gameEchoLine(p.echo) + ' ' : ''}规则：只能从"可出的牌"编号里挑一手；轮到你自由出牌时必须出（不能不要），其余时候可以选择"不要"。策略上别急着拆炸弹、手牌少时可压制。只回一个 JSON：{"move": 编号(能不要时，不要就填 -1), "say": "你此刻想说的一句短话"}。不要解释。`;
  const user = `你的手牌：${handStr}\n桌面上一手：${lastDesc || '无(你先出)'}\n${free ? '这一手你必须出（不能不要）。' : '这一手你可以选择"不要"（move 填 -1）。'}\n可出的牌：\n${list}`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: p.conn.baseUrl, apiKey: p.conn.apiKey, model: p.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(p.conn), ...(sessionKey ? { conversationKey: `bg:ddz:${p.aiId}:${sessionKey}` } : {}), messages: [{ role: 'user', content: user }], maxTokens: 120 }),
      signal, relayTimeoutMs: 15000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return fallback;
    const u = res?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, p.aiId);
    const raw = String(res?.text || '');
    const m = raw.match(/\{[\s\S]*\}/);
    let move = free ? 0 : -1, say = '';
    if (m) { try { const j = JSON.parse(m[0]); move = typeof j.move === 'number' ? j.move : move; say = String(j.say || '').slice(0, 40); } catch { /* 用兜底 move */ } }
    else { const mm = raw.match(/-?\d+/); if (mm) move = parseInt(mm[0]); }
    if (move < 0) return { cards: free ? smallest : null, say: say || (free ? '' : '要不起～') };
    if (move >= moves.length) move = 0; // 越界→最小一手(保证合法)
    return { cards: moves[move], say };
  } catch { return fallback; }
}

export const useDoudizhu = create<DdzState>((set, get) => ({
  phase: 'idle', players: [], landlord: -1, bottom: [], turn: 0, lastPlay: null,
  selected: [], log: [], winner: null, thinking: false, hintCards: null, err: null, sessionKey: '',

  startGame: (ai) => {
    invalidateDdzActions();
    for (const a of ai) useArcade.getState().recordPlay(a.aiId, 'doudizhu'); // 局数入档 + 首次玩留里程碑记忆
    clearDdzSave(); // 开新局=旧档作废
    const deck = (() => { const d: number[] = []; for (let v = 3; v <= 15; v++) for (let s = 0; s < 4; s++) d.push(v); d.push(16, 17); for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; })();
    const hands = [deck.slice(0, 17), deck.slice(17, 34), deck.slice(34, 51)].map((h) => h.sort((a, b) => a - b));
    const bottom = deck.slice(51).sort((a, b) => a - b);
    const me = useAppStore.getState();
    const players: Player[] = [
      { aiId: 'user', name: (me as any).userName || (me as any).userProfile?.name || '我', isUser: true, hand: hands[0] },
      { aiId: ai[0].aiId, name: ai[0].name, isUser: false, hand: hands[1], conn: ai[0].conn, persona: ai[0].persona, echo: ai[0].echo, color: ai[0].color },
      { aiId: ai[1].aiId, name: ai[1].name, isUser: false, hand: hands[2], conn: ai[1].conn, persona: ai[1].persona, echo: ai[1].echo, color: ai[1].color },
    ];
    set({ phase: 'bidding', players, bottom, landlord: -1, turn: 0, lastPlay: null, selected: [], log: [], winner: null, thinking: false, hintCards: null, err: null, sessionKey: Date.now().toString(36) });
  },

  decideBid: (userGrab) => {
    const { players, bottom } = get();
    let landlord: number;
    if (userGrab) landlord = 0;
    else {
      // 用户不抢→手牌更强的 AI 当地主
      const s1 = handStrength(players[1].hand), s2 = handStrength(players[2].hand);
      landlord = s1 >= s2 ? 1 : 2;
    }
    const np = players.map((p, i) => i === landlord ? { ...p, hand: [...p.hand, ...bottom].sort((a, b) => a - b) } : p);
    const lname = np[landlord].name;
    set({
      phase: 'playing', players: np, landlord, turn: landlord, lastPlay: null, selected: [], hintCards: null,
      log: [{ player: landlord, text: `${lname} 当地主，收了底牌 ${bottom.map(cardName).join(' ')}` }],
    });
    saveDdzNow(get()); // 地主一定，对局就值得留档了
    if (landlord !== 0) scheduleDdzTurn(get, 800);
  },

  toggleSelect: (i) => set((s) => ({ selected: s.selected.includes(i) ? s.selected.filter((x) => x !== i) : [...s.selected, i], hintCards: null })),
  clearSelect: () => set({ selected: [], hintCards: null }),

  userPlay: () => {
    const { players, selected, lastPlay, turn } = get();
    if (turn !== 0 || get().phase !== 'playing') return;
    if (!selected.length) { set({ err: '先选牌' }); return; }
    const cards = selected.map((i) => players[0].hand[i]).sort((a, b) => a - b);
    const combo = parseCombo(cards);
    if (combo.type === 'invalid') { set({ err: '这不是合法牌型' }); return; }
    const free = !lastPlay || lastPlay.player === 0;
    if (!free && !beats(combo, lastPlay!.combo)) { set({ err: `压不过上家的${comboName[lastPlay!.combo.type]}` }); return; }
    const newHand = players[0].hand.filter((_, i) => !selected.includes(i));
    const np = players.map((p, i) => i === 0 ? { ...p, hand: newHand, say: '', lastCards: cards } : p);
    const log = [...get().log, { player: 0, text: `你出：${playName(cards)}` }];
    if (!newHand.length) { set({ players: np, phase: 'over', winner: 0, selected: [], lastPlay: { player: 0, combo }, log, err: null }); clearDdzSave(); noteDdzStreaks(np, get().landlord, 0); return; }
    set({ players: np, lastPlay: { player: 0, combo }, turn: 1, selected: [], hintCards: null, err: null, log });
    saveDdzNow(get());
    scheduleDdzTurn(get, 700);
  },

  userPass: () => {
    const { lastPlay, turn } = get();
    if (turn !== 0 || get().phase !== 'playing') return;
    if (!lastPlay || lastPlay.player === 0) { set({ err: '该你出牌，不能不要' }); return; }
    const np = get().players.map((p, i) => i === 0 ? { ...p, say: '', lastCards: null } : p);
    set({ players: np, turn: 1, selected: [], hintCards: null, err: null, log: [...get().log, { player: 0, text: '你：不要' }] });
    saveDdzNow(get());
    scheduleDdzTurn(get, 700);
  },

  hint: () => {
    const { players, lastPlay } = get();
    const free = !lastPlay || lastPlay.player === 0;
    const moves = legalMoves(players[0].hand, free ? null : lastPlay!.combo);
    if (!moves.length) { set({ err: free ? '' : '你要不起，只能不要', hintCards: null, selected: [] }); return; }
    // 选一手：把点数映射回手牌下标
    const pick = moves[0];
    const idxs: number[] = []; const used = new Set<number>();
    for (const v of pick) { for (let i = 0; i < players[0].hand.length; i++) { if (players[0].hand[i] === v && !used.has(i)) { used.add(i); idxs.push(i); break; } } }
    set({ selected: idxs, hintCards: pick, err: null });
  },

  aiTurn: async () => {
    const st = get();
    if (st.phase !== 'playing' || st.turn === 0 || st.thinking) return;
    const idx = st.turn;
    const currentPlayer = st.players[idx];
    const p = { ...currentPlayer, hand: [...currentPlayer.hand], conn: currentPlayer.conn ? { ...currentPlayer.conn } : undefined };
    const owner = { generation: ddzGeneration, controller: new AbortController() };
    const position = ddzPositionVersion(st);
    ddzPendingAction = owner;
    const free = !st.lastPlay || st.lastPlay.player === idx;
    const moves = legalMoves(p.hand, free ? null : st.lastPlay!.combo);
    set({ thinking: true, err: null });
    const lastDesc = st.lastPlay && !free ? `${st.players[st.lastPlay.player].name} 出了 ${playName(st.lastPlay.combo.cards)}` : '';
    const { cards, say } = await aiChoose(p, moves, free, lastDesc, st.sessionKey, owner.controller.signal);
    // Only this unchanged local turn owns the right to settle its UI state.
    if (ddzPendingAction !== owner || owner.generation !== ddzGeneration) return;
    if (owner.controller.signal.aborted || ddzPositionVersion(get()) !== position) {
      ddzPendingAction = null;
      set({ thinking: false });
      return;
    }
    ddzPendingAction = null;

    if (!cards) {
      const np = get().players.map((pp, i) => i === idx ? { ...pp, say: say || '要不起～', lastCards: null } : pp);
      const next = (idx + 1) % 3;
      set({ players: np, turn: next, thinking: false, log: [...get().log, { player: idx, text: `${p.name}：不要` }] });
      saveDdzNow(get());
      if (next !== 0) scheduleDdzTurn(get, 900); return;
    }
    const combo = parseCombo(cards);
    const newHand = removeValues(p.hand, cards);
    const np = get().players.map((pp, i) => i === idx ? { ...pp, hand: newHand, say, lastCards: cards } : pp);
    const log = [...get().log, { player: idx, text: `${p.name} 出：${playName(cards)}${say ? ' —— “' + say + '”' : ''}` }];
    if (!newHand.length) { set({ players: np, phase: 'over', winner: idx, lastPlay: { player: idx, combo }, thinking: false, log }); clearDdzSave(); noteDdzStreaks(np, get().landlord, idx); return; }
    const next = (idx + 1) % 3;
    set({ players: np, lastPlay: { player: idx, combo }, turn: next, thinking: false, log });
    saveDdzNow(get());
    if (next !== 0) scheduleDdzTurn(get, 950);
  },

  // 挂起：只停内存对局（存档在 playing 各稳定拍已写穿），回来走 resume 续
  suspend: () => {
    invalidateDdzActions();
    set({ phase: 'idle', players: [], landlord: -1, bottom: [], turn: 0, lastPlay: null, selected: [], log: [], winner: null, thinking: false, hintCards: null, err: null });
  },

  resume: (ai) => {
    const snap = savedDdzSnapshot();
    // 两个AI按位对号（1、2座次即存档座次）；对不上=角色被删/换过，不硬续
    if (!snap || ai.length !== 2 || snap.players[1].aiId !== ai[0].aiId || snap.players[2].aiId !== ai[1].aiId) return false;
    invalidateDdzActions();
    const me = useAppStore.getState();
    const players: Player[] = [
      { aiId: 'user', name: (me as any).userName || (me as any).userProfile?.name || snap.players[0].name, isUser: true, hand: snap.players[0].hand, lastCards: snap.players[0].lastCards },
      // 二七〇〇批：echo 从存档原样还原（不重取）——续局 system 与原线程字节一致，桥接前缀缓存不白付
      { aiId: ai[0].aiId, name: ai[0].name, isUser: false, hand: snap.players[1].hand, conn: ai[0].conn, persona: ai[0].persona, echo: snap.players[1].echo, color: ai[0].color, lastCards: snap.players[1].lastCards },
      { aiId: ai[1].aiId, name: ai[1].name, isUser: false, hand: snap.players[2].hand, conn: ai[1].conn, persona: ai[1].persona, echo: snap.players[2].echo, color: ai[1].color, lastCards: snap.players[2].lastCards },
    ];
    // 场上要压的那手：decode 已保证 lastCards 能解析成合法牌型
    const lastPlay = snap.lastPlayer !== null && snap.lastCards ? { player: snap.lastPlayer, combo: parseCombo(snap.lastCards) } : null;
    set({
      phase: 'playing', players, landlord: snap.landlord, bottom: snap.bottom, turn: snap.turn, lastPlay,
      selected: [], log: snap.log, winner: null, thinking: false, hintCards: null, err: null,
      sessionKey: snap.sessionKey || Date.now().toString(36),
    });
    if (snap.turn !== 0) scheduleDdzTurn(get, 900); // 存档停在AI回合（比如你出完就退了）：续上自动接棒
    return true;
  },

  // 弃档：「重开/再来一局」按钮用——内存与存档一起清，这才是真散场
  reset: () => {
    clearDdzSave();
    invalidateDdzActions();
    set({ phase: 'idle', players: [], landlord: -1, bottom: [], turn: 0, lastPlay: null, selected: [], log: [], winner: null, thinking: false, hintCards: null, err: null });
  },
}));
