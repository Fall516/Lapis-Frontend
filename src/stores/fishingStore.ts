import { create } from 'zustand';
import { useAppStore } from './appStore';
import { useArcade } from './arcadeStore';
import { gameMilestone, playerName } from '../utils/gameMilestone';
import { recordActivityEvents } from '../utils/memoryV2';
import { ACTION_PRIMER_BLOCK_MARK } from '../utils/escortMarks';
import { sysAiComplete } from '../utils/summaryGen';
import { normalizeFishingCommand } from '../utils/fishingCommand';
import { useActivityStore } from './activityStore';
import { noteFreshExperience } from '../utils/freshExperience';

interface Conn { baseUrl: string; apiKey: string; model: string }
export type FishingSaveSlot = 'player' | 'main';
export interface FishRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; slot?: FishingSaveSlot }
export interface FishingLocation {
  id: string; name: string; description: string; character: string; unlockCost: number;
  seasons: string[]; unlocked: boolean; current: boolean; diveUnlocked: boolean; mapFragments: number;
}
export interface FishingBait { id: string; name: string; cost: number; description: string; count: number }
export interface FishingCatch {
  instance_id: string; fish_id: string; size: number; value: number;
  fish: { id: string; name: string; rarity: string; description: string; unit: string; dive: boolean };
}
export interface FishingDiscovery {
  id: string; name: string; rarity: string; description: string; unit: string; dive: boolean;
  count: number; max_size: number; first_caught_turn: number;
}
export interface FishingStateData {
  revision: string; seed: number; turn: number; points: number;
  season: { id: string; name: string; description: string };
  locationId: string; locations: FishingLocation[]; baits: FishingBait[];
  oxygen: number; oxygenAvailable: boolean; oxygenPack5Cost: number;
  fever: number; freeBait: number; rationAvailable: boolean; rationLastClaim: string; catches: FishingCatch[];
  localDry?: number;
  items: Array<{ id: string; name: string; description: string; value: number; count: number }>;
  pendingChests: Array<Record<string, unknown>>; encyclopedia: FishingDiscovery[]; encyclopediaTotal: number;
  stats: { total_casts?: number; total_caught?: number; total_chests?: number; total_dives?: number };
  dive: null | { pending?: string | null; left?: number; budget?: number; done?: number };
}
export interface DirectorChoice { title: string; reason: string; command: string }
export interface FishingDirector { headline: string; rumor: string; choices: DirectorChoice[]; atTurn: number }
export interface FishingThought { at: number; text: string; command: string; source: 'auto' | 'chat' }

interface FishingStore {
  phase: 'idle' | 'play'; loading: boolean; busy: boolean; error: string;
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn;
  saveSlot: FishingSaveSlot; peerGame: FishingStateData | null;
  game: FishingStateData | null; output: string; logs: Array<{ at: number; command: string; output: string }>;
  director: FishingDirector | null; directorBusy: boolean; autoNote: string; thoughts: FishingThought[];
  autoRunning: boolean; autoPaused: boolean;
  startGame: (role: FishRole) => Promise<void>;
  switchSaveSlot: (slot: FishingSaveSlot) => Promise<void>;
  command: (command: string) => Promise<void>;
  refreshDirector: (force?: boolean) => Promise<void>;
  autoStep: () => Promise<void>;
  setAutoRunning: (running: boolean) => void;
  setAutoPaused: (paused: boolean) => void;
  newGame: (seed?: number) => Promise<void>;
  reset: () => void;
}

function cleanCommand(value: unknown, game?: FishingStateData | null): string {
  return normalizeFishingCommand(value, game || undefined);
}

function usageToLedger(aiId: string, usage: any): void {
  if (!usage) return;
  useAppStore.getState().addRelayTokenUsage(usage, aiId);
}

async function api(aiId: string, path: 'state' | 'command' | 'new', body?: Record<string, unknown>, slot: FishingSaveSlot = 'main'): Promise<{ output: string; state: FishingStateData }> {
  const query = path === 'state' && slot !== 'main' ? `?slot=${encodeURIComponent(slot)}` : '';
  const payload = path === 'state' ? undefined : (slot !== 'main' ? { ...(body || {}), slot } : (body || {}));
  const response = await fetch(`/api/fishing/${encodeURIComponent(aiId)}/${path}${query}`, {
    method: path === 'state' ? 'GET' : 'POST',
    headers: path === 'state' ? undefined : { 'Content-Type': 'application/json' },
    body: path === 'state' ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok) throw new Error(data?.error || `HTTP ${response.status}`);
  return { output: String(data.output || ''), state: data.state as FishingStateData };
}

function fallbackChoices(game: FishingStateData): DirectorChoice[] {
  const bait = game.baits.reduce((n, b) => n + b.count, 0);
  const locked = game.locations.filter((l) => !l.unlocked && l.seasons.includes(game.season.id) && l.unlockCost <= game.points);
  const alternate = game.locations.find((l) => l.unlocked && !l.current && l.seasons.includes(game.season.id));
  const choices: DirectorChoice[] = [];
  if (!bait && game.rationAvailable) choices.push({ title: '领取今日救急饵', reason: '免费领3条蚯蚓，不卖鱼也能继续。', command: 'ration; cast 3 stop=new,rare,event' });
  else if (!bait) choices.push({ title: '先备足鱼饵', reason: '今日救急饵已领，可买饵或自行决定是否卖鱼。', command: 'buy basic_worm 5' });
  else if ((game.localDry || 0) >= 8 && alternate) choices.push({ title: '换水域重新下竿', reason: `已经连续${game.localDry}竿没有钓到鱼，换到本季开放的${alternate.name}再试。`, command: `goto ${alternate.id}; cast 5 stop=new,rare,event` });
  else choices.push({ title: '追踪陌生水纹', reason: '连钓并在新种、稀有或事件出现时停下。', command: 'cast 8 stop=new,rare,event' });
  if (game.catches.length) choices.push({ title: '整理这一网', reason: '卖出渔获，给远行攒点数。', command: 'sell all' });
  if (locked[0]) choices.push({ title: `前往${locked[0].name}`, reason: locked[0].character, command: `goto ${locked[0].id}; cast 5 stop=new,event` });
  else choices.push({ title: '去芦苇河听风', reason: '换一片水域，碰碰不同的鱼群。', command: 'goto reed_river; cast 5 stop=new,event' });
  if (game.oxygen > 0) choices.push({ title: '试探水下入口', reason: '带氧气寻找藏宝图指向的秘密。', command: 'dive 5 stop=new,rare,event' });
  else choices.push({ title: '准备潜水远征', reason: '先购入氧气，等待地图碎片拼合。', command: 'buy oxygen 5' });
  return choices.slice(0, 3);
}

function notable(previous: FishingStateData | null, next: FishingStateData, output: string, aiId: string): void {
  const known = new Set((previous?.encyclopedia || []).map((f) => f.id));
  const newFish = next.encyclopedia.filter((f) => !known.has(f.id));
  for (const fish of newFish) {
    if (!['rare', 'epic', 'legendary', 'mythic'].includes(fish.rarity)) continue;
    gameMilestone(aiId, `fishing-v2:${aiId}:${fish.id}`, `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] 和${playerName()}在「${next.locations.find((l) => l.current)?.name || '水边'}」发现了${fish.rarity === 'mythic' ? '神话' : fish.rarity === 'legendary' ? '传说' : fish.rarity === 'epic' ? '史诗' : '稀有'}鱼「${fish.name}」，这是第一次见到它。`, fish.rarity === 'mythic' ? 8 : fish.rarity === 'legendary' ? 7 : 5);
  }
  const event = output.match(/[^\n]*(?:大遗迹|藏宝图|宝箱|宝物|神话|传说)[^\n]*/)?.[0]?.trim();
  if (event) {
    const summary = `和${playerName()}一起钓鱼时，${event}`.slice(0, 360);
    const ref = `fishing:${aiId}:${next.seed}:${next.revision}:${event.slice(0, 32)}`;
    const important = /神话|传说|大遗迹/.test(event);
    void recordActivityEvents([{ ai_id: aiId, event_type: 'game', event_at: new Date().toISOString(), source_kind: 'fishing', source_ref: ref, summary, importance: important ? 6 : 3, eligible_for_memory: important, payload: { game: 'fishing', revision: next.revision } }]);
    // eligible_for_memory不再只是标记：真正重要的遗迹/神话/传说事件同步晋升同角色长期记忆。
    if (important) gameMilestone(aiId, ref, `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] ${summary}`, 6);
  }
  const arcade = useArcade.getState();
  if ((next.stats.total_caught || 0) > 0) arcade.award(aiId, 'fish-first');
  if (next.encyclopedia.some((f) => f.rarity === 'legendary' || f.rarity === 'mythic')) arcade.award(aiId, 'fish-legend');
  if ((next.stats.total_caught || 0) >= 10) arcade.award(aiId, 'fish-ten');
}

function stopAutoTimer(): void { /* 代理自动循环已取消；同一聊天会话每次亲自完成一段行程。 */ }

export const useFishing = create<FishingStore>((set, get) => ({
  phase: 'idle', loading: false, busy: false, error: '', aiId: '', name: '', color: undefined, persona: undefined, conn: undefined,
  saveSlot: 'player', peerGame: null,
  game: null, output: '', logs: [], director: null, directorBusy: false, autoNote: '', thoughts: [], autoRunning: false, autoPaused: false,

  startGame: async (role) => {
    stopAutoTimer();
    const slot: FishingSaveSlot = role.slot || 'player';
    const otherSlot: FishingSaveSlot = slot === 'player' ? 'main' : 'player';
    set({ phase: 'play', loading: true, busy: false, error: '', aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, saveSlot: slot, peerGame: null, game: null, output: '', logs: [], director: null, autoNote: '', thoughts: [], autoRunning: false, autoPaused: false });
    useArcade.getState().recordPlay(role.aiId, 'fishing');
    try {
      const [result, peerRes] = await Promise.all([
        api(role.aiId, 'state', undefined, slot),
        api(role.aiId, 'state', undefined, otherSlot).catch(() => null),
      ]);
      set({ game: result.state, peerGame: peerRes?.state || null, output: result.output, loading: false });
    } catch (error) { set({ error: error instanceof Error ? error.message : String(error), loading: false }); }
  },

  switchSaveSlot: async (slot) => {
    const store = get();
    if (!store.aiId || store.busy || store.loading || store.saveSlot === slot) return;
    const otherSlot: FishingSaveSlot = slot === 'player' ? 'main' : 'player';
    set({ loading: true, error: '', saveSlot: slot, autoRunning: false });
    try {
      const [result, peerRes] = await Promise.all([
        api(store.aiId, 'state', undefined, slot),
        api(store.aiId, 'state', undefined, otherSlot).catch(() => null),
      ]);
      set({ game: result.state, peerGame: peerRes?.state || null, output: result.output, logs: [], director: null, loading: false });
    } catch (error) { set({ error: error instanceof Error ? error.message : String(error), loading: false }); }
  },

  command: async (raw) => {
    const store = get();
    const command = cleanCommand(raw, store.game);
    if (!store.aiId || !command || store.busy) return;
    set({ busy: true, error: '', autoNote: '' });
    try {
      const result = await api(store.aiId, 'command', { command }, store.saveSlot);
      notable(store.game, result.state, result.output, store.aiId);
      set((s) => ({ game: result.state, output: result.output, busy: false, logs: [{ at: Date.now(), command, output: result.output }, ...s.logs].slice(0, 30) }));
      if (store.game) {
        const facts = resultFacts(store.game, result.state, command, result.output);
        if (store.saveSlot === 'player') {
          const oldIds = new Set(store.game.catches.map((c) => c.instance_id));
          const newlyCaught = result.state.catches.filter((c) => !oldIds.has(c.instance_id));
          if (newlyCaught.length) {
            const locName = result.state.locations.find((l) => l.current)?.name || '水边';
            const topFish = newlyCaught.slice(0, 2).map((c) => `${c.fish.name}(${c.size}${c.fish.unit})`).join('、');
            noteFreshExperience(store.aiId, `我刚用自己的独立钓鱼存档在「${locName}」钓到了${topFish}`);
          }
        } else {
          void import('./chatStore').then((chat) => chat.noteCrossFeatureFact(store.aiId, facts.replace(/\n+/g, ' ').slice(0, 350)));
        }
      }
    } catch (error) { set({ error: error instanceof Error ? error.message : String(error), busy: false }); }
  },

  refreshDirector: async (force = false) => {
    const store = get();
    const game = store.game;
    if (!game || store.directorBusy || (!force && store.director && game.turn - store.director.atTurn < 8)) return;
    set({ directorBusy: true });
    const fallback: FishingDirector = { headline: `${game.season.name}水域手帖`, rumor: '水面有几道陌生的纹路，今天适合带着目标走远一点。', choices: fallbackChoices(game), atTurn: game.turn };
    try {
      const location = game.locations.find((l) => l.current);
      const r = await sysAiComplete({
        system: '你是钓鱼世界的幕后水域主持，只负责依据真实局面写传闻和三条探索委托，不替玩家说话、不改结算、不虚构已经获得的物品。只输出JSON：{"headline":"8字内","rumor":"60字内","choices":[{"title":"12字内","reason":"35字内","command":"合法指令"}]}，choices必须正好3条。',
        purpose: 'game-fishing-director-background', convKey: `bg:fishing-director:${store.aiId}:${Math.floor(game.turn / 8)}`,
        messages: [{ role: 'user', content: `真实局面：${game.season.name}，${location?.name}，点数${game.points}，图鉴${game.encyclopedia.length}/${game.encyclopediaTotal}，氧气${game.oxygen}，渔获${game.catches.length}，每日救急饵${game.rationAvailable ? '可领' : '不可领'}。可用地图：${game.locations.map((l) => `${l.id}/${l.name}/${l.unlocked ? '已开' : `需${l.unlockCost}`}`).join('；')}。合法指令例：ration；cast 8 stop=new,rare,event；buy basic_worm 10；buy oxygen 5；goto 地点id；sell all；dive 5 stop=new,event。` }],
        maxTokens: 350,
      });
      if (!r) { set({ director: fallback, directorBusy: false }); return; }
      usageToLedger(store.aiId, r.usage);
      const match = r.text.match(/\{[\s\S]*\}/);
      const parsed = match ? JSON.parse(match[0]) : null;
      const choices = Array.isArray(parsed?.choices) ? parsed.choices.map((c: any) => ({ title: String(c?.title || '').slice(0, 20), reason: String(c?.reason || '').slice(0, 80), command: cleanCommand(c?.command) })).filter((c: DirectorChoice) => c.title && c.command).slice(0, 3) : [];
      set({ director: choices.length === 3 ? { headline: String(parsed.headline || fallback.headline).slice(0, 20), rumor: String(parsed.rumor || fallback.rumor).slice(0, 140), choices, atTurn: game.turn } : fallback, directorBusy: false });
    } catch { set({ director: fallback, directorBusy: false }); }
  },

  autoStep: async () => {
    const store = get();
    if (!store.game || store.busy || store.loading || store.directorBusy) return;
    await requestFishingChoice(store.aiId, 'game');
  },

  setAutoRunning: (running) => {
    set({ autoRunning: running, autoPaused: false });
  },

  setAutoPaused: (paused) => {
    set({ autoPaused: paused });
  },

  newGame: async (seed = 0) => {
    const store = get();
    if (!store.aiId || store.busy) return;
    set({ busy: true, error: '' });
    try {
      const result = await api(store.aiId, 'new', { seed, confirm: true }, store.saveSlot);
      set({ game: result.state, output: result.output, logs: [], director: null, busy: false });
    } catch (error) { set({ error: error instanceof Error ? error.message : String(error), busy: false }); }
  },

  reset: () => {
    stopAutoTimer();
    set({ phase: 'idle', loading: false, busy: false, error: '', aiId: '', name: '', color: undefined, persona: undefined, conn: undefined, game: null, output: '', logs: [], director: null, directorBusy: false, autoNote: '', thoughts: [], autoRunning: false, autoPaused: false });
  },
}));

const chatTrips = new Map<string, Promise<void>>();

const RARITY_ZH: Record<string, string> = { common: '常见', uncommon: '少见', rare: '稀有', epic: '史诗', legendary: '传说', mythic: '神话' };

function choiceContext(game: FishingStateData): string {
  const current = game.locations.find((l) => l.current);
  const maps = game.locations.map((l) => `${l.id}=${l.name}/${l.current ? '当前' : l.unlocked ? '已解锁' : `需${l.unlockCost}点`}/${l.seasons.includes(game.season.id) ? '本季开放' : '本季关闭'}/${l.diveUnlocked ? '可潜水' : `碎片${l.mapFragments}`}`).join('；');
  const baits = game.baits.map((b) => `${b.id}=${b.name}×${b.count}(单价${b.cost})`).join('；');
  const basket = game.catches.slice(-20).map((c) => `${c.instance_id}=${c.fish.name}[鱼种id:${c.fish_id}]/${RARITY_ZH[c.fish.rarity] || c.fish.rarity}/${c.size}${c.fish.unit}/${c.value}点`).join('；') || '空';
  const chests = game.pendingChests.map((c: any) => String(c.uid || c.chest_uid || c.id || '')).filter(Boolean).join('、') || '无';
  const items = game.items.map((it) => `${it.id}=${it.name}×${it.count}`).join('；') || '无';
  return `真实存档：${game.season.name}季，回合${game.turn}，当前${current?.name || game.locationId}，点数${game.points}，鱼篓${game.catches.length}条，图鉴${game.encyclopedia.length}/${game.encyclopediaTotal}，氧气${game.oxygen}。连续没有钓到鱼：${game.localDry || 0}竿（数值高时可换到另一处本季开放水域，不要机械重复同一路线；重复鱼也算真实钓获，不算空竿）。\n鱼饵：${baits}。\n河神祝福免耗饵还剩${game.freeBait}竿（不是饵料库存，仍需手里至少有1条饵）；每日救急饵：${game.rationAvailable ? '现在可用ration免费领取蚯蚓×3，不扣点数、不必卖鱼' : game.rationLastClaim ? '今天已经领取过' : '手里还有饵，暂时无需领取'}。\n地图：${maps}。\n鱼篓明细（最多最近20条，可sell实例id/species鱼种id/all）：${basket}。\n待开宝箱id：${chests}；宝物：${items}。\n${game.dive?.pending ? `遗迹正在等待选择：${game.dive.pending}，必须choose 1/2/3或surface。` : game.oxygen > 0 ? '有氧气；只有当前地点潜点已开时才能潜水。' : '没有氧气时不能潜水，可先buy oxygen 5。'}`;
}

/**
 * 用户这一句已经明确邀请钓鱼时，把紧凑真实存档并入【这一轮】聊天。
 * 这样当前会话能直接选钓鱼行动，不必先回[去钓鱼]再多烧一轮“看存档做选择”。
 */
export async function fishingChatPrimer(aiId: string): Promise<string> {
  const result = await api(aiId, 'state');
  // 二八四〇批：标记行让 chat-compact 短承接轮护送本块——「去钓鱼吗」「继续钓鱼」这类触发句
  // 天然≤24字，被剥=本轮既没存档也没行动指令，单轮行程流程整个失灵。见 escortMarks.ts。
  return `${ACTION_PRIMER_BLOCK_MARK}（对方这句话是在邀请你现在去钓鱼。下面是你和ta共同使用的同一份真实存档：\n${choiceContext(result.state)}\n这一次直接选完整路线，单独输出且只输出一个[钓鱼行动:合法指令|一句简短打算]，不要先输出[去钓鱼]、[还想说]或中间聊天；真实结算会马上交回来，到回程那一轮再自然地完整说感受。若领取救急饵，必须在同一个行动里接上cast 3，不能只领饵不下竿。）`;
}

function resultFacts(before: FishingStateData, after: FishingStateData, command: string, output: string): string {
  const oldIds = new Set(before.catches.map((c) => c.instance_id));
  const caught = after.catches.filter((c) => !oldIds.has(c.instance_id));
  const totalDelta = Math.max(0, (after.stats.total_caught || 0) - (before.stats.total_caught || 0));
  const castDelta = Math.max(0, (after.stats.total_casts || 0) - (before.stats.total_casts || 0));
  const catchLines = caught.length
    ? caught.map((c, i) => `${i + 1}. ${c.fish.name}｜${RARITY_ZH[c.fish.rarity] || c.fish.rarity}｜${c.size}${c.fish.unit}｜价值${c.value}点${c.fish.dive ? '｜水下鱼' : ''}`).join('\n')
    : '（本段没有留在鱼篓里的新增鱼；若组合指令卖出了渔获，以原始日志为准。）';
  const oldKnown = new Set(before.encyclopedia.map((f) => f.id));
  const discoveries = after.encyclopedia.filter((f) => !oldKnown.has(f.id)).map((f) => `${f.name}(${RARITY_ZH[f.rarity] || f.rarity})`).join('、') || '无';
  const baitUse = before.baits.map((b) => ({ name: b.name, delta: b.count - (after.baits.find((x) => x.id === b.id)?.count || 0) })).filter((x) => x.delta !== 0).map((x) => `${x.name}${x.delta > 0 ? `消耗${x.delta}` : `增加${-x.delta}`}`).join('、') || '无变化';
  const location = after.locations.find((l) => l.current)?.name || after.locationId;
  const ration = before.rationAvailable && !after.rationAvailable && after.rationLastClaim !== before.rationLastClaim ? '｜本段领取了今日免费救急蚯蚓×3' : '';
  return `【真实钓鱼结算】\n地点：${location}｜季节：${after.season.name}｜执行：${command}\n本段抛竿：${castDelta}竿｜实际捕获：${totalDelta}条｜当前鱼篓：${after.catches.length}条｜点数：${before.points}→${after.points}\n鱼饵：${baitUse}｜河神祝福免耗饵：${before.freeBait}→${after.freeBait}竿｜氧气：${before.oxygen}→${after.oxygen}${ration}\n本段留在鱼篓的逐条明细：\n${catchLines}\n首次发现：${discoveries}｜待开宝箱：${after.pendingChests.length}｜遗迹待选择：${after.dive?.pending || '无'}\n引擎原始日志：\n${output.slice(-2400)}`;
}

/** 把真实存档和全部合法玩法交给当前聊天会话，由同一个TA亲自选这一段。 */
export async function requestFishingChoice(aiId: string, source: 'chat' | 'game' = 'chat', whim = ''): Promise<void> {
  const activityId = `fishing:${aiId}`;
  if (source === 'chat') useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'fishing', title: '钓鱼', stage: '正在读取真实钓鱼存档', detail: '先看地点、鱼饵和鱼篓，再自己选路线。' });
  try {
    const result = await api(aiId, 'state');
    if (source === 'chat' && useActivityStore.getState().activities[activityId]?.state === 'interrupted') return;
    if (source === 'chat') useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: '正在选择这段钓鱼路线', detail: '路线选好后会立即执行真实结算。' });
    const chat = await import('./chatStore');
    await chat.useChatStore.getState().runHiddenContinuation(aiId, `（你现在要亲自玩你和ta共同使用的同一份钓鱼存档，不是让别的模型替你抽奖。${source === 'game' ? 'ta正在小游戏页面看着你。' : '这是你刚从聊天里决定的短途行程。'}${whim ? `ta提到：${whim.slice(0, 120)}。` : ''}\n${choiceContext(result.state)}\n你可完整选择：ration在无饵时领取今日救急蚯蚓；buy购买三类鱼饵或氧气；goto换到本季开放地点；cast抛竿1~10次并可设stop=new,rare,event；sell卖鱼；open开宝箱；dive潜水1~8步；遗迹里choose或surface。每段最多组合4条合法指令，抛竿合计不超过10。请按自己的兴趣决定，不必追求最优；自然说一句为什么想这样玩，并单独输出：[钓鱼行动:合法指令|一句简短打算]。真实结算会自动交回来让你汇报，不需要另外触发续说。）`);
    if (source === 'chat') useActivityStore.getState().updateLocal(activityId, { state: 'waiting', stage: '路线已经选好，正在接真实结算', detail: '不用再发一遍。' });
  } catch (error) {
    if (source === 'chat') useActivityStore.getState().finishLocal(activityId, 'failed', String(error instanceof Error ? error.message : error).slice(0, 160), '这次没有顺利出发');
    throw error;
  }
}

/** 同一聊天会话已作选择；这里只做确定性结算，再把精确事实送回原会话自动聊一轮。 */
export function runChatFishingTrip(aiId: string, rawCommand = '', note = ''): Promise<void> {
  const existing = chatTrips.get(aiId);
  if (existing) return existing;
  const trip = (async () => {
    const activityId = `fishing:${aiId}`;
    const existingActivity = useActivityStore.getState().activities[activityId];
    if (!existingActivity || ['completed', 'failed', 'interrupted'].includes(existingActivity.state)) useActivityStore.getState().beginLocal({
      id: activityId, aiId, kind: 'fishing', title: '钓鱼',
      stage: '正在进入真实钓鱼存档', detail: note || '正在准备选好的路线。',
    });
    useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: '正在执行选好的钓鱼路线', detail: note || '真实引擎正在结算。' });
    if (useActivityStore.getState().activities[activityId]?.state === 'interrupted') return;
    const role: any = useAppStore.getState().roles.find((r: any) => r.id === aiId);
    if (!role) throw new Error('找不到这位TA');
    const before = await api(aiId, 'state');
    let command = cleanCommand(rawCommand, before.state);
    if (!command) throw new Error('这段路线没有识别出可安全执行的动作；常见中文、标点和参数次序会自动纠正，存档没有被改动');
    // 对话式短途里“只领救急饵”不是一趟完整钓鱼。模型偶尔会把口头说的“接着钓3竿”漏出协议；
    // 本地补全这一种无歧义动作，零Claude调用。小游戏手动点ration仍只领取，不受这里影响。
    const actionParts = command.split(';').map((s) => s.trim()).filter(Boolean);
    if (actionParts.includes('ration') && !actionParts.some((p) => /^(?:cast|dive)\b/i.test(p))) {
      command = `${command}; cast 3 stop=new,rare,event`;
    }
    const result = await api(aiId, 'command', { command });
    useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: '真实结算已经取回', detail: '正在整理鱼获和这趟的感受。', step: 1, addRecent: '完成真实钓鱼结算' });
    // 一〇六〇批：聊天里亲自钓的这一段也是真实对局——进「游戏人生」局数与共同时间线，
    // 不再只有小游戏页开局才留账（滑动窗内的 choose 续段不会重复计局）。
    useArcade.getState().recordChatPlay(aiId, 'fishing');
    notable(before.state, result.state, result.output, aiId);
    const facts = resultFacts(before.state, result.state, command, result.output);
    const wasInterrupted = useActivityStore.getState().activities[activityId]?.state === 'interrupted';
    const visible = useFishing.getState();
    if (visible.aiId === aiId) {
      useFishing.setState((s) => (s.saveSlot === 'player'
        ? {
            peerGame: result.state,
            autoNote: `${role.name}（TA的存档）：${note || '按自己选的路线出发。'}（${command}）`,
            thoughts: [{ at: Date.now(), text: note || '按自己选的路线出发。', command, source: 'chat' as const }, ...s.thoughts].slice(0, 12),
            autoRunning: false,
          }
        : {
            game: result.state, output: result.output,
            logs: [{ at: Date.now(), command, output: result.output }, ...s.logs].slice(0, 30),
            autoNote: `${role.name}：${note || '按自己选的路线出发。'}（${command}）`,
            thoughts: [{ at: Date.now(), text: note || '按自己选的路线出发。', command, source: 'chat' as const }, ...s.thoughts].slice(0, 12),
            autoRunning: false,
          }));
    }
    const chat = await import('./chatStore');
    chat.noteCrossFeatureFact(aiId, facts.replace(/\n+/g, ' ').slice(0, 350));
    // 真实结算已经发生就保留真实鱼获；用户结束后不再唤角色续说。
    if (wasInterrupted) return;
    await chat.useChatStore.getState().runHiddenContinuation(aiId, `（这是你刚才亲自选择后得到的确定性引擎结算，不是代理抽奖：\n${facts}\n系统任务卡会负责显示地点、鱼获和准确数据；角色气泡不是系统进度播报，请不要再逐条复述。现在自然回到聊天，只说你真想说的感受、趣事或下一步念头即可；若主动提到数字必须照实，不虚构日志外的鱼。如果有“遗迹待选择”，你可以在回复末尾再输出[钓鱼行动:choose 1或2或3或surface|你的打算]继续亲自选择；否则自然收住这一段。）`, { suppressFishingActions: !result.state.dive?.pending });
    useActivityStore.getState().finishLocal(
      activityId,
      'completed',
      facts.replace(/[【】]/g, '').replace(/\n+/g, ' · ').slice(0, 210),
      '这趟钓鱼已经完成',
    );
  })().catch((error) => {
    const reason = error instanceof Error ? error.message : String(error);
    useActivityStore.getState().finishLocal(`fishing:${aiId}`, 'failed', reason.slice(0, 160), '这趟没有完整完成');
  }).finally(() => chatTrips.delete(aiId));
  chatTrips.set(aiId, trip);
  return trip;
}
