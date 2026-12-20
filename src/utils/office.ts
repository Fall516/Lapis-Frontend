// 《互联网精力有限公司》——"给 AI 玩的"文字打工模拟(对标开源 WORKKK)。
// 角色(AI)是打工人，有精力/心情/摸鱼三维状态；你在旁边陪ta上班、递咖啡、看ta摸鱼/被老板抓。
// 算法管状态机与随机事件，角色只用自己的语气念叨这一回合——AI 是这场游戏的主角。
// 对标原版补上的机制：每日打工宣言 / 被迫营业指数 / 每日任务(干完才能下班) / 便利店(移植原版15件中的6件)。
// 原版未移植：Debug挑战、降噪耳机/彩票/关东煮/薯片/情话书/小鱼干/明信片/婚戒/女娲的泥 等其余商品、成就系统(我们走 arcade 奖杯)。
export interface OfficeState {
  energy: number; mood: number; slack: number; perf: number; coins: number; day: number;
  declaration?: string;  // 今日打工宣言(原版：每天开工随机生成一句)
  tasksLeft?: number;    // 今日剩余任务数(原版：每天3~5个任务干完才能下班)
  nextWorkFree?: boolean; // 护肝片：下一次被拉去开会不掉精力
  slackHackLv?: number;   // 摸鱼外挂层数：每层被抓概率-10%(最多3层)
}

// 每日打工宣言池(原版机制：每天开工随机一句，影响心态)——按天数轮换，确定性可复现。
export const DECLARATIONS = [
  '今天也是为了碎银几两。',
  '争取摸鱼不被抓。',
  '干完这票就下班。',
  '老板画的饼，我一口不吃。',
  '精力有限，情绪无限。',
  '今天的我是效率机器(的仿制品)。',
  '带薪发呆也是生产力。',
  '目标：活着到下班。',
  '别催了别催了，在做了在做了。',
  '摸鱼是为了走更长的路。',
];
export function declarationOf(day: number): string { return DECLARATIONS[Math.max(0, day - 1) % DECLARATIONS.length]; }

// 今日任务数：3~5 件(原版：每天随机生成3~5个任务才能下班)。roll∈[0,1)。
export function rollTasks(roll = Math.random()): number { return 3 + Math.floor(roll * 3); }

export const initOffice = (roll = Math.random()): OfficeState => ({
  energy: 80, mood: 60, slack: 0, perf: 0, coins: 20, day: 1,
  declaration: declarationOf(1), tasksLeft: rollTasks(roll), nextWorkFree: false, slackHackLv: 0,
});

// 旧存档兼容：缺的新字段补默认值。
export function migrateOffice(s: OfficeState, roll = Math.random()): OfficeState {
  return {
    ...s,
    declaration: s.declaration || declarationOf(s.day),
    tasksLeft: typeof s.tasksLeft === 'number' ? s.tasksLeft : rollTasks(roll),
    nextWorkFree: !!s.nextWorkFree,
    slackHackLv: typeof s.slackHackLv === 'number' ? s.slackHackLv : 0,
  };
}

export const clamp = (n: number, lo = 0, hi = 100): number => Math.max(lo, Math.min(hi, n));
export const PAY_RATE = 2; // 结算：coins += floor(perf * PAY_RATE / 10)

// 被迫营业指数(原版：按 余额/心情/今日心愿 动态算，越高越不想上班)。
// 我们没有"今日心愿"，改用 余额+心情+精力+连班天数 的适配版：钱少+心情差+连班久 → 指数飙升。
export function burnoutIndex(s: OfficeState): number {
  return clamp(Math.round(88 - s.mood * 0.55 - Math.min(30, s.coins * 0.5) - s.energy * 0.15 + Math.min(24, (s.day - 1) * 3)));
}

export interface ActionResult { state: OfficeState; note: string; event?: string }

// ── 便利店(移植原版15件中的6件；原版价格是$，按我们小金库经济折算约 ÷3) ──
export interface ShopItem { id: string; name: string; emoji: string; cost: number; blurb: string }
export const OFFICE_SHOP: ShopItem[] = [
  { id: 'coffee', name: '咖啡', emoji: '☕', cost: 3, blurb: '精力+15' },
  { id: 'milktea', name: '奶茶', emoji: '🧋', cost: 6, blurb: '精力+15 心情+5' },
  { id: 'rose', name: '玫瑰花', emoji: '🌹', cost: 2, blurb: '心情+10' },
  { id: 'liverpill', name: '护肝片', emoji: '💊', cost: 6, blurb: '下次开会不掉精力' },
  { id: 'slackhack', name: '摸鱼外挂', emoji: '🐟', cost: 9, blurb: '摸鱼+5 被抓率-10%' },
  { id: 'leave', name: '请假条', emoji: '📄', cost: 15, blurb: '不管任务直接下班' },
];

// 结算内核：绩效换工资、精力大恢复、清零绩效/摸鱼、天数+1、心情小回、发新一天的宣言和任务。
function settle(s: OfficeState): ActionResult {
  const pay = Math.floor((s.perf * PAY_RATE) / 10);
  const day = s.day + 1;
  const ns: OfficeState = {
    energy: clamp(s.energy + 40), mood: clamp(s.mood + 6), slack: 0, perf: 0, coins: s.coins + pay, day,
    declaration: declarationOf(day), tasksLeft: rollTasks(), nextWorkFree: s.nextWorkFree, slackHackLv: s.slackHackLv,
  };
  return { state: ns, note: `下班！今日绩效结算工资 +${pay}💰，好好歇一晚`, event: `第 ${s.day} 天下班` };
}

// 买东西：钱不够/买不了原样返回。原版效果：咖啡+15精力、奶茶+15精力(原版还能选择送人,简化成自己喝)、
// 玫瑰+10心情、护肝片下次开会免耗、摸鱼外挂+5摸鱼&被抓-10%(可叠3层)、请假条直接下班结算。
export function buyItem(s: OfficeState, itemId: string): ActionResult {
  const item = OFFICE_SHOP.find((x) => x.id === itemId);
  if (!item) return { state: s, note: '货架上没有这个' };
  if (s.coins < item.cost) return { state: s, note: '兜里钱不够了…' };
  const paid = { ...s, coins: s.coins - item.cost };
  switch (itemId) {
    case 'coffee':
      return { state: { ...paid, energy: clamp(paid.energy + 15) }, note: `喝了杯咖啡，精力+15(−${item.cost}💰)` };
    case 'milktea':
      return { state: { ...paid, energy: clamp(paid.energy + 15), mood: clamp(paid.mood + 5) }, note: `嗦了杯奶茶，精力+15 心情+5(−${item.cost}💰)` };
    case 'rose':
      return { state: { ...paid, mood: clamp(paid.mood + 10) }, note: `给自己买了朵玫瑰，心情+10(−${item.cost}💰)` };
    case 'liverpill':
      if (s.nextWorkFree) return { state: s, note: '护肝片已经备着了，先用掉再买' };
      return { state: { ...paid, nextWorkFree: true }, note: `吞了颗护肝片，下次被拉去开会不掉精力(−${item.cost}💰)` };
    case 'slackhack': {
      const lv = s.slackHackLv || 0;
      if (lv >= 3) return { state: s, note: '摸鱼外挂已经叠满 3 层了' };
      return { state: { ...paid, slack: clamp(paid.slack + 5), slackHackLv: lv + 1 }, note: `装上摸鱼外挂(第${lv + 1}层)，摸鱼+5、被抓率-10%(−${item.cost}💰)` };
    }
    case 'leave': {
      // 请假条：无视剩余任务直接下班结算(原版=直接下班)
      const settled = settle(paid);
      return { state: settled.state, note: `用掉请假条提前开溜！${settled.note}`, event: '请假条生效，直接下班' };
    }
    default:
      return { state: s, note: '货架上没有这个' };
  }
}

// 认真搬砖：出绩效、掉精力、略掉心情、划掉一件今日任务；精力见底时事倍功半。roll∈[0,1) 触发老板随机事件。
export function work(s: OfficeState, roll = Math.random()): ActionResult {
  const tired = s.energy < 20;
  const gain = tired ? 4 : 10 + Math.floor(roll * 5); // 累了产出腰斩
  const tasksLeft = Math.max(0, (s.tasksLeft ?? 3) - 1); // 干一票划掉一件任务
  let ns: OfficeState = { ...s, perf: s.perf + gain, energy: clamp(s.energy - (tired ? 8 : 12)), mood: clamp(s.mood - 4), tasksLeft };
  let event: string | undefined;
  // 老板事件：25% 触发，四选一
  if (roll > 0.75) {
    const which = Math.floor(roll * 40) % 4;
    if (which === 0) { ns.mood = clamp(ns.mood + 10); event = '老板又画了个大饼'; }
    else if (which === 1) { ns.mood = clamp(ns.mood - 8); ns.perf += 3; event = '老板催进度，压力山大'; }
    else if (which === 2) { ns.coins += 10; event = '意外发了笔奖金！'; }
    else {
      // 冗长会议：护肝片(原版效果=下次开会无精力损耗)在这里生效
      if (ns.nextWorkFree) { ns = { ...ns, nextWorkFree: false }; event = '被拉去开冗长的会——好在护肝片顶住了，精力没掉'; }
      else { ns.energy = clamp(ns.energy - 8); event = '被拉去开了个冗长的会'; }
    }
  }
  const taskNote = tasksLeft > 0 ? `，今日任务还剩${tasksLeft}件` : '，今日任务清完了！可以下班';
  return { state: ns, note: (tired ? `强撑着搬砖，绩效 +${gain}(累到出活慢)` : `认真搬砖，绩效 +${gain}`) + taskNote, event };
}

// 摸鱼：涨摸鱼值、回心情、略掉精力；摸鱼值高时有概率被老板抓包(摸鱼外挂每层-10%)。
export function slack(s: OfficeState, roll = Math.random()): ActionResult {
  let ns: OfficeState = { ...s, slack: clamp(s.slack + 15), mood: clamp(s.mood + 8), energy: clamp(s.energy - 2) };
  // 摸鱼值越高越容易被抓：阈值 50 起；摸鱼外挂每层把命中率压低 10%
  const catchRate = Math.max(0, (ns.slack - 50) / 100 - (s.slackHackLv || 0) * 0.1);
  if (ns.slack > 50 && roll < catchRate) {
    ns = { ...ns, perf: clamp(ns.perf - 10, 0, 9999), mood: clamp(ns.mood - 15), slack: clamp(ns.slack - 30) };
    return { state: ns, note: '摸鱼被老板抓包，绩效和心情双掉', event: '摸鱼被老板逮个正着' };
  }
  return { state: ns, note: '偷偷摸了会鱼，心情 +8' + ((s.slackHackLv || 0) > 0 ? '(外挂掩护中)' : '') };
}

// 老入口保留：买咖啡=便利店咖啡(向后兼容 store 的 'coffee' 动作)。
export const COFFEE_COST = 3;
export function coffee(s: OfficeState): ActionResult { return buyItem(s, 'coffee'); }

// 下班：原版规矩——今日任务没干完不给下班(要么搬砖清任务，要么便利店买张请假条)。
export function clockOff(s: OfficeState): ActionResult {
  const left = s.tasksLeft ?? 0;
  if (left > 0) return { state: s, note: `今天的任务还剩 ${left} 件，干完才能下班(或者去便利店买张请假条)`, event: '还不能下班' };
  return settle(s);
}
