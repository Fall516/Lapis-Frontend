import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, Loader2, MessageSquarePlus, RefreshCw, Send, X } from 'lucide-react';
import { recoverOriginalDeferredRequest } from '../../stores/chatStore';
import { registerInlineCompactOwner, useManualCompactTask, readManualCompactTaskGeneration } from '../../utils/manualCompactTask';
import { roleCompactRecoveryAction } from '../../../shared/roleCompactDeferred.mjs';

export function CompactRecoveryStatus({ viewKey, requestId, reason, scope, ordinaryDispatchStarted, confirming, onCompact, onOpenWindow, onCancel }: {
  viewKey: string; requestId: string; reason: string; scope: string;
  ordinaryDispatchStarted: boolean;
  confirming?: boolean;
  onCompact?: (tryOriginal: () => Promise<boolean>) => void; onOpenWindow?: () => void; onCancel: () => void;
}) {
  const task = useManualCompactTask();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const accepted = useRef(false);
  const ownedGeneration = useRef<number | null>(null);
  const identity = JSON.stringify([viewKey, requestId, scope]);
  const lifetime = useRef({ identity, generation: 0, active: true });
  if (lifetime.current.identity !== identity) {
    lifetime.current = { identity, generation: lifetime.current.generation + 1, active: true };
    accepted.current = false;
    ownedGeneration.current = null;
  }
  const version = lifetime.current;
  const valid = () => lifetime.current === version && version.active;
  useEffect(() => {
    version.active = true;
    accepted.current = false; ownedGeneration.current = null; setBusy(false); setFailed(false);
    const release = registerInlineCompactOwner(requestId, scope);
    return () => { version.active = false; accepted.current = false; release(); };
  }, [requestId, scope, viewKey]);
  const running = task.scope === scope && task.phase === 'running';
  const completed = task.scope === scope && task.phase === 'done' && task.generation === ownedGeneration.current;
  useEffect(() => {
    if (!completed || !accepted.current) return;
    accepted.current = false;
    setBusy(true);
    void recoverOriginalDeferredRequest(viewKey).then(ok => { if (valid()) setFailed(!ok); })
      .finally(() => { if (valid()) setBusy(false); });
  }, [completed, requestId, viewKey]);
  const canRecover = ordinaryDispatchStarted === false && roleCompactRecoveryAction(reason, ordinaryDispatchStarted) !== 'inspect-original';
  const needsCompact = reason === 'paid-compact-opportunity-consumed' && (!completed || failed);
  const status = running ? '正在整理，完成后继续回复' : busy ? '正在核对原消息'
    : failed ? '暂未恢复，原消息已保留' : needsCompact ? '整理中断，原消息已保留' : '原消息已保留';
  const continueOriginal = async () => {
    if (busy || running || !canRecover) return;
    setFailed(false);
    if (needsCompact && onCompact) {
      onCompact(async () => {
        if (!valid()) return true;
        setBusy(true);
        try {
          const resumed = await recoverOriginalDeferredRequest(viewKey);
          if (!valid()) return true;
          accepted.current = !resumed;
          if (!resumed) ownedGeneration.current = readManualCompactTaskGeneration() + 1;
          return resumed;
        } finally { if (valid()) setBusy(false); }
      }); return;
    }
    if (!window.confirm('将继续这一条保留的原消息，正常消耗额度。确认继续？')) return;
    setBusy(true);
    try { const ok = await recoverOriginalDeferredRequest(viewKey); if (valid()) setFailed(!ok); }
    finally { if (valid()) setBusy(false); }
  };
  if (confirming) return null;
  return createPortal(<div data-compact-recovery-status data-top-notice-glass role="status" aria-live="polite"
    style={{ top: 'calc(env(safe-area-inset-top,0px) + 3.4rem)' }}
    className="pointer-events-auto fixed left-3 right-3 z-[2147482999] mx-auto max-w-sm h-[96px] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in">
    <div className="flex min-h-[66px] flex-col">
    <div className="flex items-start gap-2.5">
    {running || busy ? <Loader2 size={17} className="mt-0.5 shrink-0 animate-spin text-accent" /> : <CircleAlert size={17} className="mt-0.5 shrink-0 text-brown-light/70" />}
    <div className="min-w-0 flex-1">
      <div className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9] break-words">{status}</div>
      {reason === 'delivery-proof-owner-changed' && <div className="mt-1 text-[10.5px] text-brown-light dark:text-[#c9bfae] break-words">设置或会话有变化，核对后继续，无需重发。</div>}
    </div>
    <button type="button" title="取消原请求" aria-label="取消原请求" onClick={() => { version.active = false; accepted.current = false; onCancel(); }}
      className="-mr-1 -mt-1 shrink-0 p-1.5 text-brown-light/50"><X size={14} /></button>
    </div>
    {canRecover && <div className="mt-auto flex justify-end gap-3">
      {needsCompact && onOpenWindow && <button type="button" disabled={busy || running} onClick={onOpenWindow}
        title="开新窗口" aria-label="开新窗口"
        className="inline-flex h-8 items-center gap-1 text-[10.5px] text-brown-light dark:text-[#c9bfae] disabled:opacity-50">
        <MessageSquarePlus size={15} /><span>开新窗口</span>
      </button>}
      <button type="button" disabled={busy || running} onClick={() => void continueOriginal()}
        title={needsCompact ? '继续整理并回复原消息' : '继续原消息'} aria-label={needsCompact ? '继续整理并回复原消息' : '继续原消息'}
        className="inline-flex h-8 items-center gap-1 text-[10.5px] text-accent disabled:opacity-50">
        {needsCompact ? <RefreshCw size={15} /> : <Send size={15} />}<span>{needsCompact ? '重试压缩' : '继续'}</span>
      </button>
    </div>}
    </div>
  </div>, document.body);
}
