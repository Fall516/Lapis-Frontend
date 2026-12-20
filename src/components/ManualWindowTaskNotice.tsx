import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import { dismissManualWindowTask, retryManualWindowRelease, useManualWindowTask } from '../utils/manualWindowTask';

export function ManualWindowTaskNotice() {
  const task = useManualWindowTask();
  if (task.phase === 'idle') return null;
  const running = task.phase === 'running';
  const failed = task.phase === 'failed';

  return (
    <div
      className="pointer-events-auto fixed left-3 right-3 top-[calc(env(safe-area-inset-top,0px)+3.4rem)] z-[2147483000] mx-auto max-w-sm h-[96px] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in"
      role="status"
      aria-live="polite"
      data-manual-window-task-notice
      data-top-notice-glass
    >
      <div className="flex items-start gap-2.5">
        <div className={`mt-0.5 shrink-0 ${failed ? 'text-rose-warm' : running ? 'text-accent' : 'text-mint'}`}>
          {running ? <Loader2 size={17} className="animate-spin" /> : failed ? <AlertTriangle size={17} /> : <Check size={17} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9]">{task.title}</div>
            {!running && <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] ${failed ? 'bg-rose-warm/12 text-rose-warm' : 'bg-mint/15 text-mint-dark'}`}>{failed ? '未更换' : '已生效'}</span>}
          </div>
          <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/70 break-words">{task.detail}</div>
          {task.releasePending && <button type="button" disabled={task.retryingRelease}
            onClick={() => void retryManualWindowRelease()}
            className="mt-2 text-[11px] text-brown underline underline-offset-2 disabled:opacity-50">
            {task.retryingRelease ? '正在确认…' : '重试确认'}
          </button>}
        </div>
        {!running && (
          <button onClick={dismissManualWindowTask} className="-mr-1 -mt-1 p-1.5 text-brown-light/40" aria-label="关闭开窗通知">
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
