// 二〇四〇批：全屏看图器的手势几何——纯函数零 DOM，契约测试直接测数字。
// 消费方：components/chat/ImageLightbox.tsx（手势期间逐帧调用，勿引入分配大户）。

export const LIGHTBOX_MIN_SCALE = 1;
export const LIGHTBOX_MAX_SCALE = 4;
export const LIGHTBOX_DOUBLE_TAP_SCALE = 2.5;
/** 悬浮球层 z=2147483000，看图层必须盖过它，否则球骑在图上。 */
export const LIGHTBOX_Z_INDEX = 2147483200;

export function clampLightboxScale(s: number): number {
  if (!Number.isFinite(s)) return LIGHTBOX_MIN_SCALE;
  return Math.min(LIGHTBOX_MAX_SCALE, Math.max(LIGHTBOX_MIN_SCALE, s));
}

/** 双击缩放：已放大（哪怕一点点）→ 回 1 倍复位；未放大 → 进 2.5 倍。 */
export function nextDoubleTapScale(current: number): number {
  return current > 1.01 ? LIGHTBOX_MIN_SCALE : LIGHTBOX_DOUBLE_TAP_SCALE;
}

/** 平移限位：1 倍时钉死原位（回 0），放大后最多把多出来的半边拖进画面。 */
export function clampLightboxPan(offset: number, scale: number, viewportSize: number): number {
  const limit = Math.max(0, (scale - 1) * viewportSize * 0.5);
  if (!Number.isFinite(offset)) return 0;
  return Math.min(limit, Math.max(-limit, offset));
}

/** 双击判定：两次落点 300ms 内且相距 <24px。 */
export function isLightboxDoubleTap(
  lastTapAt: number, lastX: number, lastY: number,
  now: number, x: number, y: number,
): boolean {
  const dx = x - lastX;
  const dy = y - lastY;
  return now - lastTapAt < 300 && dx * dx + dy * dy < 24 * 24;
}

// ── 二一九〇批：多图导航 ─────────────────────────────────────────────────────

/** 横滑翻页判定：只认未放大态、横向位移 >60px 且横向明显强于纵向（1.5 倍），防误吞纵划与斜划。 */
export function isLightboxSwipe(dx: number, dy: number, scale: number): boolean {
  if (scale > 1.01) return false; // 放大态手势归平移，翻页不抢
  return Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5;
}

/** 翻页目标序号：钳制不回绕（最后一张再划停在原地，符合手机相册直觉）。 */
export function nextLightboxIndex(current: number, dir: 1 | -1, count: number): number {
  if (!Number.isInteger(current) || count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, current + dir));
}
