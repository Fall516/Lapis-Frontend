import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Loader2, RotateCcw } from 'lucide-react';
import { useChatStore } from '../../stores/chatStore';
import { useManualWindowTask } from '../../utils/manualWindowTask';
import { useFloatingTaskOffset } from '../../utils/useFloatingTaskOffset';
import {
  liveFlowNoticeTopClass,
  nextLiveFlowTickMs,
  pruneExpiredFlowNotices,
  type LiveFlowNotice,
} from '../../utils/liveFlowStatus';

// ── 〇九一一批·回合流程提示卡 ────────────────────────────────────────────
// 视觉语言与 ManualWindowTaskNotice 同一套半透明磨砂玻璃卡（rounded-2xl +
// backdrop-blur-xl + 白/黑玻璃底色 + 同款投影与内边距），不另起低调小字样式。
// 全局顶浮、pointer-events-none：不拦截任何点击，不遮挡输入与发送。
// 内容完全来自 chatStore 的 liveFlow（换窗/整理记忆阶段）：
// 零网络、零轮询；节拍按需启停（nextLiveFlowTickMs）——没有可显示的内容时
// 不设任何计时器，全部消失即停表，出现时恢复。重复状态返回相同对象 → 不闪屏。
// 回合静默(还在生成)不在这里重复：输入框上方状态行(slot.statusText)是唯一呈现，
// 本卡只负责整理记忆/自动开新窗口的开始与结束提示。
// 与手动开窗卡同屏：订阅同一 useManualWindowTask，手动卡可见时本卡下移堆叠、z 更低，
// 两张卡不互盖；手动卡消失后回到原位。

function pickVisibleNotice(liveFlow: Record<string, LiveFlowNotice>, now: number): LiveFlowNotice | null {
  const notices = Object.values(liveFlow).filter((item) => item.expiresAt <= 0 || now < item.expiresAt);
  const running = notices.filter((item) => item.phase === 'running').sort((a, b) => b.since - a.since)[0];
  if (running) return running;
  const finished = notices.filter((item) => item.phase !== 'running').sort((a, b) => b.since - a.since)[0];
  return finished ?? null;
}

export function LiveFlowNotice() {
  const liveFlow = useChatStore((state) => state.liveFlow);
  const manualTask = useManualWindowTask();
  const taskOffset = useFloatingTaskOffset(Object.keys(liveFlow).length > 0
    ? '[data-manual-window-task-notice],[data-manual-compact-task-notice],[data-backup-task-notice]' : '');
  const manualVisible = manualTask.phase !== 'idle';
  const [tick, setTick] = useState(0);

  // 回前台立即重算：后台计时器常被系统冻结，不能等下一拍。
  useEffect(() => {
    const refresh = () => setTick((n) => (n + 1) % 1_000_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);

  const now = Date.now();
  const pruned = useMemo(() => pruneExpiredFlowNotices(liveFlow, now), [liveFlow, now]);
  useEffect(() => {
    if (pruned !== liveFlow) useChatStore.setState({ liveFlow: pruned });
  }, [pruned, liveFlow]);

  // 审计 P2：按需节拍——无可见提示 → null → 不设计时器；到期精确唤醒，全部消失即停表。
  const tickDelay = useMemo(() => nextLiveFlowTickMs(pruned, now), [pruned, now]);
  useEffect(() => {
    if (tickDelay === null) return;
    const timer = window.setTimeout(() => setTick((n) => (n + 1) % 1_000_000), tickDelay);
    return () => window.clearTimeout(timer);
  }, [tickDelay, tick]);

  const notice = useMemo(() => pickVisibleNotice(pruned, now), [pruned, now]);
  if (!notice) return null;

  const running = notice.phase === 'running';
  const failed = notice.phase === 'failed';
  const cancelled = notice.phase === 'cancelled';
  const done = notice.phase === 'done';
  const fallback = notice.phase === 'fallback';
  const text = notice.text;
  const detail = notice.detail;
  const topClass = liveFlowNoticeTopClass(manualVisible);

  return createPortal(
    <div
      className={`pointer-events-auto fixed left-3 right-3 ${topClass} z-[2147482990] mx-auto max-w-sm h-[96px] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in`}
      style={{ top: `calc(env(safe-area-inset-top,0px) + 3.4rem + ${taskOffset}px)` }}
      role="status"
      aria-live="polite"
      data-live-flow-notice
      data-top-notice-glass
    >
      <div className="flex items-start gap-2.5">
        <div className={`mt-0.5 shrink-0 ${failed ? 'text-rose-warm' : cancelled ? 'text-brown-light/60' : running ? 'text-accent' : 'text-mint'}`}>
          {running ? <Loader2 size={17} className="animate-spin" /> : failed ? <AlertTriangle size={17} /> : cancelled ? <RotateCcw size={16} /> : <Check size={17} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9]">{text}</div>
            {!running && (
              <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] ${failed ? 'bg-rose-warm/12 text-rose-warm' : cancelled ? 'bg-brown-light/12 text-brown-light/60' : 'bg-mint/15 text-mint-dark'}`}>
                {failed ? '未完成' : cancelled ? '已取消' : done ? '已生效' : fallback ? '已沿用' : '已就绪'}
              </span>
            )}
          </div>
          {detail ? <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/70 break-words">{detail}</div> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
