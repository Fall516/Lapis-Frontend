import { useBackupTask, saveReadyBackup } from '../utils/backupTask';
import { useEffect, useState, useMemo, lazy, Suspense } from 'react';
import { bjShift, bjDayIndex, BJ_OFFSET_MS } from '../utils/bjTime.ts';
import {
  Bell, HeartHandshake, CalendarHeart, Compass, Users, Gift, Mail, Loader2,
} from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { SectionLabel } from '../components/SectionLabel';
import { useAppStore } from '../stores/appStore';
import { loadNotifCache, markNotifSeen, getNotifSeenIds, type NotifItem } from '../utils/notif';
import { buildNotifications } from '../utils/notifGen';
const RoleAlarmPanel = lazy(() => import('../components/RoleAlarmPanel'));

// 通知流 / 通知中心：汇总所有角色的最近动态（牵挂 / 纪念日 / 漫游明信片 / 广场新帖 / 月度胶囊 /
// 到期的未来信 / 整百天·周年里程碑——后两针二六三〇批补上，letter 空槽从此有真数据源）。
// 进页面即刷新一次（loading 态），列表按时间倒序、分「即将 / 今天 / 更早」三段。
// 点某条跳对应板块；未读(ts>上次看到)高亮，进页面后标记已读清红点。全程零 LLM。

const KIND_META: Record<NotifItem['kind'], { icon: any; label: string; tint: string }> = {
  concern: { icon: HeartHandshake, label: '牵挂', tint: 'text-rose-warm' },
  anniv: { icon: CalendarHeart, label: '纪念日', tint: 'text-maple' },
  roam: { icon: Compass, label: '漫游', tint: 'text-accent' },
  forum: { icon: Users, label: '机社交', tint: 'text-brown-light' },
  capsule: { icon: Gift, label: '月度回忆', tint: 'text-rose-warm' },
  letter: { icon: Mail, label: '信', tint: 'text-accent' },
};

// 相对时间：未来(纪念日/牵挂到点)说「还有N天」，过去说「刚刚/N分钟前…」
function relTime(ts: number): string {
  if (!ts) return '';
  const diff = ts - Date.now();
  if (diff > 0) {
    const days = Math.ceil(diff / 86400000);
    if (days <= 0) return '今天';
    if (days === 1) return '明天';
    if (days <= 30) return `还有 ${days} 天`;
    const d = bjShift(ts);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  }
  const ago = -diff;
  if (ago < 60000) return '刚刚';
  if (ago < 3600000) return `${Math.floor(ago / 60000)} 分钟前`;
  if (ago < 86400000) return `${Math.floor(ago / 3600000)} 小时前`;
  if (ago < 172800000) return '昨天';
  const d = bjShift(ts);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

// 分段：未来=即将到来；今天之内=今天；更早=更早
function bucketOf(ts: number): 'upcoming' | 'today' | 'earlier' {
  const startOfToday = bjDayIndex() * 86400000 - BJ_OFFSET_MS; // 北京今日0点的真实UTC时刻
  const endOfToday = startOfToday + 86400000;
  if (ts >= endOfToday) return 'upcoming';
  if (ts >= startOfToday) return 'today';
  return 'earlier';
}
const BUCKET_LABEL: Record<string, string> = { upcoming: '即将到来', today: '今天', earlier: '更早' };
const BUCKET_ORDER = ['upcoming', 'today', 'earlier'] as const;

function QuietGo({ to, onGo, children }: { to: string; onGo: (page: string) => void; children: string }) {
  return (
    <button type="button" onClick={() => onGo(to)} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">
      {children}
    </button>
  );
}

export function NotificationCenter() {
  const setPage = useAppStore((s) => s.setPage);
  const [items, setItems] = useState<NotifItem[]>(() => loadNotifCache()?.items ?? []);
  const [loading, setLoading] = useState(true);
  const backupTask = useBackupTask();
  const hasBackupAction = backupTask.phase === 'ready' || backupTask.phase === 'failed' || (backupTask.phase === 'done' && backupTask.result?.errors?.length > 0);
  const [reminderIssues, setReminderIssues] = useState<{ id: string; text: string; status: string }[]>([]);
  const [issueError, setIssueError] = useState('');
  const [issueRefresh, setIssueRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    void (async () => {
      const response = await fetch('/api/assistant/state');
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!active) return;
      setReminderIssues((data.tasks || []).filter((task: any) => task.status === 'pending' && ['failed', 'unknown'].includes(task.reminder?.status)).map((task: any) => ({ id: task.id, text: task.text, status: task.reminder.status })));
      setIssueError('');
    })().catch(() => { if (active) setIssueError('提醒状态暂时没有读到'); });
    return () => { active = false; };
  }, [issueRefresh]);
  // 进页面这一刻的「已读集合」：用它决定哪些高亮（稍后才把当前列表全标已看，避免刚进来就全不高亮）
  const [seenAtOpen] = useState<Set<string>>(() => getNotifSeenIds());

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const fresh = await buildNotifications();
        if (!alive) return;
        setItems(fresh);
        // 清红点：把当前列表里的通知 id 都记成"已看过"（二八三批·探子#1：改id集合，未来纪念日不再压制真·新动态）
        markNotifSeen(fresh.map((n) => n.id));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const groups = useMemo(() => {
    const by: Record<string, NotifItem[]> = { upcoming: [], today: [], earlier: [] };
    for (const n of items) by[bucketOf(n.ts)].push(n);
    for (const k of BUCKET_ORDER) by[k].sort((a, b) => b.ts - a.ts);
    return by;
  }, [items]);

  const isEmpty = !loading && items.length === 0 && !hasBackupAction && reminderIssues.length === 0 && !issueError;
  const unreadCount = items.filter((n) => !seenAtOpen.has(n.id)).length;
  // 五六九〇批：空铃可点。逛一逛→漫游，记点什么→纪念日。加载中不给假路。跳转零 fetch 零模型。
  const goQuietSource = (page: string) => {
    useAppStore.getState().setPage(page);
  };

  return (
    <div className="h-full overflow-y-auto px-5 pt-3 pb-5 space-y-5">
      {/* 一一四〇批：旧「SubPageHeader 平头 + 单独一行小引言」双层结构合并成一张编辑刊头（金焦点=本次新动静数） */}
      <EditorialHeader
        kicker="Notifications"
        title="通知流"
        subtitle="这段时间，他们那边的一些动静"
        focusValue={unreadCount}
        focusLabel="new"
        controls={loading ? <Loader2 size={15} className="animate-spin text-accent/50" /> : undefined}
      />

      <Suspense fallback={<p>正在读取闹钟…</p>}><RoleAlarmPanel /></Suspense>
      {(hasBackupAction || reminderIssues.length > 0 || issueError) && <section aria-label="待处理" className="glass-v4 rounded-2xl p-4 space-y-3">
        <div className="flex justify-between text-[13px] text-brown"><b>需要处理</b><button onClick={() => setIssueRefresh((n) => n + 1)} className="text-accent">刷新</button></div>
        {hasBackupAction && <div className="text-[12px] text-brown-light space-y-2">
          <p>{backupTask.phase === 'ready' ? '备份已经打包好，还没有保存到文件。' : `${backupTask.title}：${backupTask.detail}`}</p>
          {backupTask.phase === 'ready' ? <button onClick={() => void saveReadyBackup()} className="text-accent underline">保存备份</button> : <button onClick={() => goQuietSource('backup')} className="text-accent underline">到备份页处理</button>}
        </div>}
        {reminderIssues.slice(0, 20).map((item) => <button key={item.id} onClick={() => goQuietSource('assistant')} className="block w-full text-left text-[12px] text-brown-light">
          「{item.text}」· {item.status === 'failed' ? '手机提醒发送失败' : '手机提醒结果未知，已暂停自动重复发送'} <span className="text-accent">去督促台 ›</span>
        </button>)}
        {reminderIssues.length > 20 && <p className="text-[11px] text-brown-light">还有 {reminderIssues.length - 20} 项，请到督促台查看。</p>}
        {issueError && <p role="status" className="text-[12px] text-brown-light">{issueError}，可点刷新重试。</p>}
      </section>}
      {loading && items.length === 0 ? (
        <div className="py-20 flex items-center justify-center">
          <Loader2 size={22} className="animate-spin text-accent/50" />
        </div>
      ) : isEmpty ? (
        <EmptyState en="All Quiet" zh={<>这里还很安静。等他们<QuietGo to="roaming" onGo={goQuietSource}>逛一逛</QuietGo>、<QuietGo to="countdown" onGo={goQuietSource}>记点什么</QuietGo>，动静就会汇到这儿来</>} icon={<Bell size={20} strokeWidth={1.3} />} />
      ) : (
        <div className="space-y-6">
          {BUCKET_ORDER.map((bk) => {
            const list = groups[bk];
            if (!list.length) return null;
            return (
              <div key={bk} className="space-y-2.5">
                <SectionLabel count={list.length}>{BUCKET_LABEL[bk]}</SectionLabel>
                {list.map((n) => {
                  const meta = KIND_META[n.kind];
                  const Icon = meta.icon;
                  const unread = !seenAtOpen.has(n.id);
                  return (
                    <button
                      key={n.id}
                      onClick={() => setPage(n.page)}
                      className={`w-full text-left glass-v4 rounded-[1.2rem] px-4 py-3.5 flex items-start gap-3 active:scale-[0.99] transition-all ${unread ? 'ring-1 ring-accent/35' : ''}`}
                    >
                      {/* 图标（按 kind），未读时点一颗小金点 */}
                      <span className="relative shrink-0 mt-0.5">
                        <span className="w-9 h-9 rounded-full bg-white/55 dark:bg-white/10 border border-cream-dark/25 dark:border-accent/15 flex items-center justify-center">
                          <Icon size={16} className={meta.tint} strokeWidth={1.6} />
                        </span>
                        {unread && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-accent border-2 border-white/80 dark:border-[#1c1a17]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className={`text-[13px] font-medium truncate ${unread ? 'v4-ink' : 'v4-sub'}`}>{n.title}</span>
                          <span className="ml-auto text-[9px] v4-faint font-mono shrink-0">{relTime(n.ts)}</span>
                        </div>
                        <p className="font-serif text-[12px] v4-sub leading-[1.7] mt-1 line-clamp-2">{n.body}</p>
                        <span className="inline-block mt-1.5 text-[9px] v4-faint tracking-[0.15em] uppercase font-display">{meta.label}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
