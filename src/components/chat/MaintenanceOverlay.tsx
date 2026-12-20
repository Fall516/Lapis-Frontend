import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, HelpCircle, Loader2, X } from 'lucide-react';
import { useChatStore } from '../../stores/chatStore';
import { useAppStore } from '../../stores/appStore';
import { useManualCompactTask, dismissManualCompactTask, compactHoldHandledInline } from '../../utils/manualCompactTask';
import { useManualWindowTask, dismissManualWindowTask } from '../../utils/manualWindowTask';
import { pruneExpiredFlowNotices } from '../../utils/liveFlowStatus';
import { maintenanceTextSafe, pickMaintenanceOverlay } from '../../utils/maintenanceOverlayStatus';
import { TOP_NOTICE_TOP } from '../overlaySpec';

// ── 一〇〇六批·维护进度统一弹窗(用户点名)─────────────────────────────────────
// 用户原话:不管自动压缩、手动压缩、自动换窗还是手动换窗,都必须弹一个半透明磨砂模糊玻璃
// 弹窗告诉他正在干什么,不然只看到报错,不知道发生了什么。本组件聚合四路现成状态
// (手动压缩任务/手动开窗任务/自动流程提示/包袱满卡住等待),选一条上屏;纯展示:
// pointer-events-none 的遮罩不拦截任何点击,页面照常可用;terminal 阶段给"知道了"。
// 视觉语言与 ManualCompactConfirmDialog 同一套磨砂玻璃(backdrop-blur-xl + modal-sheet)。
// 不重复小额度的文字,不出现 额度/限流/配额 等词(沿用流程提示红线)。

const DONE_AUTO_HIDE_MS = 8_000;

export function MaintenanceOverlay() {
  const compactTask = useManualCompactTask();
  const windowTask = useManualWindowTask();
  const liveFlow = useChatStore((state) => state.liveFlow);
  const holdSlot = useChatStore((state) => {
    const slots = Object.values(state.streams);
    return slots.find((slot) => slot?.compactDeferred) || null;
  });
  const [dismissedKey, setDismissedKey] = useState('');
  const [, setTick] = useState(0); // 只用 setter 强制重算(回前台/聚焦),值本身不参与渲染

  const roleName = useAppStore((state) => {
    if (!holdSlot?.aiId) return '';
    return state.roles.find((role) => role.id === holdSlot.aiId)?.name || '';
  });

  const now = Date.now();
  const pruned = useMemo(() => pruneExpiredFlowNotices(liveFlow, now), [liveFlow, now]);

  // 回前台立即重算(后台计时器常被冻结),与 LiveFlowNotice 同口径。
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

  const holds = useMemo(() => (holdSlot
    ? [{ key: String(holdSlot.requestId || holdSlot.aiId || 'hold'), roleName, since: holdSlot.updatedAt || now,
      reason: holdSlot.compactDeferred?.reason, ordinaryDispatchStarted: holdSlot.compactDeferred?.ordinaryDispatchStarted }]
    : []), [holdSlot, roleName, now]);

  const view = useMemo(() => pickMaintenanceOverlay({
    compactTask, windowTask, liveFlow: pruned, holds, now,
  }), [compactTask, windowTask, pruned, holds, now]);

  // 视图切换(新状态)时清掉上一次的"知道了";同状态内保持隐藏。
  useEffect(() => { setDismissedKey(''); }, [view?.stackKey]);

  // done 态自动收起;failed/unknown/running 不自动收(需要用户看到)。
  // 依赖只取稳定字段(stackKey/tone/source),不依赖 view 对象本身——否则聊天流期间
  // 每次渲染都会重置计时器,done 卡片可能一直不消失。
  const autoHideTone = view?.tone;
  const autoHideSource = view?.source;
  const autoHideStackKey = view?.stackKey;
  useEffect(() => {
    if (autoHideTone !== 'done') return;
    const timer = setTimeout(() => {
      if (autoHideSource === 'manual-compact') dismissManualCompactTask();
      else if (autoHideSource === 'manual-window') dismissManualWindowTask();
      else setDismissedKey(autoHideStackKey || '');
    }, DONE_AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [autoHideTone, autoHideSource, autoHideStackKey]);

  if (!view || view.stackKey === dismissedKey) return null;
  if (view.source === 'hold' && compactHoldHandledInline(String(holdSlot?.requestId || ''))) return null;
  if (!maintenanceTextSafe(view.title) || !maintenanceTextSafe(view.detail)) return null;
  // Existing task notices already render manual and automatic progress.
  if (view.source !== 'hold') return null;

  const running = view.tone === 'running';
  const failed = view.tone === 'failed';
  const unknown = view.tone === 'unknown';
  const dismiss = () => {
    if (view.source === 'manual-compact') dismissManualCompactTask();
    else if (view.source === 'manual-window') dismissManualWindowTask();
    else setDismissedKey(view.stackKey);
  };

  return createPortal(
    <>
      {/* 一〇一七批·B3：聊天页顶部悬挂提示=规格②，不模糊、也不变暗背景（原 15% 黑色轻遮罩已撤，
          用户点名「压缩失败弹窗」背景变暗是反例）；基线与其它顶部卡同为安全区下 3.4rem。 */}
      <div role="status" aria-live="polite" data-maintenance-overlay
        className="pointer-events-none fixed left-3 right-3 z-[81] flex justify-center"
        style={{ top: TOP_NOTICE_TOP }}>
        <div data-top-notice-glass className="w-full max-w-sm h-[96px] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in pointer-events-auto">
          <div className="flex items-start gap-2.5">
            <div className={`mt-0.5 shrink-0 ${failed ? 'text-rose-warm' : unknown ? 'text-brown-light/70' : running ? 'text-accent' : 'text-mint'}`}>
              {view.source === 'hold' ? <HelpCircle size={17} /> : running ? <Loader2 size={17} className="animate-spin" />
                : view.tone === 'done' ? <Check size={17} />
                : failed ? <AlertTriangle size={17} /> : <HelpCircle size={17} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <div className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9] break-words">{view.title}</div>
                {!running && (
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${failed ? 'bg-rose-warm/12 text-rose-warm' : unknown ? 'bg-brown-light/12 text-brown-light/70' : 'bg-mint/15 text-mint-dark'}`}>
                    {failed ? '未完成' : unknown ? '结果未确认' : '已完成'}
                  </span>
                )}
              </div>
              {view.detail ? <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/70 break-words">{view.detail}</div> : null}
            </div>
            {(!running || view.source === 'hold') && (
              <button type="button" onClick={dismiss} title="知道了,收起这条提示"
                aria-label="知道了" className="-mr-1 -mt-1 shrink-0 p-1.5 rounded-full text-brown-light/50 transition-colors hover:bg-white/25 hover:text-brown-light/80">
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
