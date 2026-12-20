import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  LIGHTBOX_Z_INDEX,
  clampLightboxPan,
  clampLightboxScale,
  isLightboxDoubleTap,
  isLightboxSwipe,
  nextDoubleTapScale,
  nextLightboxIndex,
} from '../../utils/lightboxGestures';

// 二〇四〇批：聊天图片全屏查看器。此前全仓没有任何大图查看器——气泡里的图
// （TA 生成的画、用户粘/选的截图）只有 max-200px 缩略图且点了没反应。
// 设计要点：
// - createPortal 到 body，z 层压过悬浮球 compact-nav-layer(2147483000)，看图时不被骑脸；
// - 双指捏合 1~4 倍 + 放大后单指平移（限位=只准把放大多出来的部分拖进来）+ 双击 1↔2.5 倍；
// - 关闭三路：未放大时轻点任意处 / 右上 ×（避安全区）/ 桌面 Esc。放大状态下轻点不关，防看图误触；
// - 手势期间 transform 直写 DOM（不走 setState），六十帧不重渲染；
// - 几何全部在 utils/lightboxGestures.ts 纯函数里，契约测试直接测数字。
// 二一九〇批：多图导航——一条消息最多 9 张图（二〇五批上限），此前看第二张要关掉重点。
// 未放大态横滑切上一张/下一张（横向>60px 且明显强于纵向才算，斜划纵划不吞）、
// 「n / N」序号角标（单图不显）、桌面 ←/→ 方向键；换图即复位缩放平移。钳制不回绕。

export function ImageLightbox({ images, initialIndex, onClose }: { images: string[]; initialIndex: number; onClose: () => void }) {
  const [idx, setIdx] = useState(() => Math.min(Math.max(0, initialIndex), images.length - 1));
  const imgRef = useRef<HTMLImageElement | null>(null);
  // 手势账本全走 ref：捏合/平移每一帧直写 style.transform，不触发 React 重渲染。
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // 每根手指的落点：位移判定用（快划≠轻点，哪怕未放大没有平移在跑也不许误关）。
  const downPos = useRef(new Map<number, { x: number; y: number }>());
  const view = useRef({ scale: 1, tx: 0, ty: 0 });
  const pinchBase = useRef<{ dist: number; scale: number; midX: number; midY: number; tx: number; ty: number } | null>(null);
  const panBase = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const lastTap = useRef({ at: 0, x: 0, y: 0 });
  const singleTapTimer = useRef<number | null>(null);
  const moved = useRef(false);

  const applyTransform = () => {
    const el = imgRef.current;
    if (!el) return;
    const v = view.current;
    el.style.transform = `translate3d(${v.tx}px, ${v.ty}px, 0) scale(${v.scale})`;
  };

  const setView = (scale: number, tx: number, ty: number) => {
    const s = clampLightboxScale(scale);
    view.current = {
      scale: s,
      tx: clampLightboxPan(tx, s, window.innerWidth),
      ty: clampLightboxPan(ty, s, window.innerHeight),
    };
    applyTransform();
  };

  // 翻页统一走这里：换图即把缩放/平移复位到整图（上一张的放大状态不带到下一张）。
  const goTo = (dir: 1 | -1) => {
    setIdx((cur) => {
      const next = nextLightboxIndex(cur, dir, images.length);
      if (next !== cur) setView(1, 0, 0);
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goTo(1);
      else if (e.key === 'ArrowLeft') goTo(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (singleTapTimer.current) window.clearTimeout(singleTapTimer.current);
    };
    // goTo 只依赖 images.length（prop 同次打开恒定），不必进依赖数组。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, images.length]);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downPos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      // 进入捏合：以当前两指距离与画面状态为基线。
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      pinchBase.current = {
        dist,
        scale: view.current.scale,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        tx: view.current.tx,
        ty: view.current.ty,
      };
      panBase.current = null;
      // 第二根手指落下=不是点按，撤销待判的单击关闭。
      if (singleTapTimer.current) { window.clearTimeout(singleTapTimer.current); singleTapTimer.current = null; }
    } else if (pts.length === 1 && view.current.scale > 1.01) {
      panBase.current = { x: e.clientX, y: e.clientY, tx: view.current.tx, ty: view.current.ty };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // 快划判定独立于平移/捏合：未放大的单指滑动也要被认出来，否则松手会被当轻点误关。
    const origin = downPos.current.get(e.pointerId);
    if (origin) {
      const odx = e.clientX - origin.x;
      const ody = e.clientY - origin.y;
      if (odx * odx + ody * ody > 100) moved.current = true;
    }
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && pinchBase.current) {
      const b = pinchBase.current;
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      setView(b.scale * (dist / b.dist), b.tx + (midX - b.midX), b.ty + (midY - b.midY));
      moved.current = true;
    } else if (pts.length === 1 && panBase.current) {
      const b = panBase.current;
      const dx = e.clientX - b.x;
      const dy = e.clientY - b.y;
      if (dx * dx + dy * dy > 9) moved.current = true;
      setView(view.current.scale, b.tx + dx, b.ty + dy);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const origin = downPos.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    downPos.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchBase.current = null;
    if (pointers.current.size === 1) {
      // 双指抬一根：剩下那根从当前位置重新起算平移，防跳变。
      const rest = [...pointers.current.values()][0];
      panBase.current = { x: rest.x, y: rest.y, tx: view.current.tx, ty: view.current.ty };
      return;
    }
    panBase.current = null;
    if (moved.current) {
      // 二一九〇批：未放大态的横滑=翻页（多图时）。放大态位移归平移，这里直接不看。
      if (origin && images.length > 1) {
        const dx = e.clientX - origin.x;
        const dy = e.clientY - origin.y;
        if (isLightboxSwipe(dx, dy, view.current.scale)) goTo(dx < 0 ? 1 : -1);
      }
      return;
    }
    // 到这=一次干净的轻点。先判双击（缩放切换），单击延迟 280ms 等第二击。
    const now = Date.now();
    const t = lastTap.current;
    if (isLightboxDoubleTap(t.at, t.x, t.y, now, e.clientX, e.clientY)) {
      lastTap.current = { at: 0, x: 0, y: 0 };
      if (singleTapTimer.current) { window.clearTimeout(singleTapTimer.current); singleTapTimer.current = null; }
      const next = nextDoubleTapScale(view.current.scale);
      setView(next, 0, 0);
      return;
    }
    lastTap.current = { at: now, x: e.clientX, y: e.clientY };
    if (singleTapTimer.current) window.clearTimeout(singleTapTimer.current);
    singleTapTimer.current = window.setTimeout(() => {
      singleTapTimer.current = null;
      // 未放大→轻点即关；放大中→轻点不动作（防看图误触，关闭走双击复位后再点或 ×）。
      if (view.current.scale <= 1.01) onClose();
    }, 280);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="查看大图"
      className="fixed inset-0 flex items-center justify-center animate-[fade-in_.16s_ease-out] pgy-overlay"
      style={{ zIndex: LIGHTBOX_Z_INDEX, touchAction: 'none', overscrollBehavior: 'contain' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <img
        ref={imgRef}
        src={images[idx]}
        alt=""
        draggable={false}
        className="max-w-full max-h-full object-contain select-none will-change-transform"
        style={{ transform: 'translate3d(0,0,0) scale(1)' }}
      />
      {images.length > 1 && (
        <div
          aria-label={`第 ${idx + 1} 张，共 ${images.length} 张`}
          className="absolute left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-white/12 backdrop-blur-md text-white/80 text-[11px] font-medium tracking-wider select-none"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 14px)' }}
        >
          {idx + 1} / {images.length}
        </div>
      )}
      <button
        aria-label="关闭"
        onClick={onClose}
        className="absolute right-3 w-9 h-9 rounded-full bg-white/12 backdrop-blur-md text-white/85 flex items-center justify-center active:opacity-75 transition-opacity"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <X size={18} />
      </button>
    </div>,
    document.body,
  );
}
