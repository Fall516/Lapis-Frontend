import { useEffect, useRef } from 'react';
import { OverlayCloseButton } from '../OverlayCloseButton';

export function ManualCompactConfirmDialog({ roleName, resumeOriginal, onCancel, onConfirm }: {
  roleName: string;
  resumeOriginal?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmed = useRef(false);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCancel(); }
      if (event.key !== 'Tab') return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
      if (!buttons?.length) return;
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, [onCancel]);
  if (resumeOriginal) return <div ref={dialogRef} role="dialog" aria-modal="false" aria-labelledby="manual-compact-title"
    aria-describedby="manual-compact-detail" data-compact-recovery-confirm data-top-notice-glass
    style={{ top: 'calc(env(safe-area-inset-top,0px) + 3.4rem)' }}
    className="pointer-events-auto fixed left-3 right-3 z-[2147482999] mx-auto max-w-sm h-[96px] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in">
    <div id="manual-compact-title" className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9]">继续原消息？</div>
    <div id="manual-compact-detail" className="mt-1 text-[10.5px] text-brown-light/70">需要时先完成整理，会正常消耗额度，聊天和记忆保留。</div>
    <div className="mt-1 flex items-center gap-4 text-[10.5px]">
      <button ref={cancelRef} type="button" onClick={onCancel} className="text-brown-light/70">取消</button>
      <button type="button" onClick={() => { if (confirmed.current) return; confirmed.current = true; onConfirm(); }} className="text-accent">确认继续</button>
    </div>
  </div>;
  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center pgy-overlay" onClick={onCancel}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="manual-compact-title"
        aria-describedby="manual-compact-detail" onClick={(event) => event.stopPropagation()}
        className="relative mx-8 w-full max-w-xs p-5 pt-14 space-y-4 modal-sheet backdrop-blur-xl rounded-2xl border modal-line">
        <OverlayCloseButton onClose={onCancel} label="关闭手动压缩确认" />
        <h2 id="manual-compact-title" className="text-sm font-medium text-brown text-center break-words">要压缩「{roleName}」的当前窗口吗？</h2>
        <p id="manual-compact-detail" className="text-[12px] text-brown-light/70 leading-relaxed">
          {resumeOriginal ? '先核对原请求；需要时复用交接稿完成整理，然后继续原消息。会正常消耗额度，聊天和记忆保留。'
            : '保留原窗口、聊天记录和记忆，不修改自动压缩设置。本次整理会调用角色模型并消耗额度。如果上次整理中断，将先核对原回执，复用可确认的交接稿。'}
        </p>
        <div className="flex gap-3">
          <button ref={cancelRef} type="button" onClick={onCancel}
            className="flex-1 py-2 rounded-xl bg-cream-dark/40 text-brown text-sm">取消</button>
          <button type="button" onClick={() => { if (confirmed.current) return; confirmed.current = true; onConfirm(); }}
            className="flex-1 py-2 rounded-xl bg-accent text-white text-sm">{resumeOriginal ? '确认继续' : '确认压缩'}</button>
        </div>
      </div>
    </div>
  );
}
