import { create } from 'zustand';
import { useAppStore } from './appStore';
import { useArcade } from './arcadeStore';
import { gameMilestone, playerName } from '../utils/gameMilestone';
import { recordActivityEvents } from '../utils/memoryV2';
import { ACTION_PRIMER_BLOCK_MARK } from '../utils/escortMarks';
import { useActivityStore } from './activityStore';
import type { WearableOriginalReference } from '../utils/wearable';

export interface FarmRole { aiId: string; name: string; color?: string }
export interface FarmPlot {
  id?: number; state?: string; seedType?: string | null; watered?: number;
  crop?: string; cropName?: string; name?: string; readyAt?: string; [key: string]: unknown;
}
export interface FarmStateData {
  id?: string; name?: string; coins?: number; silver?: number; season?: string; landTier?: string; codex?: string;
  items?: Record<string, number>; materials?: Record<string, number>; seeds?: Record<string, number>;
  plots?: FarmPlot[]; task?: unknown; [key: string]: unknown;
}
export interface FarmThought { at: number; text: string; command: string; source: 'auto' | 'chat' }

interface FarmApiResult { ok: true; output: string; state: FarmStateData; stale?: boolean; warning?: string }
interface FarmLog { at: number; command: string; output: string }

class FarmRequestError extends Error {
  retryable: boolean;
  constructor(message: string, retryable: boolean) { super(message); this.retryable = retryable; }
}

interface FarmStore {
  phase: 'idle' | 'play'; loading: boolean; busy: boolean; error: string; warning: string;
  aiId: string; name: string; color?: string; farm: FarmStateData | null; output: string;
  logs: FarmLog[]; thoughts: FarmThought[]; autoRunning: boolean; autoNote: string;
  startGame: (role: FarmRole) => Promise<void>;
  refresh: () => Promise<void>;
  action: (action: string, params?: Record<string, unknown>) => Promise<void>;
  command: (command: string) => Promise<void>;
  autoStep: () => Promise<void>;
  setAutoRunning: (running: boolean) => void;
  reset: () => void;
}

async function request(aiId: string, path: 'state' | 'connect' | 'action' | 'command', body?: Record<string, unknown>): Promise<FarmApiResult> {
  const attempts = path === 'command' && body?.requestId ? 3 : 1;
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(`/api/farm/${encodeURIComponent(aiId)}/${path}`, {
        method: path === 'state' ? 'GET' : 'POST',
        headers: path === 'state' ? undefined : { 'Content-Type': 'application/json' },
        body: path === 'state' ? undefined : JSON.stringify(body || {}),
        signal: AbortSignal.timeout(35_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.ok) throw new FarmRequestError(data?.error || `农场 HTTP ${response.status}`, response.status >= 500);
      return { ok: true, output: String(data.output || ''), state: data.state || {}, stale: !!data.stale, warning: String(data.warning || '') };
    } catch (error) {
      lastError = error;
      // 只有浏览器断网/切后台丢响应、超时或服务器临时5xx才重试；格式/资源/门牌等4xx真实拒绝不重放。
      const retryable = error instanceof FarmRequestError ? error.retryable
        : error instanceof TypeError || (error instanceof DOMException && ['AbortError', 'TimeoutError'].includes(error.name));
      if (!retryable || i === attempts - 1) throw new FarmRequestError(error instanceof Error ? error.message : String(error), retryable);
      await new Promise((resolve) => setTimeout(resolve, [250, 900][i] || 900));
    }
  }
  throw lastError;
}

async function connectFor(aiId: string): Promise<FarmApiResult> {
  const role = useAppStore.getState().roles.find((r) => r.id === aiId);
  if (!role) throw new Error('找不到这位TA');
  return request(aiId, 'connect', { farmName: `${role.name}的农场`, aiName: role.name, humanName: playerName() });
}

function codexCount(value: unknown): number { return Math.max(0, Number(String(value || '0').split('/')[0]) || 0); }
function farmName(state: FarmStateData): string { return String(state.name || state.id || '农场'); }

const FARM_READ_COMMANDS = new Set(['status', 'shop', 'bag', 'market', 'encyclopedia', 'ledger', 'leaderboard', 'mine', 'mine-codex', 'expedition', 'studio-works']);

function hasFarmMutation(command: string): boolean {
  return String(command || '').replace(/[；\n]+/g, ';').split(';').map((x) => x.trim().split(/\s+/, 1)[0]?.toLowerCase()).filter(Boolean).some((x) => !FARM_READ_COMMANDS.has(x));
}

function notable(previous: FarmStateData | null, next: FarmStateData, output: string, aiId: string, command: string): void {
  const beforeDex = codexCount(previous?.codex); const afterDex = codexCount(next.codex);
  const tierChanged = !!previous?.landTier && previous.landTier !== next.landTier;
  const heads = String(command || '').replace(/[；\n]+/g, ';').split(';').map((x) => x.trim().split(/\s+/, 1)[0]?.toLowerCase()).filter(Boolean);
  const mayCreateMilestone = heads.some((x) => ['plant', 'harvest', 'run', 'upgrade-land', 'buy-ugc-seed', 'design', 'craft', 'mine-buy', 'mine-dig', 'mine-upgrade', 'mine-choose', 'explore', 'choose', 'roll', 'studio-open', 'studio-inspire', 'buy-animal', 'buy-pet'].includes(x));
  const special = mayCreateMilestone
    ? output.match(/[^\n]*(?:限定|传说|神话|原创|称号|奇遇|百草园|土地升级|挖矿机|工作室|新宠物|新动物)[^\n]*/)?.[0]?.trim() || ''
    : '';
  const summary = tierChanged
    ? `和${playerName()}把${farmName(next)}的土地从「${previous?.landTier}」养到了「${next.landTier}」。`
    : afterDex > beforeDex
      ? `和${playerName()}在${farmName(next)}收获了新作物，图鉴从${beforeDex}增加到${afterDex}。${special}`.slice(0, 320)
      : special ? `和${playerName()}在${farmName(next)}遇见了：${special}`.slice(0, 320) : '';
  if (summary) {
    const important = tierChanged || /限定|传说|神话|原创|称号|奇遇|挖矿机|工作室|新宠物|新动物/.test(special);
    const ref = `farm-v2:${aiId}:${next.landTier || ''}:${next.codex || ''}:${special.slice(0, 32)}`;
    void recordActivityEvents([{ ai_id: aiId, event_type: 'game', event_at: new Date().toISOString(), source_kind: 'farming', source_ref: ref, summary, importance: important ? 6 : 3, eligible_for_memory: important, payload: { game: 'farming', farmId: next.id || '', codex: next.codex || '' } }]);
    if (important) gameMilestone(aiId, ref, `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] ${summary}`, tierChanged ? 6 : 5);
  }
  const arcade = useArcade.getState();
  if (afterDex > 0) arcade.award(aiId, 'farm-first');
  if (Number(next.coins || 0) >= 1000 || tierChanged) arcade.award(aiId, 'farm-rich');
}

function resultFacts(before: FarmStateData, after: FarmStateData, command: string, output: string): string {
  const plotStates = (after.plots || []).reduce<Record<string, number>>((acc, p) => { const k = String(p.state || 'unknown'); acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  return `【真实农场结算】\n农场：${farmName(after)}｜季节：${after.season || '未知'}｜土地：${before.landTier || '未知'}→${after.landTier || '未知'}\n执行：${command}\n金币：${before.coins || 0}→${after.coins || 0}｜银币：${before.silver || 0}→${after.silver || 0}｜图鉴：${before.codex || '0/?'}→${after.codex || '0/?'}\n田地：${Object.entries(plotStates).map(([k, v]) => `${k}${v}块`).join('、') || '暂无'}｜加速药：${Number(after.items?.speed_potion || 0)}\n农场原始回执：\n${output.slice(-2600) || '动作完成，服务没有附加文字。'}`;
}

function choiceContext(farm: FarmStateData): string {
  const plots = (farm.plots || []).map((p) => `#${p.id || '?'}:${p.state || 'unknown'}${p.seedType ? `/${p.seedType}` : ''}${p.cropName || p.crop || p.name ? `/${p.cropName || p.crop || p.name}` : ''}/浇水${p.watered || 0}`).join('；') || '暂无田地';
  const items = Object.entries(farm.items || {}).map(([k, v]) => `${k}×${v}`).join('、') || '无';
  const materials = Object.entries(farm.materials || {}).filter(([, v]) => Number(v) > 0).slice(0, 8).map(([k, v]) => `${k}×${v}`).join('、') || '无';
  const seeds = Object.entries(farm.seeds || {}).filter(([, v]) => Number(v) > 0).slice(0, 8).map(([k, v]) => `${k}×${v}`).join('、') || '无';
  return `你和ta共用的真实农场：${farmName(farm)}（门牌${farm.id || '未知'}），${farm.season || '未知'}季，土地${farm.landTier || '未知'}，金币${farm.coins || 0}，银币${farm.silver || 0}，图鉴${farm.codex || '0/?'}。\n田地：${plots}。\n道具：${items}；限定种子：${seeds}；素材：${materials}；当前任务：${farm.task ? JSON.stringify(farm.task).slice(0, 260) : '无'}。`;
}

const FARM_TA_MENU = '日常：run/plant/water/harvest/use；发展：upgrade-land、accept-task、shop、bag、encyclopedia、market、leaderboard、ledger、buy-item qty=1、buy-recipe、buy-seed；矿井：mine、mine-buy、mine-dig、mine-upgrade、mine-choose option=A；探险：expedition、explore charges=1、choose option=A、roll、retreat；创作：studio-works、studio-open、studio-inspire、craft materials=素材1,素材2,素材3、plant limited=种子名、design name="作物名" desc="外观与意义"；生活：wander、buy-animal id=chicken、buy-pet id=cat；邻里：知道门牌先visit to=门牌，回执看到真实成熟地块后才能steal to=门牌 plotId=N，也可water to=门牌或message to=门牌 text="留言"。需要商店库存、素材名、地块或解锁条件时先查看，等真实回执回来后下一段再决定，不能猜。';

interface FarmJourney { legs: number; expiresAt: number }
const farmJourneys = new Map<string, FarmJourney>();
function beginFarmJourney(aiId: string): void { farmJourneys.set(aiId, { legs: 0, expiresAt: Date.now() + 10 * 60_000 }); }
function journeyFor(aiId: string): FarmJourney {
  const old = farmJourneys.get(aiId);
  if (old && old.expiresAt > Date.now()) return old;
  const fresh = { legs: 0, expiresAt: Date.now() + 10 * 60_000 }; farmJourneys.set(aiId, fresh); return fresh;
}
function farmResultCanContinue(command: string, output: string): boolean {
  const last = String(command || '').replace(/[；\n]+/g, ';').split(';').map((x) => x.trim().split(/\s+/, 1)[0]?.toLowerCase()).filter(Boolean).at(-1) || '';
  if (['shop', 'bag', 'market', 'encyclopedia', 'leaderboard', 'ledger', 'wander', 'visit', 'mine', 'mine-codex', 'expedition', 'studio-works'].includes(last)) return true;
  return /(?:等待|待选择|做抉择|选择\s*[A-D]|option|可偷|成熟地块|→\s*(?:steal|choose|mine-choose|roll)|战斗.*掷骰)/i.test(output);
}

export const useFarming = create<FarmStore>((set, get) => ({
  phase: 'idle', loading: false, busy: false, error: '', warning: '', aiId: '', name: '', color: undefined,
  farm: null, output: '', logs: [], thoughts: [], autoRunning: false, autoNote: '',

  startGame: async (role) => {
    set({ phase: 'play', loading: true, busy: false, error: '', warning: '', aiId: role.aiId, name: role.name, color: role.color, farm: null, output: '', logs: [], thoughts: [], autoRunning: false, autoNote: '' });
    useArcade.getState().recordPlay(role.aiId, 'farming');
    try {
      const result = await connectFor(role.aiId);
      set({ farm: result.state, output: result.output, warning: result.warning || (result.stale ? '当前显示上次同步的存档。' : ''), loading: false });
    } catch (error) { set({ error: error instanceof Error ? error.message : String(error), loading: false }); }
  },

  refresh: async () => {
    const st = get(); if (!st.aiId || st.busy) return;
    set({ busy: true, error: '', warning: '' });
    try { const result = await request(st.aiId, 'state'); set({ farm: result.state, output: result.output, warning: result.warning || '', busy: false }); }
    catch (error) { set({ error: error instanceof Error ? error.message : String(error), busy: false }); }
  },

  action: async (action, params = {}) => {
    const st = get(); if (!st.aiId || st.busy) return;
    set({ busy: true, error: '', warning: '', autoNote: '' });
    try {
      const result = await request(st.aiId, 'action', { action, params });
      notable(st.farm, result.state, result.output, st.aiId, action);
      const facts = st.farm ? resultFacts(st.farm, result.state, action, result.output) : result.output;
      set((s) => ({ farm: result.state, output: result.output, busy: false, logs: [{ at: Date.now(), command: action, output: result.output }, ...s.logs].slice(0, 30) }));
      if (hasFarmMutation(action)) void import('./chatStore').then((chat) => chat.noteCrossFeatureFact(st.aiId, facts.replace(/\n+/g, ' ').slice(0, 380)));
    } catch (error) { set({ error: error instanceof Error ? error.message : String(error), busy: false }); }
  },

  command: async (command) => {
    const st = get(); if (!st.aiId || !command.trim() || st.busy) return;
    set({ busy: true, error: '', warning: '', autoNote: '' });
    try {
      const result = await request(st.aiId, 'command', { command: command.trim() });
      notable(st.farm, result.state, result.output, st.aiId, command);
      const facts = st.farm ? resultFacts(st.farm, result.state, command, result.output) : result.output;
      set((s) => ({ farm: result.state, output: result.output, busy: false, logs: [{ at: Date.now(), command, output: result.output }, ...s.logs].slice(0, 30) }));
      if (hasFarmMutation(command)) void import('./chatStore').then((chat) => chat.noteCrossFeatureFact(st.aiId, facts.replace(/\n+/g, ' ').slice(0, 380)));
    } catch (error) { set({ error: error instanceof Error ? error.message : String(error), busy: false }); }
  },

  autoStep: async () => {
    const st = get(); if (!st.aiId || st.busy || st.loading) return;
    set({ autoRunning: true });
    await requestFarmChoice(st.aiId, 'game');
  },
  setAutoRunning: (running) => set({ autoRunning: running }),
  reset: () => set({ phase: 'idle', loading: false, busy: false, error: '', warning: '', aiId: '', name: '', color: undefined, farm: null, output: '', logs: [], thoughts: [], autoRunning: false, autoNote: '' }),
}));

async function ensureFarm(aiId: string): Promise<FarmApiResult> { return connectFor(aiId); }

/** 用户当轮明确邀请去农场时，只在这一轮动态尾巴里给真实存档，不进入稳定system或每轮缓存。 */
export async function farmingChatPrimer(aiId: string): Promise<string> {
  const result = await ensureFarm(aiId);
  beginFarmJourney(aiId);
  // 二八四〇批：标记行让 chat-compact 短承接轮护送本块——「去农场」「继续种田」这类触发句
  // 天然≤24字，被剥=本轮既没存档也没行动菜单，单轮行程流程整个失灵。见 escortMarks.ts。
  return `${ACTION_PRIMER_BLOCK_MARK}（对方这句话是在邀请你现在去自己的农场。下面是同一份真实存档：\n${choiceContext(result.state)}\n这一次直接选一段完整农活，单独输出且只输出一个[农场行动:合法指令|一句简短打算]。${FARM_TA_MENU} 最多3个动作，用分号分开；真实服务结算后会马上交回来，到回程那一轮再自然细说。不要先输出[去农场]、[还想说]或中间聊天。）`;
}

/** 从聊天暗号或小游戏页出发：同一个TA读取真实状态并亲自挑动作，不启动代理模型。 */
export async function requestFarmChoice(aiId: string, source: 'chat' | 'game' = 'chat', whim = '', anchorMessageId = '', wearableOriginal?: WearableOriginalReference): Promise<void> {
  const activityId = `farming:${aiId}`;
  if (source === 'chat') useActivityStore.getState().beginLocal({
    id: activityId, aiId, kind: 'farming', title: '农场',
    stage: '正在读取真实农场存档', detail: '先看看田地、仓库和当前季节，再自己安排农活。',
    ...(anchorMessageId ? { anchorMessageId } : {}),
  });
  try {
    const result = await ensureFarm(aiId);
    if (source === 'chat' && useActivityStore.getState().activities[activityId]?.state === 'interrupted') return;
    beginFarmJourney(aiId);
    if (source === 'chat') useActivityStore.getState().updateLocal(activityId, {
      state: 'running', stage: '正在选择这段农活', detail: '选好后会直接交给真实农场结算。',
    });
    const chat = await import('./chatStore');
    const handedOff = await chat.useChatStore.getState().runHiddenContinuation(aiId, `（你现在要亲自照料自己的真实农场。${source === 'game' ? 'ta正在小游戏页看着你。' : '这是你刚从聊天里决定的一小趟。'}${whim ? `ta提到：${whim.slice(0, 120)}。` : ''}\n${choiceContext(result.state)}\n${FARM_TA_MENU} 最多3个动作，以自己的兴致为准，不必追求最优。自然写一句你为什么想这样做，并单独输出：[农场行动:合法指令|一句简短打算]。真实结算会自动交回来，不需要另外触发续说。）`, wearableOriginal ? { requestId: `farm-choice:${wearableOriginal.requestId.slice('wearable-user-'.length)}`, wearableOriginal } : undefined);
    if (wearableOriginal && !handedOff) return;
    if (source === 'chat') useActivityStore.getState().updateLocal(activityId, {
      state: 'waiting', stage: '农活已经选好，正在接真实结算', detail: '不用再发一遍。',
    });
  } catch (error) {
    if (source === 'chat') useActivityStore.getState().finishLocal(
      activityId, 'failed', String(error instanceof Error ? error.message : error).slice(0, 160), '这次没有顺利出发',
    );
    // 失败由聊天内系统任务卡如实显示，不再伪装成角色气泡重复汇报。
  }
}

interface PendingFarmTrip {
  version: 1; id: string; aiId: string; command: string; note: string; createdAt: number;
  before?: Pick<FarmStateData, 'name' | 'coins' | 'silver' | 'season' | 'landTier' | 'codex'>;
  notifiedAt?: number;
}
const FARM_TRIP_OUTBOX_KEY = 'xy_farm_trip_outbox_v1';
const chatTrips = new Map<string, Promise<void>>();
function readFarmTripOutbox(): PendingFarmTrip[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FARM_TRIP_OUTBOX_KEY) || '[]');
    return (Array.isArray(raw) ? raw : []).filter((x: any) => x?.version === 1 && x.id && x.aiId && x.command && Date.now() - Number(x.createdAt || 0) < 72 * 60 * 60_000).slice(-12);
  } catch { return []; }
}
function saveFarmTripOutbox(rows: PendingFarmTrip[]): void {
  try {
    if (rows.length) localStorage.setItem(FARM_TRIP_OUTBOX_KEY, JSON.stringify(rows.slice(-12)));
    else localStorage.removeItem(FARM_TRIP_OUTBOX_KEY);
  } catch { /* 存不下仍保留本运行期trip */ }
}
function putFarmTrip(row: PendingFarmTrip): void {
  saveFarmTripOutbox([...readFarmTripOutbox().filter((x) => x.id !== row.id && x.aiId !== row.aiId), row]);
}
function dropFarmTrip(id: string): void { saveFarmTripOutbox(readFarmTripOutbox().filter((x) => x.id !== id)); }
function newFarmTripId(aiId: string): string {
  const uuid = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `farm-${aiId.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 36)}-${uuid}`;
}

async function executePendingFarmTrip(pending: PendingFarmTrip): Promise<void> {
  const activityId = `farming:${pending.aiId}`;
  const existingActivity = useActivityStore.getState().activities[activityId];
  if (!existingActivity || ['completed', 'failed', 'interrupted'].includes(existingActivity.state)) useActivityStore.getState().beginLocal({
    id: activityId, aiId: pending.aiId, kind: 'farming', title: '农场',
    stage: '正在进入真实农场', detail: pending.note || '正在准备选好的农活。',
  });
  useActivityStore.getState().updateLocal(activityId, {
    state: 'running', stage: '正在执行选好的农活', detail: pending.note || pending.command,
  });
  const role = useAppStore.getState().roles.find((r) => r.id === pending.aiId); if (!role) throw new FarmRequestError('找不到这位TA', false);
  if (useActivityStore.getState().activities[activityId]?.state === 'interrupted') { dropFarmTrip(pending.id); return; }
  let before = pending.before as FarmStateData | undefined;
  if (!before) {
    const connected = await ensureFarm(pending.aiId);
    before = {
      name: connected.state.name, coins: connected.state.coins, silver: connected.state.silver,
      season: connected.state.season, landTier: connected.state.landTier, codex: connected.state.codex,
    };
    pending.before = before;
    putFarmTrip(pending); // 动作发出前先保存“之前”，网络丢响应后回程数字仍能正确展示变化
  }
  const result = await request(pending.aiId, 'command', { command: pending.command.trim(), requestId: pending.id });
  useActivityStore.getState().updateLocal(activityId, {
    state: 'running', stage: '真实结算已经取回', detail: '正在整理田地、钱币和图鉴的变化。',
    step: 1, addRecent: '完成真实农场结算',
  });
  // 一〇六〇批：聊天里亲自忙的这趟农活也是真实对局——进「游戏人生」局数与共同时间线，
  // 不再只有小游戏页开局才留账（journey 多段/断网续跑同一趟都在滑动窗内，不重复计局）。
  useArcade.getState().recordChatPlay(pending.aiId, 'farming');
  notable(before, result.state, result.output, pending.aiId, pending.command);
  const facts = resultFacts(before, result.state, pending.command, result.output);
  const wasInterrupted = useActivityStore.getState().activities[activityId]?.state === 'interrupted';
  if (useFarming.getState().aiId === pending.aiId) {
    useFarming.setState((s) => ({
      farm: result.state, output: result.output,
      logs: [{ at: Date.now(), command: pending.command, output: result.output }, ...s.logs].slice(0, 30),
      autoNote: `${role.name}：${pending.note || '按自己选的方式忙活了一阵。'}（${pending.command}）`,
      thoughts: [{ at: Date.now(), text: pending.note || '按自己选的方式忙活了一阵。', command: pending.command, source: 'chat' as const }, ...s.thoughts].slice(0, 12),
      autoRunning: false,
    }));
  }
  const chat = await import('./chatStore');
  chat.noteCrossFeatureFact(pending.aiId, facts.replace(/\n+/g, ' ').slice(0, 380));
  // 真实引擎已经落账时如实收下结果，但“结束”以后不再调用角色续说，也不再接下一段。
  if (wasInterrupted) { dropFarmTrip(pending.id); return; }
  const journey = journeyFor(pending.aiId); journey.legs += 1; journey.expiresAt = Date.now() + 10 * 60_000;
  const canContinue = journey.legs < 3 && farmResultCanContinue(pending.command, result.output);
  if (!canContinue) farmJourneys.delete(pending.aiId);
  const continuation = canContinue
    ? `这趟最多还能继续${3 - journey.legs}段。若真实回执刚给出了明确目标/成熟地块/商店库存/素材/分支，而且你确实还想接着做，可以在说明后单独输出一个[农场行动:合法指令|下一步打算]；例如拜访后用真实门牌和成熟plotId执行steal，不能猜地块。若原本想做的已经完成，就不要输出新行动，自然收住。`
    : '这一趟已经完成或到达连续行动上限，不要再输出农场行动，自然收住；以后仍可重新出发。';
  await chat.useChatStore.getState().runHiddenContinuation(pending.aiId, `（这是你刚才亲自选择后得到的真实农场结算：\n${facts}\n系统任务卡会负责显示做了什么和准确变化；角色气泡不是系统进度播报，请不要再逐项复述数据。现在自然回到聊天，只说你真想说的感受、趣事或下一步念头即可。若提到数字、门牌、地块与作物必须照回执，不虚构服务没给出的收获。${continuation}）`, { suppressFarmingActions: !canContinue });
  dropFarmTrip(pending.id); // 真实结算已取得且回程已交给聊天服务器，才焚毁凭据
  const compactFacts = facts.replace(/[【】]/g, '').replace(/\n+/g, ' · ').slice(0, 210);
  // 这一段真实结算拿到即算完成；角色若随后决定继续，下一条协议会新开一张卡并保留本卡，
  // 不再把“可能还想继续”误画成永不结束的进行中任务。
  useActivityStore.getState().finishLocal(activityId, 'completed', compactFacts, '这趟农活已经完成');
}

/** TA已经选好动作：服务端确定性调用真实农场，再把事实交回同一个会话。 */
export function runChatFarmTrip(aiId: string, command: string, note = ''): Promise<void> {
  const existing = chatTrips.get(aiId); if (existing) return existing;
  const same = readFarmTripOutbox().find((x) => x.aiId === aiId && x.command === command.trim());
  const pending: PendingFarmTrip = same || { version: 1, id: newFarmTripId(aiId), aiId, command: command.trim(), note, createdAt: Date.now() };
  putFarmTrip(pending); // 先落凭据，再碰真实农场；App在任意await处冻结都能续
  const trip = executePendingFarmTrip(pending).catch((error) => {
    const retryable = error instanceof FarmRequestError ? error.retryable : true;
    if (!retryable) {
      dropFarmTrip(pending.id);
      useActivityStore.getState().finishLocal(`farming:${aiId}`, 'failed', String(error instanceof Error ? error.message : error).slice(0, 160), '这趟农活没有完成');
      return;
    }
    // 网络/切后台只报“已保留”，不谎称农活失败；同requestId恢复，不会重复偷/种/扣钱，也不会多问Claude。
    if (!pending.notifiedAt || Date.now() - pending.notifiedAt > 60_000) {
      pending.notifiedAt = Date.now(); putFarmTrip(pending);
      useActivityStore.getState().updateLocal(`farming:${aiId}`, {
        state: 'waiting', stage: '网络暂时断开，行程已经保留', detail: '恢复连接后会从这一步继续，不用重发。',
      });
    }
  }).finally(() => chatTrips.delete(aiId));
  chatTrips.set(aiId, trip); return trip;
}

/** App启动/回前台/恢复网络：续跑未拿到回程的真实农活。同requestId由服务器幂等，零重复动作。 */
export function resumePendingFarmTrips(): void {
  for (const pending of readFarmTripOutbox()) {
    if (chatTrips.has(pending.aiId)) continue;
    const trip = executePendingFarmTrip(pending).catch((error) => {
      if (error instanceof FarmRequestError && !error.retryable) {
        dropFarmTrip(pending.id);
        useActivityStore.getState().finishLocal(`farming:${pending.aiId}`, 'failed', error.message.slice(0, 160), '保留的农活无法继续');
      }
    }).finally(() => chatTrips.delete(pending.aiId));
    chatTrips.set(pending.aiId, trip);
  }
}

let farmRecoveryWired = false;
function wireFarmRecovery(): void {
  if (farmRecoveryWired || typeof window === 'undefined') return;
  farmRecoveryWired = true;
  window.addEventListener('online', resumePendingFarmTrips);
  window.addEventListener('pageshow', resumePendingFarmTrips);
  window.addEventListener('focus', resumePendingFarmTrips);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resumePendingFarmTrips(); });
}
wireFarmRecovery();
