import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import { dismissManualCompactTask, useManualCompactTask } from '../utils/manualCompactTask';
import { useFloatingTaskOffset } from '../utils/useFloatingTaskOffset';

export function ManualCompactTaskNotice() {
  const task = useManualCompactTask();
  const offset = useFloatingTaskOffset(task.phase === 'idle' ? '' : '[data-manual-window-task-notice],[data-backup-task-notice]');
  if (task.phase === 'idle' || task.inline) return null;
  const running = task.phase === 'running';
  return <div role="status" aria-live="polite" data-manual-compact-task-notice data-top-notice-glass
    style={{ top: `calc(env(safe-area-inset-top,0px) + 3.4rem + ${offset}px)` }}
    className="pointer-events-auto fixed left-3 right-3 z-[2147482999] mx-auto max-w-sm h-[96px] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in">
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 shrink-0 text-accent">{running ? <Loader2 size={17} className="animate-spin" />
        : task.phase === 'done' ? <Check size={17} /> : <AlertTriangle size={17} />}</div>
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9]">{task.title}</div>
        <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/70 break-words">{task.detail}</div>
      </div>
      <button type="button" onClick={dismissManualCompactTask} title="收起压缩进度，不取消压缩"
        aria-label="收起压缩进度" className="-mr-1 -mt-1 p-1.5 text-brown-light/50"><X size={14} /></button>
    </div>
  </div>;
}
