export interface CompactNavPosition {
  /** 0~1，屏幕可用横向范围里的相对位置 */
  x: number;
  /** 0~1，屏幕可用纵向范围里的相对位置 */
  y: number;
}

export interface CompactNavPixelPosition {
  x: number;
  y: number;
}

export interface CompactNavArcItemPosition extends CompactNavPixelPosition {
  angleDeg: number;
}

export interface CompactNavArcLayout {
  /** 半环朝向屏幕内部的中心角度；0=右、90=下 */
  centerAngleDeg: number;
  /** 五个入口的绝对屏幕坐标（左上角） */
  items: CompactNavArcItemPosition[];
  /** 辅助功能内环的基准坐标（中心点） */
  innerPoint: CompactNavPixelPosition;
}

export interface CompactNavAuxiliaryLayout {
  /** “其他 / 手机 / 漫游停止”等小球的绝对屏幕中心坐标 */
  items: CompactNavPixelPosition[];
  /** 相邻小球中心距；按钮直径32px之外再保留明确空隙 */
  spacing: number;
}

/**
 * 半环必须始终按用户的阅读方向显示“主页 → 漫游 → 聊天 → 空间 → 设置”。
 * 左/下展开时几何点的索引本来就是上→下/左→右；上/右展开时正好反过来。
 */
export function compactNavVisualOrderReversed(layout: Pick<CompactNavArcLayout, 'centerAngleDeg'>): boolean {
  return layout.centerAngleDeg > 0 && layout.centerAngleDeg <= 180;
}

export const COMPACT_NAV_BUTTON_SIZE = 56;
export const COMPACT_NAV_ARC_ITEM_SIZE = 56;
export const COMPACT_NAV_AUX_ITEM_SIZE = 32;
export const COMPACT_NAV_AUX_GAP = 16;
const COMPACT_NAV_AUX_STEP_DEG = 45;
const COMPACT_NAV_AUX_RADIUS = (COMPACT_NAV_AUX_ITEM_SIZE + COMPACT_NAV_AUX_GAP)
  / (2 * Math.sin(COMPACT_NAV_AUX_STEP_DEG * Math.PI / 360));

// The 56px wrapper stays fully on-screen. The visible 44px orb gets its final small
// rightward nudge only when docked on that side, instead of shrinking the hit target.
const EDGE_X = 0;
const EDGE_TOP = 12;
const EDGE_BOTTOM = 12;

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

const toRadians = (degrees: number): number => degrees * Math.PI / 180;

/* 七八四批（用户口述六连③）：iOS 26 主屏模式的系统状态区（约 safe-area-inset-top 高）
   物理上盖在布局视口最顶端、网页像素画不进——球或花瓣一旦滑进那一段就会被"顶部块"
   压住。所有纵向下限从固定 12px 改为 12px + 系统条实高；浏览器/桌面 inset=0，行为不变。 */
const sanitizeSafeTop = (safeTop: number): number =>
  Number.isFinite(safeTop) ? Math.max(0, Math.min(160, safeTop)) : 0;

/** 数值化读取 env(safe-area-inset-top)：无 DOM（测试/SSR）时返回 0。 */
export function readCompactNavSafeTop(): number {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 0;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;pointer-events:none;visibility:hidden;padding-top:env(safe-area-inset-top,0px)';
  document.documentElement.appendChild(probe);
  const value = parseFloat(window.getComputedStyle(probe).paddingTop);
  probe.remove();
  return sanitizeSafeTop(value);
}

export function compactNavBounds(width: number, height: number, _chatPage: boolean, safeTop = 0) {
  const topInset = sanitizeSafeTop(safeTop);
  const safeWidth = Math.max(COMPACT_NAV_BUTTON_SIZE + EDGE_X * 2, width);
  const safeHeight = Math.max(COMPACT_NAV_BUTTON_SIZE + EDGE_TOP + topInset + EDGE_BOTTOM, height);
  const minX = EDGE_X;
  const maxX = Math.max(minX, safeWidth - COMPACT_NAV_BUTTON_SIZE - EDGE_X);
  const minY = EDGE_TOP + topInset;
  // 聊天页本身不会挂出收纳导航，不能因为历史的“聊天预留”规则让漫游和其它页面凭空空出底部。
  const maxY = Math.max(minY, safeHeight - COMPACT_NAV_BUTTON_SIZE - EDGE_BOTTOM);
  return { minX, maxX, minY, maxY };
}

export function resolveCompactNavPosition(
  stored: CompactNavPosition | null | undefined,
  width: number,
  height: number,
  chatPage: boolean,
  safeTop = 0,
): CompactNavPixelPosition {
  const bounds = compactNavBounds(width, height, chatPage, safeTop);
  // 四〇八批：未拖过时默认在右侧中间偏上。旧用户有保存位置就完全尊重，不强搬。
  if (!stored) {
    return {
      x: bounds.maxX,
      y: bounds.minY + 0.28 * (bounds.maxY - bounds.minY),
    };
  }
  return {
    x: bounds.minX + clamp01(stored.x) * (bounds.maxX - bounds.minX),
    y: bounds.minY + clamp01(stored.y) * (bounds.maxY - bounds.minY),
  };
}

export function clampCompactNavPixels(
  point: CompactNavPixelPosition,
  width: number,
  height: number,
  chatPage: boolean,
  safeTop = 0,
): CompactNavPixelPosition {
  const bounds = compactNavBounds(width, height, chatPage, safeTop);
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, point.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, point.y)),
  };
}

export function storeCompactNavPosition(
  point: CompactNavPixelPosition,
  width: number,
  height: number,
  chatPage: boolean,
  safeTop = 0,
): CompactNavPosition {
  const bounds = compactNavBounds(width, height, chatPage, safeTop);
  const clamped = clampCompactNavPixels(point, width, height, chatPage, safeTop);
  return {
    x: bounds.maxX === bounds.minX ? 0 : (clamped.x - bounds.minX) / (bounds.maxX - bounds.minX),
    y: bounds.maxY === bounds.minY ? 0 : (clamped.y - bounds.minY) / (bounds.maxY - bounds.minY),
  };
}

/**
 * 五个入口不再装进矩形面板，而是沿按钮外侧排成半环。
 * 靠近真正的屏幕角时使用更紧的 100° 扇面；只靠一边时用接近180°的半圆。
 */
export function compactNavArcLayout(
  button: CompactNavPixelPosition,
  width: number,
  height: number,
  itemCount = 5,
  safeTop = 0,
): CompactNavArcLayout {
  const topInset = sanitizeSafeTop(safeTop);
  const centerX = button.x + COMPACT_NAV_BUTTON_SIZE / 2;
  const centerY = button.y + COMPACT_NAV_BUTTON_SIZE / 2;
  const horizontal = centerX < width * 0.34 ? 1 : centerX > width * 0.66 ? -1 : 0;
  // 默认“中间偏上”不能再被误判成右上角，否则会退回四分之一圆。
  const vertical = centerY < height * 0.2 ? 1 : centerY > height * 0.8 ? -1 : 0;

  let inwardX = horizontal;
  let inwardY = vertical;
  if (inwardX === 0 && inwardY === 0) {
    const horizontalRoom = Math.max(centerX, width - centerX);
    const verticalRoom = Math.max(centerY, height - centerY);
    if (verticalRoom >= horizontalRoom) inwardY = centerY > height / 2 ? -1 : 1;
    else inwardX = centerX > width / 2 ? -1 : 1;
  }

  const corner = inwardX !== 0 && inwardY !== 0;
  const centerAngleDeg = Math.atan2(inwardY, inwardX) * 180 / Math.PI;
  const spreadDeg = corner ? 100 : 176;
  const radius = corner ? 134 : 122;
  const halfItem = COMPACT_NAV_ARC_ITEM_SIZE / 2;
  const steps = Math.max(1, itemCount - 1);
  const minItemX = 8;
  const maxItemX = Math.max(minItemX, width - COMPACT_NAV_ARC_ITEM_SIZE - 8);
  const minItemY = 8 + topInset;
  const maxItemY = Math.max(minItemY, height - COMPACT_NAV_ARC_ITEM_SIZE - 8);

  const items = Array.from({ length: itemCount }, (_, index) => {
    const angleDeg = centerAngleDeg - spreadDeg / 2 + spreadDeg * index / steps;
    const angle = toRadians(angleDeg);
    const rawX = centerX + Math.cos(angle) * radius - halfItem;
    const rawY = centerY + Math.sin(angle) * radius - halfItem;
    return {
      x: Math.max(minItemX, Math.min(maxItemX, rawX)),
      y: Math.max(minItemY, Math.min(maxItemY, rawY)),
      angleDeg,
    };
  });

  const innerAngle = toRadians(centerAngleDeg);
  return {
    centerAngleDeg,
    items,
    innerPoint: {
      x: centerX + Math.cos(innerAngle) * COMPACT_NAV_AUX_RADIUS,
      y: centerY + Math.sin(innerAngle) * COMPACT_NAV_AUX_RADIUS,
    },
  };
}

/**
 * 小辅助球跟随主半环的朝向自动翻转，在主半环里面再排一条同心小弧，
 * 并把整组一起挪回安全区。
 * 过去在 innerPoint 上写死 ±27px，32px 的按钮实际只剩负间距，视觉上会黏在一起；
 * 现在中心距固定为“按钮直径 + 16px”，且整组平移时不压缩间距。
 */
export function compactNavAuxiliaryLayout(
  layout: Pick<CompactNavArcLayout, 'innerPoint'>,
  button: CompactNavPixelPosition,
  width: number,
  height: number,
  itemCount = 3,
  safeTop = 0,
): CompactNavAuxiliaryLayout {
  const topInset = sanitizeSafeTop(safeTop);
  const count = Math.max(1, Math.floor(itemCount));
  const triggerCenter = {
    x: button.x + COMPACT_NAV_BUTTON_SIZE / 2,
    y: button.y + COMPACT_NAV_BUTTON_SIZE / 2,
  };
  const inward = {
    x: layout.innerPoint.x - triggerCenter.x,
    y: layout.innerPoint.y - triggerCenter.y,
  };
  const inwardLength = Math.max(1, Math.hypot(inward.x, inward.y));
  const centerAngle = Math.atan2(inward.y, inward.x);
  const stepAngle = toRadians(COMPACT_NAV_AUX_STEP_DEG);
  const spacing = 2 * inwardLength * Math.sin(stepAngle / 2);
  const midpoint = (count - 1) / 2;
  const raw = Array.from({ length: count }, (_, index) => {
    const angle = centerAngle + (midpoint - index) * stepAngle;
    return {
      x: triggerCenter.x + Math.cos(angle) * inwardLength,
      y: triggerCenter.y + Math.sin(angle) * inwardLength,
    };
  });

  const half = COMPACT_NAV_AUX_ITEM_SIZE / 2;
  const minCenterX = 8 + half;
  const maxCenterX = Math.max(minCenterX, width - 8 - half);
  const minCenterY = 8 + half + topInset;
  const maxCenterY = Math.max(minCenterY, height - 8 - half);
  const minX = Math.min(...raw.map((item) => item.x));
  const maxX = Math.max(...raw.map((item) => item.x));
  const minY = Math.min(...raw.map((item) => item.y));
  const maxY = Math.max(...raw.map((item) => item.y));
  const shiftX = minX < minCenterX ? minCenterX - minX : maxX > maxCenterX ? maxCenterX - maxX : 0;
  const shiftY = minY < minCenterY ? minCenterY - minY : maxY > maxCenterY ? maxCenterY - maxY : 0;

  return {
    spacing,
    items: raw.map((item) => ({ x: item.x + shiftX, y: item.y + shiftY })),
  };
}
