import { CheckCircle2, ChevronDown, CircleAlert, Loader2, Pause, Route, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type RoleActivityProgress, useActivityStore } from '../../stores/activityStore';

const terminal = (state: RoleActivityProgress['state']): boolean => ['completed', 'failed', 'interrupted'].includes(state);

function ActivityIcon({ state }: { state: RoleActivityProgress['state'] }) {
  if (state === 'completed') return <CheckCircle2 size={14} className="text-emerald-700/70 dark:text-emerald-300/75" aria-hidden="true" />;
  if (state === 'failed' || state === 'interrupted') return <CircleAlert size={14} className="text-amber-700/70 dark:text-amber-300/75" aria-hidden="true" />;
  if (state === 'waiting') return <Pause size={14} className="text-brown-light/60" aria-hidden="true" />;
  return <Loader2 size={14} className="animate-spin text-accent/75" aria-hidden="true" />;
}

export function RoleActivityTimelineCard({ activity, dock = false, detailsOpen = false }: { activity: RoleActivityProgress; dock?: boolean; detailsOpen?: boolean }) {
  const stop = useActivityStore((state) => state.stop);
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState('');
  const currentCard = useRef({ id: activity.id, startedAt: activity.startedAt });
  const stopSequence = useRef(0);
  currentCard.current = { id: activity.id, startedAt: activity.startedAt };
  const isTerminal = terminal(activity.state);
  // 小红书的步骤就是用户要核对的结果；结束后仍展开最近三步，其他活动继续收成一行。
  const keepXhsStepsVisible = activity.kind === 'xhs';
  const [expanded, setExpanded] = useState(dock ? detailsOpen : !isTerminal || keepXhsStepsVisible);
  const hasKnownTotal = typeof activity.total === 'number' && activity.total > 0;
  const ratio = hasKnownTotal ? Math.max(0, Math.min(100, ((activity.step || 0) / activity.total!) * 100)) : 0;
  const count = typeof activity.step === 'number'
    ? hasKnownTotal ? `第 ${Math.min(activity.step, activity.total!)} / ${activity.total} 步` : `已完成 ${activity.step} 步`
    : '';
  const mcpActivity = activity.kind.startsWith('world-');

  // 完成/失败/手动结束时自动收成一行，但不删除；用户随时点标题重新展开查看真实步骤。
  useEffect(() => { setExpanded(dock ? false : !isTerminal); }, [dock, isTerminal, activity.id, activity.startedAt]);
  useEffect(() => { stopSequence.current++; setStopping(false); setStopError(''); }, [activity.id, activity.startedAt]);
  // 小红书终态卡保留最近步骤，方便核对实际动作；其他活动沿用上面的收起规则。
  useEffect(() => {
    if (dock) setExpanded(false);
    else setExpanded(!isTerminal || keepXhsStepsVisible);
  }, [dock, isTerminal, keepXhsStepsVisible, activity.id, activity.startedAt]);
  useEffect(() => { if (dock && detailsOpen) setExpanded(true); }, [dock, detailsOpen, isTerminal, activity.id, activity.startedAt]);
  const onStop = () => {
    const id = activity.id, startedAt = activity.startedAt;
    if (currentCard.current.id !== id || currentCard.current.startedAt !== startedAt) return;
    const sequence = ++stopSequence.current;
    const isCurrent = () => currentCard.current.id === id && currentCard.current.startedAt === startedAt && stopSequence.current === sequence;
    setStopping(true); setStopError('');
    void stop(id, startedAt).catch((error: unknown) => {
      if (isCurrent()) setStopError(error instanceof Error ? error.message : '停止尚未确认，请刷新当前活动后重试。');
    }).finally(() => { if (isCurrent()) setStopping(false); });
  };

  return (
    <div className={dock ? 'role-activity-dock-row' : 'msg-row bubble-frost-visible mx-auto w-full max-w-2xl px-1 animate-fade-in'}>
      <div className="role-activity-card thinking-glass overflow-hidden rounded-2xl border border-white/25 px-3.5 py-3 shadow-sm" role="status" aria-live="polite" aria-label={`${activity.title}：${activity.stage}`}>
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/30 dark:bg-white/5"><ActivityIcon state={activity.state} /></div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3">
              {isTerminal || dock ? (
                <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}
                  className="role-activity-title flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-medium text-brown/75 dark:text-cream/90">
                  <Route size={11} className="shrink-0 opacity-55" aria-hidden="true" />
                  {mcpActivity ? <span className="role-activity-mcp shrink-0 rounded-md border border-accent/15 bg-accent/[0.06] px-1 py-px text-[8px] font-semibold tracking-wide text-accent/70">MCP</span> : null}
                  <span className="truncate">{activity.title}</span>
                  <ChevronDown size={11} className={`shrink-0 opacity-50 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
              ) : (
                <div className="role-activity-title flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-brown/75 dark:text-cream/90">
                  <Route size={11} className="shrink-0 opacity-55" aria-hidden="true" />
                  {mcpActivity ? <span className="role-activity-mcp shrink-0 rounded-md border border-accent/15 bg-accent/[0.06] px-1 py-px text-[8px] font-semibold tracking-wide text-accent/70">MCP</span> : null}
                  <span className="truncate">{activity.title}</span>
                </div>
              )}
              <div className="flex shrink-0 items-center gap-2">
                {count ? <span className="role-activity-count text-[9px] tabular-nums text-brown-light/50">{count}</span> : null}
                {isTerminal ? (
                  <span className="role-activity-state rounded-full bg-brown/5 px-2 py-0.5 text-[9px] text-brown-light/55 dark:bg-white/10">{activity.state === 'completed' ? '已完成' : activity.state === 'failed' ? '未完成' : '已结束'}</span>
                ) : (
                  <button type="button" disabled={stopping} onClick={onStop} className="role-activity-stop inline-flex items-center gap-1 rounded-full border border-brown/10 bg-white/25 px-2 py-1 text-[9px] text-brown-light/65 transition-colors hover:bg-white/45 disabled:opacity-45 dark:border-white/15 dark:bg-white/10" aria-label={`结束${activity.title}`}>
                    {stopping ? <Loader2 size={9} className="animate-spin" /> : <Square size={8} fill="currentColor" />}结束
                  </button>
                )}
              </div>
            </div>
            {stopError ? <p role="alert" className="mt-1 text-[11px] text-red-700 dark:text-red-300">{stopError}</p> : null}
            {expanded ? (
              <>
                <div className="role-activity-stage mt-1 text-[12px] leading-relaxed text-brown/80 dark:text-cream/95">{activity.stage}</div>
                {activity.detail ? <div className="role-activity-detail mt-0.5 text-[10.5px] leading-relaxed text-brown-light/60">{activity.detail}</div> : null}
                {!isTerminal ? (
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-brown/8 dark:bg-white/8" aria-hidden="true">
                    {hasKnownTotal ? <div className="h-full rounded-full bg-accent/55 transition-[width] duration-500" style={{ width: `${ratio}%` }} /> : <div className={`h-full w-2/5 rounded-full bg-accent/45 ${activity.state === 'waiting' ? 'opacity-45' : 'animate-pulse'}`} />}
                  </div>
                ) : null}
                {activity.recent.length ? <div className="role-activity-recent mt-2 space-y-0.5 border-t border-brown/5 pt-1.5 text-[9.5px] leading-relaxed text-brown-light/50 dark:border-white/15">{activity.recent.slice(-3).map((item) => <div key={item} className="break-words">{isTerminal ? '做了' : '刚完成'} · {item}</div>)}</div> : null}
              </>
            ) : (
              <div className="role-activity-stage mt-1 truncate text-[10.5px] text-brown-light/50">{activity.stage} · 点开查看</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
