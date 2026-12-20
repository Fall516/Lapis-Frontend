import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { doStepRoll, finalScore, scoreLabel, type Dish, type StepResult } from '../utils/cooking';
import { gameMilestone, playerName, gameEchoLine } from '../utils/gameMilestone';

// 《上桌吃饭》store：算法判每步+算满意度，角色当尝饭的伴侣给反馈。
interface Conn { baseUrl: string; apiKey: string; model: string }
// echo：二七九〇批·开局冻结的往局回忆行（页面开局经 sessionEcho 取，「再做一道」同桌同线程沿用不重取）
export interface CookRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string }

// 二二四一批·点评通道经济化：菜名/评分从 system 挪进 user，system 一桌饭内字节稳定；
// 补 conversationKey=bg:cooking:<aiId>:<sessionKey>——「再做一道」不换钥匙，同一桌饭共用一条
// 桥接线程，人设只付一次；线程里攒着前几道菜的成绩，吃后感能接梗（"总算比刚才那盘强"）。
async function fetchFeedback(role: CookRole, dishName: string, score: number, sessionKey: string): Promise<string> {
  const fb = scoreLabel(score);
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return fb;
  const system = `你是尝饭的伴侣「${role.name}」。${role.persona ? '关于你：' + role.persona.slice(0, 1800) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}ta做好一道菜端上桌，你尝一口，然后用自己的语气说**一句**真实的吃后感(好吃就夸、翻车就调侃着安慰)，不超过24字。只回这一句，别解释、别引号。`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), ...(sessionKey ? { conversationKey: `bg:cooking:${role.aiId}:${sessionKey}` } : {}), messages: [{ role: 'user', content: `你们一起做了「${dishName}」，端上桌了。满意度大概 ${score} 分（${fb}）。尝一口，说句话吧` }], maxTokens: 50 }),
      relayTimeoutMs: 12000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return fb;
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const say = String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
    return say || fb;
  } catch { return fb; }
}

interface CookState {
  phase: 'idle' | 'pick' | 'cook' | 'done';
  dish: Dish | null;
  stepIdx: number;
  deltas: number[];
  lastStep: StepResult | null;
  score: number;
  say: string; thinking: boolean;
  sessionKey: string; // 二二四一批：每桌饭一把桥接会话钥匙（「再做一道」沿用）
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  startGame: (role: CookRole) => void;
  chooseDish: (d: Dish) => void;
  doStep: () => void;
  again: () => void;
  reset: () => void;
}

export const useCooking = create<CookState>((set, get) => ({
  phase: 'idle', dish: null, stepIdx: 0, deltas: [], lastStep: null, score: 0, say: '', thinking: false, sessionKey: '',
  aiId: '', name: '', color: undefined, persona: undefined, conn: undefined, echo: undefined,

  startGame: (role) => {
    useArcade.getState().recordPlay(role.aiId, 'cooking'); // 局数入档 + 首次玩留里程碑记忆
    set({ phase: 'pick', dish: null, stepIdx: 0, deltas: [], lastStep: null, score: 0, say: '', thinking: false, sessionKey: Date.now().toString(36), aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo });
  },

  chooseDish: (d) => set({ phase: 'cook', dish: d, stepIdx: 0, deltas: [], lastStep: null, say: '' }),

  doStep: () => {
    const st = get();
    if (st.phase !== 'cook' || !st.dish) return;
    const res = doStepRoll(Math.random());
    const deltas = [...st.deltas, res.delta];
    const isLast = st.stepIdx >= st.dish.steps.length - 1;
    if (isLast) {
      const score = finalScore(deltas);
      set({ deltas, lastStep: res, phase: 'done', score, thinking: true, say: '' });
      // 二六二〇批·记忆补岛：第一盘「光盘」级(≥85)的菜值得被记住——key 不含菜名，
      // 后续再出高分菜由 memInsert 的 source_id 去重，只有头一次留痕（同塔防 td-win 纪律）。
      if (score >= 85) gameMilestone(st.aiId, `cook-top:${st.aiId}`, `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] 和${playerName()}在「一起做饭」端出了一盘「${st.dish.name}」，色香味俱全、直接光盘。`);
      const role: CookRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
      void fetchFeedback(role, st.dish.name, score, st.sessionKey).then((say) => set({ say, thinking: false }));
    } else {
      set({ deltas, lastStep: res, stepIdx: st.stepIdx + 1 });
    }
  },

  again: () => set({ phase: 'pick', dish: null, stepIdx: 0, deltas: [], lastStep: null, score: 0, say: '', thinking: false }),
  reset: () => set({ phase: 'idle', dish: null, stepIdx: 0, deltas: [], lastStep: null, score: 0, say: '', thinking: false }),
}));
