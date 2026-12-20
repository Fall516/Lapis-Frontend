import { useEffect, useRef, useState } from 'react';

/**
 * 可复用「长按拖动排序」列表（一六九批按方案列表的手感重写，接口不变）。
 * - 长按 ~400ms 进入拖动（手机轻震一下）；期间上下移动，行实时让位，松手保存。
 * - 关键手感修复：拖动激活后在 document 上挂**非 passive** 的 touchmove 并 preventDefault——
 *   老版在行元素上事后设 touch-action，iOS 早已把手势判给页面滚动，拖起来一顿一顿的。
 * - 没长按就动（>8px 当滚动意图）/快速点：当普通点击处理，不拦 onClick，不影响滚动。
 * - 拖动松手后 350ms 内吞掉冒出来的 click，防止"拖完顺手把编辑器点开了"。
 * 用法：<DragList items={arr} keyOf={(x)=>x.id} onReorder={next=>save(next)} renderItem={(x,i,dragging)=>(<行/>)} />
 */
export function DragList<T>({ items, onReorder, keyOf, renderItem, className }: {
  items: T[];
  onReorder: (next: T[]) => void;
  keyOf: (item: T, index: number) => string;
  renderItem: (item: T, index: number, dragging: boolean) => React.ReactNode;
  className?: string;
}) {
  const [order, setOrder] = useState<T[] | null>(null); // 拖动中的临时顺序（实时让位预览）
  const [dragKey, setDragKey] = useState<string | null>(null);
  const listRef = useRef(items); listRef.current = items;
  const orderRef = useRef<T[] | null>(null);
  const ctl = useRef<{ key: string; timer: number | null; active: boolean; moved: boolean }>({ key: '', timer: null, active: false, moved: false });
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const startY = useRef(0);
  const suppressClick = useRef(false);

  const cancelTimer = () => { if (ctl.current.timer) { window.clearTimeout(ctl.current.timer); ctl.current.timer = null; } };
  const startPress = (key: string) => {
    cancelTimer();
    ctl.current.key = key;
    ctl.current.moved = false;
    ctl.current.timer = window.setTimeout(() => {
      ctl.current.timer = null;
      ctl.current.active = true;
      orderRef.current = [...listRef.current];
      setOrder(orderRef.current);
      setDragKey(key);
      try { navigator.vibrate?.(12); } catch { /* 不支持就算了 */ }
    }, 400);
  };
  const moveDrag = (clientY: number) => {
    if (!ctl.current.active || !orderRef.current) return;
    const cur = orderRef.current;
    const from = cur.findIndex((it, i) => keyOf(it, i) === ctl.current.key);
    if (from < 0) return;
    const moving = cur[from];
    const others = cur.filter((_, i) => i !== from);
    let to = others.length;
    for (let i = 0; i < others.length; i++) {
      const el = rowRefs.current[keyOf(others[i], i)];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) { to = i; break; }
    }
    const next = [...others.slice(0, to), moving, ...others.slice(to)];
    if (next.some((it, i) => it !== cur[i])) {
      orderRef.current = next;
      setOrder(next);
      ctl.current.moved = true;
    }
  };
  const endDrag = () => {
    cancelTimer();
    if (!ctl.current.active) return;
    ctl.current.active = false;
    setDragKey(null);
    const final = orderRef.current;
    orderRef.current = null;
    setOrder(null);
    if (ctl.current.moved && final) {
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 350);
      onReorder(final);
    }
  };
  // 拖动期间在 document 上接管移动：非 passive 才压得住页面滚动（iOS 关键）
  useEffect(() => {
    if (!dragKey) return;
    const tm = (e: TouchEvent) => { e.preventDefault(); moveDrag(e.touches[0]?.clientY ?? 0); };
    const end = () => endDrag();
    const mm = (e: MouseEvent) => moveDrag(e.clientY);
    document.addEventListener('touchmove', tm, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
    document.addEventListener('mousemove', mm);
    document.addEventListener('mouseup', end);
    return () => {
      document.removeEventListener('touchmove', tm);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
      document.removeEventListener('mousemove', mm);
      document.removeEventListener('mouseup', end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragKey]);

  const shown = order ?? items;
  return (
    <div className={className} onClickCapture={(e) => { if (suppressClick.current) { e.preventDefault(); e.stopPropagation(); } }}>
      {shown.map((it, i) => {
        const key = keyOf(it, i);
        const dragging = dragKey === key;
        return (
          <div
            key={key}
            ref={(el) => { rowRefs.current[key] = el; }}
            onTouchStart={(e) => { startY.current = e.touches[0]?.clientY ?? 0; startPress(key); }}
            onTouchMove={(e) => { if (!ctl.current.active && Math.abs((e.touches[0]?.clientY ?? 0) - startY.current) > 8) cancelTimer(); }}
            onTouchEnd={cancelTimer}
            onMouseDown={() => startPress(key)}
            onMouseUp={cancelTimer}
            className={`select-none transition-shadow ${dragging ? 'shadow-xl ring-1 ring-accent/50 scale-[1.015] relative z-10 rounded-2xl' : dragKey ? 'opacity-80' : ''}`}
          >
            {renderItem(it, i, dragging)}
          </div>
        );
      })}
    </div>
  );
}
