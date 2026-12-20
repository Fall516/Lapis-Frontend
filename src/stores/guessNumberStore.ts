import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { genSecret, judge, parseGuess, isWin, GN_LEN } from '../utils/guessNumber';
import { useArcade } from './arcadeStore';
import { gameEchoLine } from '../utils/gameMilestone';

// 猜数字(1A2B)对局 store：算法(guessNumber.ts)判对错(几A几B)，角色只用自己的性格说句反应话。
// 关键：**从不把秘密数字告诉模型**——只把 A/B 结果给它反应，所以角色既不会作弊也不会漏答案。
interface Conn { baseUrl: string; apiKey: string; model: string }
export interface GuessRow { guess: number[]; a: number; b: number; say?: string; sayLoading?: boolean }
// echo：四六九〇批·开局一取冻结的往局回忆行（页面经 sessionEcho 取，一局内字节不变）
export interface GnRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string }

interface GnState {
  phase: 'idle' | 'playing' | 'won';
  secret: number[];
  guesses: GuessRow[];
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  gaveUp: boolean;
  thinking: boolean;   // 等角色反应中
  err: string | null;
  sessionKey: string;  // 二二四一批：每局一把桥接会话钥匙
  startGame: (role: GnRole) => void;
  submit: (input: string) => void;
  giveUp: () => void;
  reset: () => void;
}

// 无连接/模型失败时的兜底反应：按结果分档、按第几次猜换着说，暖一点、别机械。
const CANNED = {
  win: ['就是这个！你好厉害～', '被你猜中啦，🎉', '对对对，就是它！', '猜中咯，奖励你一个抱抱'],
  close: ['好接近了！就差一点点', '快了快了～再想想', '哎呀，就差临门一脚'],
  warm: ['有点感觉了哦', '嗯，方向对了一些', '慢慢有眉目了呢'],
  cold: ['都不对呀，再想想～', '完全没沾边，哈哈', '换个方向试试嘛'],
};
function cannedSay(a: number, b: number, won: boolean, nth: number): string {
  const pool = won ? CANNED.win : a >= GN_LEN - 1 ? CANNED.close : (a + b) > 0 ? CANNED.warm : CANNED.cold;
  return pool[nth % pool.length];
}

// 让角色对这次猜测说一句反应。**不给秘密**，只给 A/B。失败/无连接 → 兜底。
// 二二四一批·点评通道经济化：这次的 A/B 结果从 system 挪进 user，system 一局内字节稳定；
// 补 conversationKey=bg:guess:<aiId>:<sessionKey>——每猜一次就要说一句(高频)，以前每句整付
// 1800 字人设；现在同一局共用一条桥接线程，线程里攒着ta前几次的猜况，反应能带进度感("越来越近了")。
async function fetchSay(role: GnRole, a: number, b: number, won: boolean, nth: number, sessionKey: string): Promise<string> {
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return cannedSay(a, b, won, nth);
  const system = `你在陪ta玩猜数字：你心里想了一个 ${GN_LEN} 位、各不相同的数字，让ta猜（A=数字对且位置也对，B=数字对但位置不对；${GN_LEN}A 就是全中）。${role.persona ? '关于你：' + role.persona.slice(0, 1800) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}ta每猜一次，你就用自己的语气说**一句**短短的反应（鼓励/调侃/撒娇都行；ta猜中了就替ta高兴，没中就别让ta泄气），**不超过25字**。绝对不要透露答案、不要说出具体哪几个数字对了。只回这一句话本身，不要引号、不要解释。`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), ...(sessionKey ? { conversationKey: `bg:guess:${role.aiId}:${sessionKey}` } : {}), messages: [{ role: 'user', content: `我猜了这次，结果 ${a}A${b}B${won ? '（全中！）' : ''}，你说句话吧` }], maxTokens: 60 }),
      relayTimeoutMs: 12000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return cannedSay(a, b, won, nth);
    const u = res?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const say = String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return say || cannedSay(a, b, won, nth);
  } catch { return cannedSay(a, b, won, nth); }
}

export const useGuessNumber = create<GnState>((set, get) => ({
  phase: 'idle', secret: [], guesses: [], aiId: '', name: '', color: undefined, persona: undefined, conn: undefined,
  gaveUp: false, thinking: false, err: null, sessionKey: '',

  startGame: (role) => {
    useArcade.getState().recordPlay(role.aiId, 'guess');
    set({
      phase: 'playing', secret: genSecret(), guesses: [],
      aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo,
      gaveUp: false, thinking: false, err: null, sessionKey: Date.now().toString(36),
    });
  },

  submit: (input) => {
    const st = get();
    if (st.phase !== 'playing') return;
    const parsed = parseGuess(input);
    if ('error' in parsed) { set({ err: parsed.error }); return; }
    const guess = parsed.digits;
    const { a, b } = judge(st.secret, guess);
    const won = isWin({ a });
    if (won) useArcade.getState().award(st.aiId, 'guess-win');
    const role: GnRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
    const row: GuessRow = { guess, a, b, sayLoading: true };
    const rows = [...st.guesses, row];
    const myIdx = rows.length - 1;
    set({ guesses: rows, err: null, phase: won ? 'won' : 'playing', thinking: true });
    void fetchSay(role, a, b, won, myIdx, st.sessionKey).then((say) => {
      set((s) => ({
        guesses: s.guesses.map((r, i) => (i === myIdx ? { ...r, say, sayLoading: false } : r)),
        thinking: s.guesses.some((r, i) => i !== myIdx && r.sayLoading) ? s.thinking : false,
      }));
    });
  },

  giveUp: () => { if (get().phase === 'playing') set({ phase: 'won', gaveUp: true, thinking: false }); },

  reset: () => set({ phase: 'idle', secret: [], guesses: [], gaveUp: false, thinking: false, err: null }),
}));
