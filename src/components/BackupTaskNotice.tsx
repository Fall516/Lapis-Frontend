import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Download, Loader2, RefreshCw, X } from 'lucide-react';
import {
  dismissBackupTask,
  cancelFullBackupExport,
  saveReadyBackup,
  useBackupTask,
} from '../utils/backupTask';
import { navigateWhenVisible } from '../utils/reloadRecovery';

export function BackupTaskNotice() {
  const task = useBackupTask();
  const [hidden, setHidden] = useState(false);

  // 进行中可收起；一旦从 running 变为 ready/done/failed，必须重新弹出结果。
  useEffect(() => { setHidden(false); }, [task.id, task.phase]);
  if (task.phase === 'idle' || hidden) return null;

  const running = task.phase === 'running';
  const ready = task.phase === 'ready';
  const failed = task.phase === 'failed';

  return (
    <div
      className="fixed z-[180] left-3 right-3 top-[calc(env(safe-area-inset-top,0px)+3.4rem)] mx-auto max-w-sm max-h-[50dvh] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in"
      role="status"
      aria-live="polite"
      data-backup-task-notice
      data-top-notice-glass
    >
      <div className="flex items-start gap-2.5">
        <div className={`mt-0.5 shrink-0 ${failed ? 'text-rose-warm' : ready ? 'text-gold' : running ? 'text-accent' : 'text-mint'}`}>
          {running ? <Loader2 size={17} className="animate-spin" /> : failed ? <AlertTriangle size={17} /> : ready ? <Download size={17} /> : <Check size={17} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9]">{task.title}</div>
          <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/65 break-words">{task.detail}</div>
          {task.summary && <div className="mt-1 text-[10px] leading-relaxed text-mint">{task.summary}</div>}
          {running && <div className="mt-1 text-[9.5px] text-brown-light/40">任务会在后台继续，可以切换页面或继续聊天。</div>}
          <div className="mt-2.5 flex items-center gap-2">
            {running && task.kind === 'full-export' && (
              <button
                onClick={cancelFullBackupExport}
                className="rounded-xl bg-cream-dark/20 dark:bg-white/[0.07] px-3 py-2 text-[10.5px] text-brown-light/60 active:scale-[0.98] transition-transform"
              >
                取消导出
              </button>
            )}
            {ready && (
              <button
                onClick={() => void saveReadyBackup()}
                className="flex-1 rounded-xl bg-accent px-3 py-2 text-[11px] font-medium text-white active:scale-[0.98] transition-transform"
              >
                一键保存
              </button>
            )}
            {task.phase === 'done' && task.needsReload && (
              <button
                onClick={() => { void navigateWhenVisible(); }}
                className="flex-1 rounded-xl bg-mint px-3 py-2 text-[11px] font-medium text-white flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
              >
                <RefreshCw size={12} /> 刷新生效
              </button>
            )}
            {!running && !ready && (
              <button
                onClick={dismissBackupTask}
                className="flex-1 rounded-xl bg-cream-dark/20 dark:bg-white/[0.07] px-3 py-2 text-[11px] text-brown-light/70 active:scale-[0.98] transition-transform"
              >
                知道了
              </button>
            )}
            {running && (
              <button
                onClick={() => setHidden(true)}
                className="rounded-xl bg-cream-dark/20 dark:bg-white/[0.07] px-3 py-2 text-[10.5px] text-brown-light/60 active:scale-[0.98] transition-transform"
              >
                收起
              </button>
            )}
          </div>
        </div>
        {!running && (
          <button onClick={dismissBackupTask} className="-mr-1 -mt-1 p-1.5 text-brown-light/35" aria-label="关闭备份通知">
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
