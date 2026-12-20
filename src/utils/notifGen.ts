// 通知流的「生成」逻辑：从各现有数据源汇总最近动态 → 去重 → 按 ts 倒序 → 存进缓存壳(notif.ts)。
// 全程零 LLM：只做本地读取 + 云表带 limit 的轻查询（绝不拉全库）。每类最多取最近 5 条。
// 数据源与 page 跳转 id（都对齐了各页面 / SpacePage / App.tsx 的真实 setPage id）：
//   concern  → 表 concerns          → page 'concerns'         （未了却的牵挂）
//   anniv    → 表 countdown_items   → page 'countdown'        （即将到来的纪念日，ts=那天0点）
//   roam     → localStorage 明信片   → page 'roaming'          （新漫游明信片，getRoamPostcards）
//   forum    → 表 forum_posts       → page 'forum'            （新顶帖，排除用户自己发的）
//   capsule  → MonthlyCapsule(月度)  → page 'monthly-capsule'  （每月月初为上个月备一枚胶囊）
//   letter   → 表 time_capsules      → page 'timeline'         （二六三〇批：到期未拆的「给未来写信」；
//              内容保密到拆开那天——通知只报日期绝不带信文）
//   anniv⭐  → 本地 nextMilestone()  → page 'timeline'         （二六三〇批：整百天/周年，复用二五二〇批算法）
import { supabase } from './supabase';
import { bjDayKey, bjShift, BJ_OFFSET_MS } from './bjTime.ts';
import { useAppStore } from '../stores/appStore';
import { getRoamPostcards } from '../stores/roamStore';
import { listKeptImages } from './keptImages';
import { nextMilestone, fmtMilestoneDate } from './anniversary';
import { saveNotifCache, type NotifItem } from './notif';

const PER_KIND = 5; // 每类最多取最近 5 条

function tsOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return isNaN(t) ? 0 : t;
}

// ── 牵挂：还搁在心上（status=active）的事，各生成一条 ──
async function buildConcerns(aiId?: string): Promise<NotifItem[]> {
  try {
    let q = supabase.from('concerns').select('id, ai_id, content, due_at, created_at, status').eq('status', 'active');
    if (aiId) q = q.eq('ai_id', aiId);
    const { data } = await q.order('created_at', { ascending: false }).limit(PER_KIND);
    return (data || []).map((c: any) => ({
      id: `concern-${c.id}`,
      kind: 'concern' as const,
      title: '一件还搁在心上的事',
      body: String(c.content || '').slice(0, 120),
      // due_at 可能在未来（到点提醒）；没有就用记下的时间
      ts: tsOf(c.due_at) || tsOf(c.created_at),
      page: 'concerns',
      aiId: c.ai_id,
    }));
  } catch { return []; }
}

// ── 纪念日：即将到来（未过、且在往后 45 天内）的日子，ts=那天 0 点 ──
async function buildAnniversaries(aiId?: string): Promise<NotifItem[]> {
  try {
    const todayStr = bjDayKey();
    let q = supabase.from('countdown_items').select('id, ai_id, title, target_date, emoji, is_past')
      .eq('is_past', false).gte('target_date', todayStr);
    if (aiId) q = q.eq('ai_id', aiId);
    const { data } = await q.order('target_date', { ascending: true }).limit(PER_KIND);
    const now = Date.now();
    return (data || [])
      .map((a: any) => {
        const ts = tsOf(`${a.target_date}T00:00:00+08:00`); // 纪念日零点=北京零点
        const days = Math.max(0, Math.ceil((ts - now) / 86400000));
        return {
          id: `anniv-${a.id}`,
          kind: 'anniv' as const,
          title: `${a.emoji || '📅'} ${a.title || '一个日子'}`,
          body: days <= 0 ? '就是今天' : days === 1 ? '就在明天' : `还有 ${days} 天`,
          ts,
          page: 'countdown',
          aiId: a.ai_id,
        };
      })
      // 只留 45 天以内的，别把太远的日子也报成通知
      .filter((n) => n.ts - now <= 45 * 86400000);
  } catch { return []; }
}

// ── 漫游明信片：本地相册里最新寄回的几张（按角色存，跨角色汇总）。
//    二四〇批附：接收过的明信片(已搬进 IndexedDB 本地图库、临时相册原件已清)也要算进来——
//    "寄回过一张"这个动态是真实发生过的，不能因为用户把它收好了就从通知里消失。──
async function buildRoamPostcards(aiId?: string): Promise<NotifItem[]> {
  try {
    const ids = aiId ? [aiId] : useAppStore.getState().roles.map((r) => r.id);
    const items: NotifItem[] = [];
    const push = (roleId: string, pid: string, text: string, ts: number) => items.push({
      id: `roam-${roleId}-${pid}`,
      kind: 'roam',
      title: '寄回一张明信片',
      body: String(text || '逛到一处，想起你').slice(0, 120),
      ts,
      page: 'roaming',
      aiId: roleId,
    });
    for (const id of ids) {
      for (const p of await getRoamPostcards(id)) push(id, p.id, p.text, tsOf(p.created_at));
    }
    try {
      for (const k of await listKeptImages()) {
        if (k.source !== '明信片' || !ids.includes(k.aiId)) continue;
        push(k.aiId, k.id, k.note || '', k.ts || k.keptAt);
      }
    } catch { /* 本地图库读不了就只看临时相册 */ }
    const seen = new Set<string>();
    return items
      .filter((n) => (seen.has(n.id) ? false : (seen.add(n.id), true)))
      .sort((a, b) => b.ts - a.ts).slice(0, PER_KIND);
  } catch { return []; }
}

// ── 论坛：广场上新冒出来的顶帖（排除用户自己发的 user 帖） ──
async function buildForum(): Promise<NotifItem[]> {
  try {
    const { data } = await supabase.from('forum_posts')
      .select('id, ai_id, author_name, content, parent_id, created_at')
      .is('parent_id', null).neq('ai_id', 'user')
      .order('created_at', { ascending: false }).limit(PER_KIND);
    return (data || []).map((p: any) => ({
      id: `forum-${p.id}`,
      kind: 'forum' as const,
      title: `${p.author_name || '某位'} 在广场发了动态`,
      body: String(p.content || '').slice(0, 120),
      ts: tsOf(p.created_at),
      page: 'forum',
      aiId: p.ai_id,
    }));
  } catch { return []; }
}

// ── 二六三〇批·到期的信：「给未来写信」约定日已到还没拆的，提醒去时间线拆开。
//    信的内容从封存起就保密到拆开那刻——这里只查日期字段，绝不 select 信文，通知里也只报日期。
//    open_at 按北京日历比较（与时光胶囊组件 daysUntil 同口径，三六二〇批统一东八钟）。──
function localTodayStr(): string {
  return bjDayKey();
}
async function buildLetters(aiId?: string): Promise<NotifItem[]> {
  try {
    let q = supabase.from('time_capsules').select('id, ai_id, open_at, created_at')
      .eq('opened', false).lte('open_at', localTodayStr());
    if (aiId) q = q.eq('ai_id', aiId);
    const { data } = await q.order('open_at', { ascending: false }).limit(PER_KIND);
    return (data || []).map((c: any) => {
      const w = bjShift(Date.parse(c.created_at));
      return {
        id: `letter-${c.id}`,
        kind: 'letter' as const,
        title: '有一封信到日子了',
        body: `${isNaN(w.getTime()) ? '当时' : `${w.getUTCMonth() + 1}月${w.getUTCDate()}日`}写给未来的那封信，约定的日子到了——去时间线拆开吧`,
        ts: tsOf(`${c.open_at}T00:00:00+08:00`), // 拆信日零点=北京零点
        page: 'timeline',
        aiId: c.ai_id,
      };
    });
  } catch { return []; }
}

// ── 二六三〇批·里程碑：整百天/周年临近(≤13天)时进通知铃，与时间线低语卡同一算法（二五二〇批）。
//    纯本地计算零查询；id 按里程碑本身稳定，同一个里程碑不会因反复进页重复成新通知。──
function buildMilestone(): NotifItem[] {
  const m = nextMilestone();
  if (!m) return [];
  return [{
    id: `milestone-${m.yearly ? `y${m.n}` : `d${m.n}`}`,
    kind: 'anniv' as const,
    title: `⭐ ${m.label}`,
    body: m.daysLeft === 0 ? '就是今天' : `还有 ${m.daysLeft} 天（${fmtMilestoneDate(m.date)}）`,
    ts: m.date.getTime(),
    page: 'timeline',
  }];
}

// ── 月度胶囊：每月月初，为「上个月」备一枚回忆胶囊（月度页按月即时汇总，无独立表，故按日历生成一条）。
//    ts=本月 1 号 0 点 → 月初那几天自然显示为「新」，进页面标记已读后不再反复红点。──
function buildCapsule(): NotifItem[] {
  const b = bjShift();
  const monthStart = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 1) - BJ_OFFSET_MS); // 北京本月1日0点的真实UTC时刻
  // 上个月的月份数字（1~12）
  const lastMonth = b.getUTCMonth() === 0 ? 12 : b.getUTCMonth();
  return [{
    id: `capsule-${b.getUTCFullYear()}-${String(b.getUTCMonth() + 1).padStart(2, '0')}`,
    kind: 'capsule',
    title: `${lastMonth} 月的回忆胶囊`,
    body: '上个月的点点滴滴，汇成了一页——高频词、心情天气、最亮的几条记忆，进去看看。',
    ts: monthStart.getTime(),
    page: 'monthly-capsule',
  }];
}

/**
 * 汇总所有来源的最近动态：并发查询 → 去重(按 id) → 按 ts 倒序 → 存缓存并返回。
 * @param aiId 传了就只看这个角色的动态；不传=汇总所有角色（通知流本就是全角色汇总）。
 */
export async function buildNotifications(aiId?: string): Promise<NotifItem[]> {
  const [concerns, annivs, forum, roam, letters] = await Promise.all([
    buildConcerns(aiId),
    buildAnniversaries(aiId),
    buildForum(),
    buildRoamPostcards(aiId),
    buildLetters(aiId),
  ]);
  const capsule = buildCapsule();
  const milestone = buildMilestone();

  const all = [...letters, ...concerns, ...annivs, ...milestone, ...roam, ...forum, ...capsule];
  // 去重（同 id 只留一条）
  const seen = new Set<string>();
  const deduped = all.filter((n) => (seen.has(n.id) ? false : (seen.add(n.id), true)));
  deduped.sort((a, b) => b.ts - a.ts);

  saveNotifCache(deduped);
  return deduped;
}
