import { createPortal } from 'react-dom';

/**
 * Shared short feedback toast. It is mounted at the document root so page
 * scroll/clip containers and the on-screen keyboard cannot push it below the
 * composer or hide it. Callers own the state and persistence of the action.
 */
export function TopToast({ message, visible = true, variant }: { message: string; visible?: boolean; variant?: 'message-action' }) {
  if (!visible || !message || typeof document === 'undefined') return null;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className={`pgy-top-toast fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)+3.5rem)] z-[180] min-w-[8.5rem] max-w-[min(88vw,28rem)] -translate-x-1/2 px-4 py-2 rounded-2xl bg-black/70 text-white text-center text-[12px] leading-snug backdrop-blur-sm pointer-events-none${variant === 'message-action' ? ' pgy-top-toast--message-action' : ''}`}
    >
      {variant === 'message-action'
        ? <span className="message-action-toast-content" tabIndex={0}>{message}</span>
        : message}
    </div>,
    document.body,
  );
}
