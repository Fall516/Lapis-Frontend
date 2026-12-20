import { create } from 'zustand';
import { ENERGY_MAX, ENERGY_REGEN_MS, autoTrophies, ITEM_BY_ID } from '../utils/arcade';
import { firstPlayMilestone, GAME_LABEL } from '../utils/gameMilestone';
import { noteFreshExperience } from '../utils/freshExperience';
import { recordActivityEvents } from '../utils/memoryV2';
import { EMPTY_PITY, type CustomPrizeDef, type GachaPity } from '../utils/gachaPool';
import { drainGameEarn } from '../utils/gameEarn';
import { nextCabinetIds, resolveCabinetIds } from '../utils/pixelRoom';

// 角色的「游戏人生」存档：跨游戏共享的金币钱包 / 精力 / 奖杯 / 各游戏局数，按角色 localStorage 持久化。
// 单一真钱包：钓鱼赚的钱能拿去种地买种子。精力随时间回复。奖杯跨游戏累积。
// 对外是一组按 aiId 操作的函数（任何游戏都能调），外加一个「聚焦某角色」的响应式状态给大厅卡片订阅。

const INIT_COINS = 30; // 全新角色起步钱（够种地买种子），与原种地 START_COINS 对齐
const KEY = (aiId: string) => 'arcade-' + aiId;
let activitySeq = 0;

// 一〇六〇批：聊天/漫游里的[钓鱼行动]/[农场行动]是真实对局，也必须进「游戏人生」档案与共同时间线
// （此前只有小游戏页 startGame 会 recordPlay，聊天玩法一局账都不留=arcade事件历史为零）。
// 一趟外出常由连续多段指令组成（钓鱼遗迹 choose 续段、农场 journey 最多3段），
// 10分钟滑动窗内只算同一局；页面 recordPlay 也刷新同一窗，页内自动驾驶不会把一场会话拆成两局。
const SHARED_PLAY_WINDOW_MS = 10 * 60_000;
const lastPlayStampAt = new Map<string, number>();
const stampPlay = (aiId: string, gameKey: string) => { lastPlayStampAt.set(`${aiId}|${gameKey}`, Date.now()); };

export interface Profile {
  coins: number;
  energy: number;
  energyAt: number;     // 上次结算精力的时间戳（用于按时回复）
  trophies: string[];   // 已点亮奖杯 id
  plays: Record<string, number>; // 游戏key -> 局数
  items: string[];      // 已购永久道具/摆件 id
  customTrophies: CustomTrophy[]; // 系统AI按真实游戏经历颁发的动态奖杯
  gachaPrizes: GachaPrize[];      // 抽奖获得的收藏
  gachaPity: GachaPity;           // 五二四〇A：固定奖池保底计数（十连SR/60抽SSR，跨单抽十连累计）
  gachaCustom: CustomPrizeDef[];  // 五二四〇A：用户自定义奖品定义（图片本体在IDB）
  cabinetIds: string[] | null;    // 房间收藏柜显式摆放名单；旧档null也按空柜处理
  migrated: boolean;
}
export interface CustomTrophy { id: string; name: string; emoji: string; desc: string; rarity: 'R'|'SR'|'SSR'; game: string; at: number }
// 五二四〇批A段：rarity 扩 UR（固定奖池顶稀）；img=固定奖池像素图id（'px:'前缀）或自定义IDB图（'idb:'前缀），
// 旧奖品无此字段=沿用 emoji 门面，零迁移。
export interface GachaPrize { id: string; name: string; emoji: string; desc: string; rarity: 'R'|'SR'|'SSR'|'UR'; at: number; img?: string }

function readOldCoins(key: string): number | null {
  try { const raw = localStorage.getItem(key); if (!raw) return null; const p = JSON.parse(raw); return typeof p.coins === 'number' ? p.coins : null; } catch { return null; }
}

// 首次为某角色建档：把旧的 fishing-/farming- 金币折进共享钱包（一次性），否则给起步钱。
function fresh(aiId: string): Profile {
  const of = readOldCoins('fishing-' + aiId);
  const om = readOldCoins('farming-' + aiId);
  const hadOld = of !== null || om !== null;
  const coins = hadOld ? (of || 0) + (om || 0) : INIT_COINS;
  return { coins, energy: ENERGY_MAX, energyAt: Date.now(), trophies: [], plays: {}, items: [], customTrophies: [], gachaPrizes: [], gachaPity: { ...EMPTY_PITY }, gachaCustom: [], cabinetIds: [], migrated: true };
}

// 结算精力回复（纯函数，返回可能更新过的 profile）。
function applyRegen(p: Profile): Profile {
  if (p.energy >= ENERGY_MAX) return { ...p, energyAt: Date.now() };
  const elapsed = Date.now() - p.energyAt;
  const gained = Math.floor(elapsed / ENERGY_REGEN_MS);
  if (gained <= 0) return p;
  const energy = Math.min(ENERGY_MAX, p.energy + gained);
  const energyAt = p.energyAt + gained * ENERGY_REGEN_MS; // 保留不足一格的余量
  return { ...p, energy, energyAt };
}

function load(aiId: string): Profile {
  let p: Profile;
  try {
    const raw = localStorage.getItem(KEY(aiId));
    p = raw ? { ...fresh(aiId), ...JSON.parse(raw) } : fresh(aiId);
  } catch { p = fresh(aiId); }
  return applyRegen(p);
}
function save(aiId: string, p: Profile) { try { localStorage.setItem(KEY(aiId), JSON.stringify(p)); } catch { /* 隐私模式写不进就算了 */ } }

// 自动点亮财富/常客/多样性奖杯，并入 trophies。
function withAutoTrophies(p: Profile): Profile {
  const totalPlays = Object.values(p.plays).reduce((a, b) => a + b, 0);
  const distinct = Object.keys(p.plays).length;
  const want = autoTrophies(p.coins, totalPlays, distinct);
  const missing = want.filter((id) => !p.trophies.includes(id));
  return missing.length ? { ...p, trophies: [...p.trophies, ...missing] } : p;
}

interface ArcadeStore {
  focusId: string | null;
  profile: Profile | null;
  focus: (aiId: string) => void;              // 聚焦某角色（大厅卡片用），加载+结算精力
  coinsOf: (aiId: string) => number;
  energyOf: (aiId: string) => number;
  addCoins: (aiId: string, n: number) => number;   // 存/取（可负），返回新余额（不低于0）
  spendEnergy: (aiId: string, n: number) => void;
  award: (aiId: string, trophyId: string) => void; // 点亮奖杯（幂等）
  recordPlay: (aiId: string, gameKey: string) => void;
  recordChatPlay: (aiId: string, gameKey: string) => void; // 聊天/漫游真实行程入账（滑动窗内连续段算同一局）
  hasItem: (aiId: string, itemId: string) => boolean;
  buy: (aiId: string, itemId: string) => { ok: boolean; reason?: string }; // 花共享金币买道具
  addCustomTrophy: (aiId: string, trophy: CustomTrophy) => void;
  addGachaPrize: (aiId: string, prize: GachaPrize) => void;
  // 五二四〇A：固定奖池——一次抽签的原子记账（扣币+入藏+更新保底计数一步落盘，防中途状态半截）
  commitGachaDraw: (aiId: string, cost: number, prizes: GachaPrize[], pity: GachaPity) => number;
  addCustomPrizeDef: (aiId: string, def: CustomPrizeDef) => void;
  removeCustomPrizeDef: (aiId: string, defId: string) => void;
  toggleCabinet: (aiId: string, prizeId: string) => void; // 五二四〇C：收藏柜点选摆放（满6件再加是空操作）
  setCabinet: (aiId: string, prizeIds: string[]) => void; // 用户或角色一次性撤换整组陈列
}

export const useArcade = create<ArcadeStore>((set, get) => {
  // 改完某角色存档后：落盘；若正聚焦它，刷新响应式 profile 让大厅卡片重渲染。
  const commit = (aiId: string, p: Profile) => {
    const np = withAutoTrophies(p);
    save(aiId, np);
    if (get().focusId === aiId) set({ profile: np });
    return np;
  };
  return {
    focusId: null, profile: null,
    focus: (aiId) => { const p = load(aiId); save(aiId, p); set({ focusId: aiId, profile: p }); },
    coinsOf: (aiId) => load(aiId).coins,
    energyOf: (aiId) => load(aiId).energy,
    addCoins: (aiId, n) => { const p = load(aiId); const coins = Math.max(0, p.coins + n); const np = commit(aiId, { ...p, coins }); return np.coins; },
    spendEnergy: (aiId, n) => { const p = load(aiId); commit(aiId, { ...p, energy: Math.max(0, p.energy - n), energyAt: p.energy >= ENERGY_MAX ? Date.now() : p.energyAt }); },
    award: (aiId, trophyId) => { const p = load(aiId); if (p.trophies.includes(trophyId)) return; commit(aiId, { ...p, trophies: [...p.trophies, trophyId] }); },
    recordPlay: (aiId, gameKey) => {
      const p = load(aiId);
      const playedAt = Date.now();
      const playNumber = (p.plays[gameKey] || 0) + 1;
      stampPlay(aiId, gameKey); // 与聊天行程共用一扇滑动窗：开局后短时间内的聊天续段不再另计一局
      // 第一次玩这款游戏 → 给角色留一条里程碑记忆(零LLM，memInsert 幂等去重)。
      if (!(p.plays[gameKey] > 0)) firstPlayMilestone(aiId, gameKey);
      // 每次开局只进共同活动线，不把普通一局灌成长记忆。聊天、漫游与跨设备读取同一份memory_events；
      // 来源身份带时间+页内序号，快速连开两局也不会被upsert误并。失败由memoryV2既有IDB补写箱自愈。
      void recordActivityEvents([{
        ai_id: aiId,
        event_type: 'game',
        event_at: new Date(playedAt).toISOString(),
        source_kind: 'arcade',
        source_ref: `${gameKey}:${playedAt}:${++activitySeq}`,
        actor_role: 'shared',
        summary: `和ta一起玩了「${GAME_LABEL[gameKey] || gameKey}」`,
        importance: 2,
        eligible_for_memory: false,
        payload: { game: gameKey, play_number: playNumber },
      }]);
      // 记一条"新鲜经历"——下次聊天 TA 会自然提起刚玩了什么(消费一次就清，不写记忆库)。
      try {
        noteFreshExperience(aiId, `你今天刚和ta一起玩了「${GAME_LABEL[gameKey] || gameKey}」`);
      } catch { /* 不影响游戏 */ }
      // 五二四〇B：开一局=统一进账 +2（台北日封顶防刷，见 gameEarn）；与局数同一拍原子落盘
      const earn = drainGameEarn(aiId, 'play');
      commit(aiId, { ...p, coins: Math.max(0, p.coins + earn), plays: { ...p.plays, [gameKey]: playNumber } });
    },
    recordChatPlay: (aiId, gameKey) => {
      const last = lastPlayStampAt.get(`${aiId}|${gameKey}`) || 0;
      const isNewOuting = Date.now() - last >= SHARED_PLAY_WINDOW_MS;
      stampPlay(aiId, gameKey); // 每一段都续窗：连续行程（choose/journey多段）始终算同一局
      if (isNewOuting) get().recordPlay(aiId, gameKey);
    },
    hasItem: (aiId, itemId) => load(aiId).items.includes(itemId),
    buy: (aiId, itemId) => {
      const item = ITEM_BY_ID[itemId];
      if (!item) return { ok: false, reason: '没有这件商品' };
      const p = load(aiId);
      if (item.kind !== 'consumable' && p.items.includes(itemId)) return { ok: false, reason: '已经拥有了' };
      if (p.coins < item.price) return { ok: false, reason: '金币不够' };
      const next: Profile = { ...p, coins: p.coins - item.price };
      if (item.effect === 'energy') next.energy = ENERGY_MAX;        // 消耗品：即时灌满精力
      else next.items = [...p.items, itemId];                        // 永久/摆件：入库
      commit(aiId, next);
      return { ok: true };
    },
    addCustomTrophy: (aiId, trophy) => { const p = load(aiId); commit(aiId, { ...p, customTrophies: [trophy, ...(p.customTrophies || [])].slice(0, 40) }); },
    addGachaPrize: (aiId, prize) => { const p = load(aiId); commit(aiId, { ...p, gachaPrizes: [prize, ...(p.gachaPrizes || [])].slice(0, 120) }); },
    commitGachaDraw: (aiId, cost, prizes, pity) => {
      const p = load(aiId);
      const coins = Math.max(0, p.coins - Math.max(0, cost));
      const np = commit(aiId, { ...p, coins, gachaPrizes: [...prizes, ...(p.gachaPrizes || [])].slice(0, 120), gachaPity: pity });
      return np.coins;
    },
    addCustomPrizeDef: (aiId, def) => { const p = load(aiId); commit(aiId, { ...p, gachaCustom: [def, ...(p.gachaCustom || [])].slice(0, 30) }); },
    removeCustomPrizeDef: (aiId, defId) => { const p = load(aiId); commit(aiId, { ...p, gachaCustom: (p.gachaCustom || []).filter((d) => d.id !== defId) }); },
    toggleCabinet: (aiId, prizeId) => {
      const p = load(aiId);
      commit(aiId, { ...p, cabinetIds: nextCabinetIds(p.gachaPrizes || [], p.cabinetIds, prizeId) });
    },
    setCabinet: (aiId, prizeIds) => {
      const p = load(aiId);
      commit(aiId, { ...p, cabinetIds: resolveCabinetIds(p.gachaPrizes || [], prizeIds) });
    },
  };
});
