// ── 五二四〇批B段·gameEarn 统一进账（用户 0813 21:17 口述：「所有小游戏输赢统一换算成
// 游戏币（可能赢零个甚至输币）」+ 每日进账上限防刷）──
// 设计：不逐个改二十几个游戏，而是挂在三个既有统一咽喉上（零游戏内部逻辑触碰）：
//   ① arcadeStore.recordPlay —— 每开一局 +2（所有游戏/聊天行程共用的开局账，滑动窗防重复）；
//   ② gameMilestone.noteStreak —— 棋牌胜负（TA视角）：赢 +8 / 平 +2 / 输 −3（输币照扣）；
//   ③ gameMilestone.gameMilestone —— 有意义的节点（稀有鱼/图鉴涨档/通关/破纪录…，
//      本就「绝不每局都写」自带防刷）再 +3。
// 防刷：正进账合计受台北日上限（DAILY_EARN_CAP）钳制，封顶后正进账静默归零；
// 输币不设限（没人靠输币刷钱）。钱包=arcade 共享钱包（抽奖/买摆件同一本账，五三〇A 的币源）。

export type EarnKind = 'play' | 'win' | 'draw' | 'lose' | 'milestone';

// 币量表（对照单抽 40：赢五局或玩喝彩节点凑一抽，日封顶三抽期望——改动会撞五二四〇B契约）
export const GAME_EARN_TABLE: Record<EarnKind, number> = { play: 2, win: 8, draw: 2, lose: -3, milestone: 3 };
export const DAILY_EARN_CAP = 120;

// 台北自然日（与游戏里程碑记忆同一口径 Asia/Shanghai=UTC+8）
export function taipeiDayKey(now = Date.now()): string {
  const d = new Date(now + 8 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

// 纯核（契约直测）：本次进账多少、有多少计入日额度。
// 正进账被剩余日额度截断（可部分入账）；负进账原样通过、不占额度。
export function computeEarn(kind: EarnKind, earnedToday: number): { delta: number; countTowardCap: number } {
  const base = GAME_EARN_TABLE[kind] ?? 0;
  if (base <= 0) return { delta: base, countTowardCap: 0 };
  const room = Math.max(0, DAILY_EARN_CAP - Math.max(0, earnedToday));
  const delta = Math.min(base, room);
  return { delta, countTowardCap: delta };
}

interface EarnLedger { day: string; earned: number }
const LKEY = (aiId: string) => `game-earn-${aiId}`;

function readLedger(aiId: string, now = Date.now()): EarnLedger {
  const day = taipeiDayKey(now);
  try {
    const j = JSON.parse(localStorage.getItem(LKEY(aiId)) || '') as EarnLedger;
    if (j && j.day === day && typeof j.earned === 'number') return j;
  } catch { /* 没账/坏账=今天从零起 */ }
  return { day, earned: 0 };
}

// 记账+返回本次应入钱包的增减量（钱包本体由调用方原子提交，这里只管额度账本）。
// localStorage 缺席（隐私模式/测试环境）＝当天额度账不落盘，币照给：宁多给不误吞。
export function drainGameEarn(aiId: string, kind: EarnKind, now = Date.now()): number {
  if (!aiId) return 0;
  let ledger: EarnLedger;
  try { ledger = readLedger(aiId, now); } catch { return GAME_EARN_TABLE[kind] ?? 0; }
  const { delta, countTowardCap } = computeEarn(kind, ledger.earned);
  if (countTowardCap > 0) {
    try { localStorage.setItem(LKEY(aiId), JSON.stringify({ day: ledger.day, earned: ledger.earned + countTowardCap })); } catch { /* 写不进=下次重算 */ }
  }
  return delta;
}

// 今天还差多少封顶（大厅/抽奖屋可展示「今天还能赚多少」）
export function earnRoomToday(aiId: string, now = Date.now()): number {
  try { return Math.max(0, DAILY_EARN_CAP - readLedger(aiId, now).earned); } catch { return DAILY_EARN_CAP; }
}
