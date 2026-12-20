import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { DEFAULT_POOLS, normalizePools, drawSpread, spreadText, type CardPools, type Draw, type DimKey } from '../utils/destinyCards';
import { gameEchoLine } from '../utils/gameMilestone';

// 《命运牌阵》store：算法抽牌+存牌库(可本地自定义)，角色(AI)把抽到的四张牌串成一个故事开场——AI 当讲故事的人。
interface Conn { baseUrl: string; apiKey: string; model: string }
// echo：四六九〇批·开场一取冻结的往局回忆行（页面经 sessionEcho 取，同场连抽字节不变）
export interface DestinyRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string }

const POOLS_KEY = 'destiny-pools';
function loadPools(): CardPools {
  try { const raw = localStorage.getItem(POOLS_KEY); if (raw) return normalizePools(JSON.parse(raw)); } catch { /* ignore */ }
  return normalizePools(null);
}
function savePools(p: CardPools) { try { localStorage.setItem(POOLS_KEY, JSON.stringify(p)); } catch { /* ignore */ } }

// 二二四一批·点评通道经济化：抽到的四张牌从 system 挪进 user，system 一场内字节稳定；
// 补 conversationKey=bg:destiny:<aiId>:<sessionKey>——一场里"再抽一次"是常态动线，以前每抽
// 都整付 2200 字人设；现在同场连抽共用一条桥接线程，人设只付一次，讲故事的人还记得上一抽，
// 能刻意换个不一样的开场。
async function fetchReading(role: DestinyRole, draw: Draw, sessionKey: string): Promise<string> {
  const fallback = `命运给了你们这样一段开头——在${draw.spacetime}，一个${draw.identity}，心里装着「${draw.motif}」。然后，${draw.variable}。接下来会怎样，就看你们自己了。`;
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return fallback;
  const system = `你是「${role.name}」。${role.persona ? '关于你：' + role.persona.slice(0, 2200) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}你们在玩命运牌阵：它每次抽出四张牌(时空/母题/身份/变数)当故事的种子，你用自己的语气把这四张牌串成一个**引人入胜的故事开场/穿越设定**（3~5句）：把"你"和ta都放进这个故事里，末尾留一个钩子，让你们能接着往下走。直接讲故事，别分点、别解释牌面、别说"根据牌面"。`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), ...(sessionKey ? { conversationKey: `bg:destiny:${role.aiId}:${sessionKey}` } : {}), messages: [{ role: 'user', content: `这次抽到——\n【时空】${draw.spacetime}\n【母题】${draw.motif}\n【身份】${draw.identity}\n【变数】${draw.variable}\n\n翻开牌，讲我们的故事开场吧` }], maxTokens: 460 }),
      relayTimeoutMs: 20000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return fallback;
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const t = String(res?.text || '').trim();
    return t || fallback;
  } catch { return fallback; }
}

interface DestinyState {
  phase: 'idle' | 'play';
  pools: CardPools;
  draw: Draw | null;
  drawing: boolean;
  reading: string; thinking: boolean;
  sessionKey: string; // 二二四一批：每场一把桥接会话钥匙（同场连抽共线）
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  startGame: (role: DestinyRole) => void;
  shuffle: () => void;
  addCard: (dim: DimKey, text: string) => void;
  removeCard: (dim: DimKey, i: number) => void;
  resetPools: () => void;
  reset: () => void;
}

export const useDestiny = create<DestinyState>((set, get) => ({
  phase: 'idle', pools: loadPools(), draw: null, drawing: false, reading: '', thinking: false, sessionKey: '',
  aiId: '', name: '', color: undefined, persona: undefined, conn: undefined,

  startGame: (role) => {
    useArcade.getState().recordPlay(role.aiId, 'destiny'); // 局数入档 + 首次玩留里程碑记忆
    set({ phase: 'play', draw: null, drawing: false, reading: '', thinking: false, sessionKey: Date.now().toString(36), aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo });
  },

  shuffle: () => {
    const st = get();
    if (st.drawing) return;
    set({ drawing: true, reading: '', thinking: false, draw: null });
    // 洗牌翻牌动画 ~0.9s
    setTimeout(() => {
      const cur = get();
      if (!cur.drawing) return;
      const draw = drawSpread(cur.pools);
      set({ drawing: false, draw, thinking: true });
      const role: DestinyRole = { aiId: cur.aiId, name: cur.name, color: cur.color, persona: cur.persona, conn: cur.conn, echo: cur.echo };
      void fetchReading(role, draw, cur.sessionKey).then((reading) => set({ reading, thinking: false }));
    }, 900);
  },

  addCard: (dim, text) => {
    const t = text.trim(); if (!t) return;
    const st = get(); if (st.pools[dim].includes(t)) return;
    const pools = { ...st.pools, [dim]: [...st.pools[dim], t] };
    savePools(pools); set({ pools });
  },
  removeCard: (dim, i) => {
    const st = get();
    const pools = { ...st.pools, [dim]: st.pools[dim].filter((_, idx) => idx !== i) };
    savePools(pools); set({ pools });
  },
  resetPools: () => { savePools(DEFAULT_POOLS); set({ pools: normalizePools(null) }); },

  reset: () => set({ phase: 'idle', draw: null, drawing: false, reading: '', thinking: false }),
}));

export { spreadText };
