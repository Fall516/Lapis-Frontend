import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { initTowers, totalDps, makeWave, resolveTick, waveClearBonus, TOWERS, BASE_HP, MAX_WAVE, START_COINS, type Enemy, type Towers } from '../utils/towerdef';
import { useArcade } from './arcadeStore';
import { gameMilestone, playerName, gameEchoLine } from '../utils/gameMilestone';
import { TD_SAVE_KEY, decodeTdSnapshot, encodeTdSnapshot } from '../utils/tdSave';

// 《字里塔防》store：算法管怪波/伤害/漏怪，角色只在过波/失败/通关时喊一句。
interface Conn { baseUrl: string; apiKey: string; model: string }
// echo：二七九〇批·开局冻结的往局回忆行（页面开局经 sessionEcho 取，随档存续续守不重取）
export interface TdRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string }
type Kind = 'arrow' | 'cannon';
type Moment = 'clear' | 'lose' | 'win';

// 二二四一批·点评通道经济化：战况(situ)从 system 挪进 user（user 本来就带，system 里是纯重复），
// system 一局内字节稳定；补 conversationKey=bg:towerdef:<aiId>:<sessionKey>——一局最多十来次喊话
// (每波+胜负)共用一条桥接线程，人设只付一次，线程里还攒着前几波的战况，喊话自带前后文。
async function fetchSay(role: TdRole, moment: Moment, wave: number, sessionKey: string): Promise<string> {
  const fb = moment === 'win' ? '守住了！我们赢啦' : moment === 'lose' ? '基地破了…下次再来' : `第 ${wave} 波挡下来了！`;
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return fb;
  const situ = moment === 'win' ? '你们撑过了所有怪潮，通关了' : moment === 'lose' ? '基地被怪攻破了' : `刚挡下第 ${wave} 波怪`;
  const system = `你在陪ta玩文字塔防。你是「${role.name}」。${role.persona ? '关于你：' + role.persona.slice(0, 1800) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}过波/通关/失守的时候，你用自己的语气喊**一句**(助威/庆祝/懊恼都行)，不超过22字。只回这一句，别解释、别引号。`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), ...(sessionKey ? { conversationKey: `bg:towerdef:${role.aiId}:${sessionKey}` } : {}), messages: [{ role: 'user', content: `（${situ}）说句话吧` }], maxTokens: 50 }),
      relayTimeoutMs: 12000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return fb;
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const say = String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    return say || fb;
  } catch { return fb; }
}

interface TdState {
  phase: 'idle' | 'build' | 'wave' | 'over' | 'win';
  wave: number; baseHP: number; coins: number;
  towers: Towers; enemies: Enemy[]; queue: Enemy[]; spawnTimer: number; idc: number;
  say: string; thinking: boolean; flash: string;
  sessionKey: string; // 二二四一批：每局一把桥接会话钥匙
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  startGame: (role: TdRole) => void;
  build: (k: Kind) => void;
  startWave: () => void;
  tick: () => void;
  /** 二三四四批·挂起：离开页面用——只停内存对局，存档留着给「接着守」。 */
  suspend: () => void;
  /** 二三四四批·续守：存档对上 aiId 才续，conn/persona 用调用方刚重建的新值。 */
  resume: (role: TdRole) => boolean;
  reset: () => void;
}

// ── 二三四四批·中途续守 ──
// 守到第七八波要十来分钟，以前页面卸载 reset 直接清光。塔防天然稳定点=波间「备战」
// （场上无怪、无出怪队列），只在备战拍存档；波进行中不存，续守从整波开头打。
// wave>1 才留档（第一波还没打=没有可丢的进度）；打输/通关/「重来」即清。
export function savedTdSnapshot() {
  try { return decodeTdSnapshot(localStorage.getItem(TD_SAVE_KEY)); } catch { return null; }
}
function clearTdSave() {
  try { localStorage.removeItem(TD_SAVE_KEY); } catch { /* ignore */ }
}
function saveTdNow(s: TdState) {
  if (s.phase !== 'build' || s.wave <= 1) return;
  try {
    localStorage.setItem(TD_SAVE_KEY, encodeTdSnapshot({ wave: s.wave, baseHP: s.baseHP, coins: s.coins, towers: s.towers, aiId: s.aiId, name: s.name, color: s.color, sessionKey: s.sessionKey, echo: s.echo, savedAt: Date.now() }));
  } catch { /* 存不了就算了，不挡玩 */ }
}

export const useTowerDef = create<TdState>((set, get) => ({
  phase: 'idle', wave: 1, baseHP: BASE_HP, coins: START_COINS, towers: initTowers(), enemies: [], queue: [], spawnTimer: 0, idc: 1,
  say: '', thinking: false, flash: '', sessionKey: '',
  aiId: '', name: '', color: undefined, persona: undefined, conn: undefined, echo: undefined,

  startGame: (role) => { useArcade.getState().recordPlay(role.aiId, 'towerdef'); clearTdSave(); set({ phase: 'build', wave: 1, baseHP: BASE_HP, coins: START_COINS, towers: initTowers(), enemies: [], queue: [], spawnTimer: 0, idc: 1, say: '', thinking: false, flash: '', sessionKey: Date.now().toString(36), aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo }); },

  build: (k) => {
    const st = get(); const cost = TOWERS[k].cost;
    if (st.phase === 'over' || st.phase === 'win' || st.coins < cost) return;
    set({ coins: st.coins - cost, towers: { ...st.towers, [k]: st.towers[k] + 1 } });
    saveTdNow(get()); // 备战期买塔也写穿（wave>1才留档）
  },

  startWave: () => {
    const st = get();
    if (st.phase !== 'build') return;
    set({ phase: 'wave', queue: makeWave(st.wave, st.idc), idc: st.idc + (3 + st.wave), spawnTimer: 0, enemies: [], flash: '' });
  },

  tick: () => {
    const st = get();
    if (st.phase !== 'wave') return;
    let queue = st.queue, enemies = st.enemies, spawnTimer = st.spawnTimer;
    // 放怪：每 2 回合放一只
    if (queue.length && spawnTimer <= 0) { enemies = [...enemies, queue[0]]; queue = queue.slice(1); spawnTimer = 2; }
    else spawnTimer = Math.max(0, spawnTimer - 1);
    const r = resolveTick(enemies, totalDps(st.towers), st.baseHP);
    const coins = st.coins + r.coins;
    const role: TdRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
    if (r.baseHP <= 0) {
      set({ phase: 'over', enemies: r.enemies, queue: [], baseHP: 0, coins, thinking: true, say: '' });
      clearTdSave(); // 守输了=档作废
      void fetchSay(role, 'lose', st.wave, st.sessionKey).then((say) => set({ say, thinking: false }));
      return;
    }
    if (!queue.length && r.enemies.length === 0) {
      // 本波清完
      const bonus = waveClearBonus(st.wave);
      if (st.wave >= MAX_WAVE) {
        useArcade.getState().award(st.aiId, 'td-win');
        // 里程碑记忆(零LLM)：第一次通关塔防(source_id 幂等，只留一次)。
        gameMilestone(st.aiId, `td-win:${st.aiId}`, `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] 和${playerName()}一起玩「字里塔防」，第一次守住了全部怪潮、成功通关。`);
        set({ phase: 'win', enemies: [], coins: coins + bonus, baseHP: r.baseHP, thinking: true, say: '' });
        clearTdSave(); // 通关=档作废
        void fetchSay(role, 'win', st.wave, st.sessionKey).then((say) => set({ say, thinking: false }));
      } else {
        set({ phase: 'build', enemies: [], queue: [], coins: coins + bonus, baseHP: r.baseHP, wave: st.wave + 1, flash: `第 ${st.wave} 波清完！+${bonus}💰`, thinking: true, say: '' });
        saveTdNow(get()); // 波间备战拍写穿
        void fetchSay(role, 'clear', st.wave, st.sessionKey).then((say) => set({ say, thinking: false }));
      }
      return;
    }
    set({ enemies: r.enemies, queue, spawnTimer, baseHP: r.baseHP, coins });
  },

  // 挂起：只停内存对局（备战各拍已写穿），回来走 resume 续
  suspend: () => set({ phase: 'idle', enemies: [], queue: [], say: '', thinking: false, flash: '' }),

  resume: (role) => {
    const snap = savedTdSnapshot();
    if (!snap || snap.aiId !== role.aiId) return false;
    set({
      phase: 'build', wave: snap.wave, baseHP: snap.baseHP, coins: snap.coins, towers: { ...snap.towers },
      enemies: [], queue: [], spawnTimer: 0, idc: 1, say: '', thinking: false, flash: `续守：第 ${snap.wave} 波备战中`,
      sessionKey: snap.sessionKey || Date.now().toString(36),
      // echo 从存档原样还原不重取（二七九〇批：续守喊话的 system 与原线程字节一致）
      aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: snap.echo,
    });
    return true;
  },

  // 弃档：「重来」按钮用——内存与存档一起清
  reset: () => { clearTdSave(); set({ phase: 'idle', enemies: [], queue: [], say: '', thinking: false, flash: '' }); },
}));
