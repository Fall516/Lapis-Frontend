// 二〇三〇批·能力足迹：TA主动用过哪些能力，一步一个脚印看得见。
// 缘起：用户8/12反馈"能力该用的时候也不用"，一三四〇批上线了轻推+痕迹（capabilityTraces），
// 但效果好坏用户只能凭体感——这页把痕迹聚成账：近7/30天每种记录类能力用了几次、最近一次
// 记的是什么。数据纯读本机 IDB（复用一六四〇 cacheGetMessagesSince 深扫+内存消息合并），
// 零服务器请求、零提示词/缓存触碰、零 Provider 消息；三通道天然一体（痕迹在前端结算层落）。
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Footprints, RefreshCw, Loader2, Sparkles, Heart, BookOpen, ListTodo, Music, Moon, Gift, Smile, MessageCircle, BookOpenCheck, Calendar, Lock, HeartHandshake, Check, Clock, Activity, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { Expl } from '../components/Expl';
import { useRoleView, RoleViewPicker, ALL_ROLES_VIEW } from '../components/RoleViewPicker';
import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { cacheGetMessagesSince } from '../utils/cache';
import { aggregateFootprints, relativeTimeLabel, type FootprintMessage, type FootprintSummary } from '../utils/capabilityFootprint';
import { StarlightConstellation } from '../components/StarlightConstellation';

// 痕迹标签→图标（仅装饰；没登记的新标签走 Zap 兜底，不会漏显示）
const LABEL_ICONS: Record<string, LucideIcon> = {
  记住: Sparkles, 深记: Heart, 此刻记忆: Clock, 情感自述: Activity,
  日记: BookOpen, 待办: ListTodo, 碎碎念: MessageCircle, 点歌: Music,
  梦境: Moon, 心愿: Gift, 心情: Smile, 问答: MessageCircle,
  共读: BookOpenCheck, 纪念日: Calendar, 加密手记: Lock,
  牵挂: HeartHandshake, 牵挂了却: Check,
};

const TRACES_SINCE_NOTE = '足迹从 2026-08-12 起才开始记录（那天给"真实执行的记录动作"加上了留痕）；更早的使用没有账，不是TA没用过。';

export function CapabilityFootprintPage() {
  const { aiFilter, viewAiId } = useRoleView('capability-footprint');
  const roles = useAppStore((s) => s.roles);
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const [result, setResult] = useState<{ key: string; summary: FootprintSummary } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const requestRevision = useRef(0);
  const queryKey = `${viewAiId}:${windowDays}`;
  const summary = result?.key === queryKey ? result.summary : null;
  const displayLoading = loading || result?.key !== queryKey;

  const load = useCallback(async () => {
    const revision = ++requestRevision.current;
    const requestKey = queryKey;
    setLoading(true);
    const sinceMs = Date.now() - windowDays * 86_400_000;
    type FpMsg = FootprintMessage & { id?: string };
    let scanned: FpMsg[] = [];
    try {
      scanned = await cacheGetMessagesSince<FpMsg>(sinceMs);
    } catch { /* IDB读不动就只用内存消息，页面照常出账 */ }
    // 内存消息优先合并（刚落地的最新一轮可能还没进深扫窗口）
    const mem = useChatStore.getState().messages as FpMsg[];
    const seen = new Set(mem.map((m) => m.id).filter(Boolean));
    const merged = [...mem, ...scanned.filter((m) => !m.id || !seen.has(m.id))];
    if (revision !== requestRevision.current) return;
    setResult({ key: requestKey, summary: aggregateFootprints(merged, { aiFilter, sinceMs }) });
    setLoading(false);
  }, [aiFilter, queryKey, windowDays]);

  useEffect(() => {
    void load();
    return () => { requestRevision.current += 1; };
  }, [load]);
  const handleRefresh = async () => { setRefreshing(true); await load(); setTimeout(() => setRefreshing(false), 400); };

  // 五七一〇批：空脚印可点「多聊聊」去聊天。带着足迹正在看的角色；全部角色不改 currentAiId。
  // 跳转零 fetch 零模型。加载中不给假路。汇账与近 7/30 天窗一字不改。
  const goChatForFootprint = () => {
    const st = useAppStore.getState();
    if (viewAiId && viewAiId !== ALL_ROLES_VIEW) st.setCurrentAiId(viewAiId);
    st.setPage('chat');
  };

  const roleName = useMemo(() => {
    const map = new Map(roles.map((r) => [r.id, r.name] as const));
    return (id: string) => map.get(id) || (id === 'companion' ? 'name' : id);
  }, [roles]);

  const stats = summary?.stats || [];

  return (
    <div className="h-full overflow-y-auto">
      <div className="px-5 pt-3 pb-8 space-y-5">
        <EditorialHeader
          kicker="Footprints"
          title="能力足迹"
          icon={<Footprints size={20} className="text-brown-light/45" strokeWidth={1.3} />}
          subtitle="TA主动用过的能力，一步一个脚印"
          focusValue={summary?.total ?? 0}
          focusLabel="times"
          controls={<>
            <RoleViewPicker pageKey="capability-footprint" />
            <button onClick={handleRefresh} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
          </>}
        />

        <StarlightConstellation
          items={(displayLoading ? [] : stats).map((stat, index) => ({
            id: stat.label,
            label: stat.label,
            value: stat.count,
            color: ['#c8a470', '#9a7bc0', '#6aa69a', '#bf8568', '#7a9db8'][index % 5],
            detail: stat.lastSample,
            details: [stat.lastSample, `${relativeTimeLabel(stat.lastTs)}真实执行过 · ${stat.count}次`],
          }))}
          center={displayLoading ? '…' : (summary?.total ?? 0)}
          centerSub={displayLoading ? '正在汇账' : `近${windowDays}天脚印`}
          accent="#c8a470"
          compact
          loading={displayLoading}
          ariaLabel="能力足迹的Fall星群概览"
        />

        <div className="flex items-center gap-2">
          {([7, 30] as const).map((d) => (
            <button key={d} onClick={() => setWindowDays(d)}
              className={`px-3 py-1.5 rounded-full text-[11px] border transition-all ${windowDays === d
                ? 'bg-brown text-cream border-brown'
                : 'bg-white/45 dark:bg-white/[0.06] text-brown-light/60 border-cream-dark/30 dark:border-accent/15'}`}>
              近{d}天
            </button>
          ))}
          {summary && summary.total > 0 && (
            <span className="ml-auto text-[10.5px] text-brown-light/45">{summary.kinds} 种能力 · {summary.activeDays} 天有动静</span>
          )}
        </div>

        <Expl label="这页在数什么">
          聊天里TA说"我记下了/写进日记了"，只有当那个动作<b>真的执行成功</b>（写进了记忆/日记/待办等板块）才会在这里留一个脚印——嘴上说说没做到的不算。
          这里只统计记录类动作（记住、日记、待办、牵挂这类），画图、出门这些不进账。{TRACES_SINCE_NOTE}
        </Expl>

        {displayLoading ? (
          <div className="py-16 flex items-center justify-center"><Loader2 size={22} className="animate-spin text-accent/50" /></div>
        ) : stats.length === 0 ? (
          <div className="text-center py-14 space-y-2">
            <div className="text-[10px] text-brown-light/40 tracking-[0.28em] uppercase font-display">No Footprints Yet</div>
            <p className="font-serif text-[13px] text-brown-light/40">这{windowDays}天{aiFilter ? '这位角色' : ''}还没留下能力脚印</p>
            <p className="text-[10.5px] text-brown-light/35 leading-relaxed max-w-[300px] mx-auto">
              <button type="button" onClick={goChatForFootprint} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">多聊聊</button>
              值得记的事——TA主动记下什么时，这里就会亮起来。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {stats.map((s) => {
              const Icon = LABEL_ICONS[s.label] || Zap;
              const names = s.roleIds.slice(0, 2).map(roleName).join('、');
              const extra = s.roleIds.length > 2 ? ' 等' : '';
              return (
                <article key={s.label} className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-3.5 flex items-start gap-3">
                  <span className="mt-0.5 w-8 h-8 rounded-xl bg-accent/8 dark:bg-accent/12 flex items-center justify-center shrink-0">
                    <Icon size={15} className="text-accent-dim dark:text-accent" strokeWidth={1.6} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="font-serif text-[13.5px] text-brown/90">{s.label}</span>
                      <span className="text-[11px] text-accent-dim dark:text-accent font-medium">{s.count} 次</span>
                      <span className="ml-auto text-[10px] text-brown-light/40 shrink-0">{relativeTimeLabel(s.lastTs)}</span>
                    </div>
                    {s.lastSample && (
                      <p className="mt-1 text-[11px] text-brown-light/55 leading-relaxed truncate">最近：「{s.lastSample}」</p>
                    )}
                    {!aiFilter && s.roleIds.length > 0 && (
                      <p className="mt-0.5 text-[9.5px] text-brown-light/35">{names}{extra}用过</p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
