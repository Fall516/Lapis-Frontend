import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { gameMilestone, gameEchoLine } from '../utils/gameMilestone';
import { initOffice, migrateOffice, work, slack, coffee, clockOff, buyItem, type OfficeState } from '../utils/office';

// 《互联网精力有限公司》store：算法管打工状态机，角色(AI)每回合用自己语气念叨一句打工OS——AI 是主角。
interface Conn { baseUrl: string; apiKey: string; model: string }
// echo：二七九〇批·开局冻结的往局回忆行（页面开局经 sessionEcho 取，一班之内字节不变）
export interface OfficeRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string }

function load(aiId: string): OfficeState {
  // 旧存档没有 宣言/任务数/道具 字段 → migrateOffice 补默认值，向后兼容。
  try { const raw = localStorage.getItem('office-' + aiId); if (raw) { const s = JSON.parse(raw); if (typeof s.energy === 'number') return migrateOffice(s); } } catch { /* ignore */ }
  return initOffice();
}
function save(aiId: string, s: OfficeState) { try { localStorage.setItem('office-' + aiId, JSON.stringify(s)); } catch { /* ignore */ } }

// 二二四一批·点评通道经济化：回合事件/状态数值从 system 挪进 user，system 一班内字节稳定；
// 补 conversationKey=bg:office:<aiId>:<sessionKey>——打工每个回合都要念叨一句(全家族最高频之一)，
// 以前每句都整付 1800 字人设；现在同一班共用一条桥接线程，线程里攒着这班的流水账，OS 自带前后文。
async function fetchSay(role: OfficeRole, note: string, s: OfficeState, event: string | undefined, sessionKey: string): Promise<string> {
  const fallback = event || note.replace(/[，,].*$/, '');
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return fallback;
  const system = `你是打工人「${role.name}」。${role.persona ? '关于你：' + role.persona.slice(0, 1800) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}每个回合你会用自己的语气念叨**一句**打工人的内心OS(吐槽/窃喜/摆烂/自我打气都行)，不超过24字。只回这一句，别解释、别引号。`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), ...(sessionKey ? { conversationKey: `bg:office:${role.aiId}:${sessionKey}` } : {}), messages: [{ role: 'user', content: `这一回合发生了：${note}${event ? '；' + event : ''}。你现在的状态——精力${s.energy}/心情${s.mood}/摸鱼${s.slack}。说句话吧` }], maxTokens: 50 }),
      relayTimeoutMs: 12000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return fallback;
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const say = String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
    return say || fallback;
  } catch { return fallback; }
}

type Kind = 'work' | 'slack' | 'coffee' | 'off';

interface OfficeStoreState {
  phase: 'idle' | 'play';
  s: OfficeState;
  busy: boolean;
  note: string; event?: string;
  say: string; thinking: boolean;
  sessionKey: string; // 二二四一批：每班一把桥接会话钥匙
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  startGame: (role: OfficeRole) => void;
  act: (kind: Kind) => void;
  buy: (itemId: string) => void; // 便利店购物(对标原版商品效果)
  reset: () => void;
}

export const useOffice = create<OfficeStoreState>((set, get) => ({
  phase: 'idle', s: initOffice(), busy: false, note: '', event: undefined, say: '', thinking: false, sessionKey: '',
  aiId: '', name: '', color: undefined, persona: undefined, conn: undefined, echo: undefined,

  startGame: (role) => {
    useArcade.getState().recordPlay(role.aiId, 'office'); // 局数入档 + 首次玩留里程碑记忆
    set({ phase: 'play', s: load(role.aiId), busy: false, note: '', event: undefined, say: '', thinking: false, sessionKey: Date.now().toString(36), aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo });
  },

  act: (kind) => {
    const st = get();
    if (st.busy) return;
    const r = kind === 'work' ? work(st.s) : kind === 'slack' ? slack(st.s) : kind === 'coffee' ? coffee(st.s) : clockOff(st.s);
    // 里程碑记忆(零LLM)：第一次干完活成功下班(天数+1=真结算了) → 只记这一次。
    if (kind === 'off' && r.state.day > st.s.day) {
      gameMilestone(st.aiId, `office-firstoff:${st.aiId}`, `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] 在「打工人模拟」里第一次把当天的活干完、按点下班，领到了自己的第一笔小工资。`);
    }
    save(st.aiId, r.state);
    set({ s: r.state, note: r.note, event: r.event, busy: true, thinking: true, say: '' });
    const role: OfficeRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
    void fetchSay(role, r.note, r.state, r.event, st.sessionKey).then((say) => set({ say, thinking: false, busy: false }));
  },

  // 便利店：算法结算效果(咖啡/奶茶/玫瑰/护肝片/摸鱼外挂/请假条)，角色照常念叨一句 OS。
  buy: (itemId) => {
    const st = get();
    if (st.busy) return;
    const r = buyItem(st.s, itemId);
    save(st.aiId, r.state);
    set({ s: r.state, note: r.note, event: r.event, busy: true, thinking: true, say: '' });
    const role: OfficeRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
    void fetchSay(role, r.note, r.state, r.event, st.sessionKey).then((say) => set({ say, thinking: false, busy: false }));
  },

  reset: () => set({ phase: 'idle', s: initOffice(), busy: false, note: '', event: undefined, say: '', thinking: false }),
}));
