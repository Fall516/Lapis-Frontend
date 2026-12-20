import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { initPond, step, addSpecies, diffEvent, pondSummary, type Pond, type SpeciesKey } from '../utils/ecosystem';
import { ECO_SAVE_KEY, ECO_HISTORY_MAX, encodeEcoSnapshot, decodeEcoSnapshot, worthSaving, type EcoSnapshot, type EcoHistoryItem } from '../utils/ecoSave';
import { gameMilestone, playerName, gameEchoLine } from '../utils/gameMilestone';

// 《瓶中生态》store：算法推演食物链，角色只在"出大事"(灭绝/爆发)时点评一句——省token。
interface Conn { baseUrl: string; apiKey: string; model: string }
// echo：二七九〇批·开局冻结的往局回忆行（页面开局经 sessionEcho 取，随瓶存续续瓶不重取）
export interface EcoRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string }

// 二二四一批·点评通道经济化（轻游戏家族，与一一五一批三大件同款纪律）：
// ①动静分离——事件/数量从 system 挪进 user，system 一局内字节稳定（订阅桥接可续线、中转站前缀缓存能命中）；
// ②补 conversationKey=bg:eco:<aiId>:<sessionKey>——以前每次点评都开新会话整付 1800 字人设，
//   现在同一瓶共用一条线程，后续点评只发事件行；桥接线程还攒下本瓶事件史，点评自带前后文。
async function fetchObserve(role: EcoRole, event: string, p: Pond, sessionKey: string): Promise<string> {
  const fb = event;
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return fb;
  const system = `你和ta在观察一个瓶中的小生态。你是「${role.name}」。${role.persona ? '关于你：' + role.persona.slice(0, 1800) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}生态瓶出大事的时候，你会用自己的语气说**一句**观察感想(感慨/心疼/好奇/调侃都行)，不超过24字。只回这一句，别解释、别引号。`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), ...(sessionKey ? { conversationKey: `bg:eco:${role.aiId}:${sessionKey}` } : {}), messages: [{ role: 'user', content: `刚刚发生：${event}。此刻数量——${pondSummary(p)}。说句话吧` }], maxTokens: 50 }),
      relayTimeoutMs: 12000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return fb;
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const say = String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
    return say || fb;
  } catch { return fb; }
}

// ── 二〇五一批·续瓶存档 ──
// 病根：页面卸载钩子原来直接 reset()——切页/误触返回/更新重载=整瓶清零零提示。
// 现在 tick/seed/startGame 写穿 localStorage 小快照（不存 conn/persona，恢复时从角色表重建）；
// 卸载走 suspend()（只归 idle 不弃档），「换人/重来」按钮才是 reset()（明确弃档，连存档一起清）。
function saveEcoSnapshot(pond: Pond, aiId: string, name: string, color?: string, sessionKey?: string, history?: EcoHistoryItem[], echo?: string) {
  try {
    if (!worthSaving(pond)) return;
    localStorage.setItem(ECO_SAVE_KEY, encodeEcoSnapshot({ pond, aiId, name, color, savedAt: Date.now(), sessionKey, history: history && history.length ? history : undefined, echo }));
  } catch { /* 存不了就算了，不挡玩 */ }
}

/** 入口"继续上一瓶"卡用：有合法存档返回快照，否则 null。 */
export function savedEcoSnapshot(): EcoSnapshot | null {
  try { return decodeEcoSnapshot(localStorage.getItem(ECO_SAVE_KEY)); } catch { return null; }
}

interface EcoState {
  phase: 'idle' | 'play';
  pond: Pond;
  running: boolean;
  event: string;
  say: string; thinking: boolean;
  sessionKey: string; // 二二四一批：每瓶一把桥接会话钥匙（随快照存续）
  history: EcoHistoryItem[]; // 二三四一批：瓶史（近几条大事，新→旧，随快照存续）
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  startGame: (role: EcoRole) => void;
  resume: (role: EcoRole) => boolean;
  tick: () => void;
  seed: (key: SpeciesKey) => void;
  toggleRun: () => void;
  suspend: () => void;
  reset: () => void;
}

export const useEcosystem = create<EcoState>((set, get) => ({
  phase: 'idle', pond: initPond(), running: false, event: '', say: '', thinking: false, sessionKey: '', history: [],
  aiId: '', name: '', color: undefined, persona: undefined, conn: undefined, echo: undefined,

  startGame: (role) => {
    useArcade.getState().recordPlay(role.aiId, 'ecosystem'); // 局数入档 + 首次玩留里程碑记忆
    try { localStorage.removeItem(ECO_SAVE_KEY); } catch { /* 换瓶=旧档作废 */ }
    set({ phase: 'play', pond: initPond(), running: false, event: '', say: '', thinking: false, sessionKey: Date.now().toString(36), history: [], aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo });
  },

  // 续上一瓶：pond 从存档回来，persona/conn 用调用方刚从角色表重建的新值（存档里刻意没有它们）；
  // echo 从存档原样还原不重取（二七九〇批：续瓶点评的 system 与原线程字节一致）。
  resume: (role) => {
    const snap = savedEcoSnapshot();
    if (!snap || snap.aiId !== role.aiId) return false;
    set({ phase: 'play', pond: snap.pond, running: false, event: '', say: '', thinking: false, sessionKey: snap.sessionKey || Date.now().toString(36), history: snap.history || [], aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: snap.echo });
    return true;
  },

  tick: () => {
    const st = get();
    if (st.phase !== 'play') return;
    const next = step(st.pond);
    const event = diffEvent(st.pond, next);
    // 瓶史：出大事才记一条（新→旧，封顶 ECO_HISTORY_MAX），随快照存续
    const history = event ? [{ tick: next.tick, text: event }, ...st.history].slice(0, ECO_HISTORY_MAX) : st.history;
    set({ pond: next, event, history });
    saveEcoSnapshot(next, st.aiId, st.name, st.color, st.sessionKey, history, st.echo);
    // 二六二〇批·记忆补岛：瓶子养满一百回合且三族俱全，值得被记住。
    // 只在跨过100那一拍触发（续瓶回来 tick 已≥100 不会重触发；重开新瓶再养到100由 memInsert 的 source_id 去重兜底）。
    if (st.pond.tick < 100 && next.tick >= 100 && next.algae > 0 && next.small > 0 && next.big > 0) {
      gameMilestone(st.aiId, `eco100:${st.aiId}`, `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] 和${playerName()}把「瓶中生态」养到了第100回合，藻、小鱼、大鱼一族都没灭。`, 4);
    }
    if (event) {
      set({ thinking: true, say: '' });
      const role: EcoRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
      void fetchObserve(role, event, next, st.sessionKey).then((say) => set({ say, thinking: false }));
    }
  },

  seed: (key) => {
    const st = get();
    const n = key === 'algae' ? 20 : key === 'small' ? 10 : 2;
    const next = addSpecies(st.pond, key, n);
    set({ pond: next });
    if (st.phase === 'play') saveEcoSnapshot(next, st.aiId, st.name, st.color, st.sessionKey, st.history, st.echo);
  },

  toggleRun: () => set((s) => ({ running: !s.running })),
  // 挂起：离开页面时用——只归 idle 停计时，存档留着给「继续上一瓶」。
  suspend: () => set({ phase: 'idle', pond: initPond(), running: false, event: '', say: '', thinking: false, history: [] }),
  // 弃档：「换人/重来」按钮用——内存与存档一起清，这才是真放生。
  reset: () => {
    try { localStorage.removeItem(ECO_SAVE_KEY); } catch { /* ignore */ }
    set({ phase: 'idle', pond: initPond(), running: false, event: '', say: '', thinking: false, history: [] });
  },
}));
