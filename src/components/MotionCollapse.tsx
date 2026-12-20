import { useEffect, useRef, useState, type ReactNode } from 'react';

const EXIT_FALLBACK_MS = 340;

function motionIsReduced(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.documentElement.classList.contains('motion-off')) return true;
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** Lazy-mounting height transition: closed panels stay unmounted, while an open panel gets a real exit phase. */
export function MotionCollapse({ open, id, className = '', children }: {
  open: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const [present, setPresent] = useState(open);
  const [visible, setVisible] = useState(open);
  const frameRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);

    if (motionIsReduced()) {
      setPresent(open);
      setVisible(open);
      return;
    }

    if (open) {
      setPresent(true);
      setVisible(false);
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = requestAnimationFrame(() => setVisible(true));
      });
    } else {
      setVisible(false);
      timerRef.current = window.setTimeout(() => setPresent(false), EXIT_FALLBACK_MS);
    }

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [open]);

  if (!present) return null;
  return (
    <div
      id={id}
      className={`motion-collapse ${className}`}
      data-open={visible ? 'true' : 'false'}
      aria-hidden={!open}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === 'grid-template-rows' && !open) {
          setPresent(false);
        }
      }}
    >
      <div className="motion-collapse__inner">{children}</div>
    </div>
  );
}

/** Keeps a controlled overlay mounted long enough for its opacity/sheet exit transition to finish. */
export function useMotionPresence(open: boolean, exitMs = 240) {
  const [present, setPresent] = useState(open);
  const [visible, setVisible] = useState(open);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    if (motionIsReduced()) {
      setPresent(open);
      setVisible(open);
      return;
    }
    if (open) {
      setPresent(true);
      setVisible(false);
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = requestAnimationFrame(() => setVisible(true));
      });
      return () => { if (frameRef.current !== null) cancelAnimationFrame(frameRef.current); };
    }
    setVisible(false);
    const timer = window.setTimeout(() => setPresent(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [exitMs, open]);

  return { present, visible };
}
