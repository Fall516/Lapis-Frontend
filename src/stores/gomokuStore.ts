import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { noteStreak, gameEchoLine } from '../utils/gameMilestone';
import { SIZE, EMPTY, HUMAN, AI, idx, checkWin, findWinningLine, aiMoveWithStyle, emptyCells } from '../utils/gomoku';
import { noteFreshExperience } from '../utils/freshExperience';

// 五子棋对局：算法管棋盘/胜负/AI落子，角色只在赢/输时说句符合性格的话。
interface Conn { baseUrl: string; apiKey: string; model: string }
// echo：二七五〇批·按桶冻结的往局回忆行（页面开局经 bucketEcho 取，同桶字节不变）
export interface GoRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string; firstMover?: 'human' | 'ai'; relaxed?: boolean }

const CANNED = {
  win: ['我赢啦，嘿嘿～', '这局归我，再来？', '看，我棋艺不错吧'],
  lose: ['你厉害，我输了', '啊…被你连成五了', '这局你赢，下盘认真了'],
  draw: ['棋盘满了，平局', '不分胜负呀'],
};
function cannedSay(kind: 'win' | 'lose' | 'draw', seed: number): string { const p = CANNED[kind]; return p[seed % p.length]; }

// 二二四一批·点评通道经济化：终局结果从 system 挪进 user(user 本来就带)，system 字节稳定；
// 一盘只喊一句、"再来一盘"是重新 startGame——所以钥匙不按局发，用漫游同款 2 小时桶：
// bg:gomoku:<aiId>:<小时桶>——同一角色两小时内连下几盘共用一条桥接线程，人设只付一次，
// 台词还能接上盘的账("又输啦，三连败咯")。
async function fetchSay(role: GoRole, kind: 'win' | 'lose' | 'draw', seed: number): Promise<string> {
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return cannedSay(kind, seed);
  const r = kind === 'win' ? '你(角色)赢了ta' : kind === 'lose' ? 'ta赢了你' : '平局';
  const system = `你在陪ta下五子棋，你是「${role.name}」。${role.persona ? '关于你：' + role.persona.slice(0, 1800) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}每盘下完，你用自己的语气说**一句**短短的反应(得意/服气/调侃都行)，不超过22字。只回这一句，别解释、别引号。`;
  const conversationKey = `bg:gomoku:${role.aiId}:${Math.floor(Date.now() / (2 * 3600 * 1000))}`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), conversationKey, messages: [{ role: 'user', content: `结果：${r}，说句话吧` }], maxTokens: 50 }),
      relayTimeoutMs: 12000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return cannedSay(kind, seed);
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const say = String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    return say || cannedSay(kind, seed);
  } catch { return cannedSay(kind, seed); }
}

interface GoState {
  phase: 'idle' | 'human' | 'ai' | 'over';
  board: number[]; last: number; winner: number; // winner: 0 无/平 1 玩家 2 AI
  winLine: number[]; moves: number[]; firstMover: 'human' | 'ai'; relaxed: boolean;
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  say: string; thinking: boolean;
  startGame: (role: GoRole) => void;
  placeHuman: (pos: number) => void;
  undoMove: () => void;
  reset: () => void;
}

export const useGomoku = create<GoState>((set, get) => ({
  phase: 'idle', board: [], last: -1, winner: 0,
  winLine: [], moves: [], firstMover: 'human', relaxed: false,
  aiId: '', name: '', color: undefined, persona: undefined, conn: undefined, say: '', thinking: false,

  startGame: (role) => {
    useArcade.getState().recordPlay(role.aiId, 'gomoku');
    const board = new Array(SIZE * SIZE).fill(EMPTY);
    const firstMover = role.firstMover || 'human';
    const relaxed = role.relaxed === true;
    const moves: number[] = [];
    let last = -1;
    if (firstMover === 'ai') {
      const center = idx(7, 7);
      board[center] = AI;
      moves.push(center);
      last = center;
    }
    set({
      phase: 'human', board, last, winner: 0, winLine: [], moves, firstMover, relaxed,
      aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo, say: '', thinking: false,
    });
  },

  placeHuman: (pos) => {
    const st = get();
    if (st.phase !== 'human' || st.board[pos] !== EMPTY) return;
    const board = [...st.board]; board[pos] = HUMAN;
    const moves = [...st.moves, pos];
    const role: GoRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
    if (checkWin(board, pos, HUMAN)) {
      noteStreak(st.aiId, 'gomoku', 'lose');
      const winLine = findWinningLine(board, pos, HUMAN) || [];
      noteFreshExperience(st.aiId, `刚才下五子棋我用了${Math.ceil(moves.length / 2)}手赢了你`);
      set({ board, last: pos, moves, winLine, phase: 'over', winner: HUMAN, thinking: true });
      void fetchSay(role, 'lose', pos).then((say) => set({ say, thinking: false }));
      return;
    }
    if (!emptyCells(board).length) {
      noteFreshExperience(st.aiId, '刚才我们下五子棋把整张棋盘下满打成了平局');
      set({ board, last: pos, moves, phase: 'over', winner: 0, thinking: true });
      void fetchSay(role, 'draw', pos).then((say) => set({ say, thinking: false }));
      return;
    }
    set({ board, last: pos, moves, phase: 'ai' });
    setTimeout(() => {
      const cur = get();
      if (cur.phase !== 'ai') return;
      const b2 = [...cur.board];
      const mv = aiMoveWithStyle(b2, cur.relaxed);
      if (mv < 0) { set({ phase: 'over', winner: 0, say: cannedSay('draw', 0) }); return; }
      b2[mv] = AI;
      const m2 = [...cur.moves, mv];
      if (checkWin(b2, mv, AI)) {
        noteStreak(cur.aiId, 'gomoku', 'win');
        const winLine = findWinningLine(b2, mv, AI) || [];
        noteFreshExperience(cur.aiId, `刚才下五子棋你赢了我一局（共${m2.length}手）`);
        set({ board: b2, last: mv, moves: m2, winLine, phase: 'over', winner: AI, thinking: true });
        void fetchSay(role, 'win', mv).then((say) => set({ say, thinking: false }));
        return;
      }
      if (!emptyCells(b2).length) {
        set({ board: b2, last: mv, moves: m2, phase: 'over', winner: 0, thinking: true });
        void fetchSay(role, 'draw', mv).then((say) => set({ say, thinking: false }));
        return;
      }
      set({ board: b2, last: mv, moves: m2, phase: 'human' });
    }, 420);
  },

  undoMove: () => {
    const st = get();
    if (st.phase !== 'human' || st.moves.length < 2) return;
    const nextMoves = st.moves.slice(0, -2);
    const board = new Array(SIZE * SIZE).fill(EMPTY);
    nextMoves.forEach((p, idxMove) => {
      const who = st.firstMover === 'human' ? (idxMove % 2 === 0 ? HUMAN : AI) : (idxMove % 2 === 0 ? AI : HUMAN);
      board[p] = who;
    });
    set({ board, moves: nextMoves, last: nextMoves.length ? nextMoves[nextMoves.length - 1] : -1, winLine: [], winner: 0 });
  },

  reset: () => set({ phase: 'idle', board: [], last: -1, winner: 0, winLine: [], moves: [], say: '', thinking: false }),
}));
