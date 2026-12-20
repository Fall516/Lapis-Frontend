/**
 * 第五八八批：悬浮球展开时，iOS 26 主屏模式会把约 62px 的系统状态区画在网页视口之外，
 * 那块区域只认 theme-color/html 根实色，CSS 滤镜和遮罩都碰不到——五七二批只糊 #root 之后，
 * 顶带就一直保持展开前的清亮原色（用户实测"顶部没被模糊"）。
 * 视口内的顶部此刻实际显示的是：chrome 实色经过 #root 的 saturate(0.88) 滤镜，
 * 再被 .compact-nav-screen-overlay 的 rgba(5,9,13,0.14) 统一压暗（纯色被 blur 后仍是原色，
 * blur 半径只影响边缘取样）。这里按同一条合成公式把"模糊后的顶色"预先算出来，
 * 展开期写给 theme-color 与 html/body，视口外顶带就与视口内模糊画面完全同色。
 */

const COMPACT_NAV_OVERLAY_RGB = { r: 5, g: 9, b: 13 } as const;
const COMPACT_NAV_OVERLAY_ALPHA = 0.14;
const COMPACT_NAV_SATURATE = 0.88;

function clamp255(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function parseCssColor(input: string): { r: number; g: number; b: number } | null {
  const value = String(input || '').trim();
  const hexFull = /^#([0-9a-f]{6})$/i.exec(value);
  if (hexFull) {
    const n = parseInt(hexFull[1], 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
  }
  const hexShort = /^#([0-9a-f]{3})$/i.exec(value);
  if (hexShort) {
    const [r, g, b] = hexShort[1].split('');
    return { r: parseInt(r + r, 16), g: parseInt(g + g, 16), b: parseInt(b + b, 16) };
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(value);
  if (rgb) {
    return { r: clamp255(Number(rgb[1])), g: clamp255(Number(rgb[2])), b: clamp255(Number(rgb[3])) };
  }
  return null;
}

/** 与 CSS filter: saturate() 相同的线性饱和度矩阵（Rec.709 亮度权重）。 */
function saturateChannel(r: number, g: number, b: number, amount: number): { r: number; g: number; b: number } {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return {
    r: clamp255(luma + (r - luma) * amount),
    g: clamp255(luma + (g - luma) * amount),
    b: clamp255(luma + (b - luma) * amount),
  };
}

function toHex(rgb: { r: number; g: number; b: number }): string {
  const part = (n: number) => n.toString(16).padStart(2, '0');
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`.toUpperCase();
}

/**
 * 输入展开前的顶部 chrome 实色（theme-color 当前值），输出展开期应写入的预合成色：
 * saturate(0.88) 后再按 14% 叠加遮罩色 rgb(5,9,13)。解析不了的输入返回空字符串，调用方跳过接管。
 */
export function resolveCompactNavExpandedChrome(baseColor: string): string {
  const base = parseCssColor(baseColor);
  if (!base) return '';
  const desaturated = saturateChannel(base.r, base.g, base.b, COMPACT_NAV_SATURATE);
  return toHex({
    r: clamp255(desaturated.r * (1 - COMPACT_NAV_OVERLAY_ALPHA) + COMPACT_NAV_OVERLAY_RGB.r * COMPACT_NAV_OVERLAY_ALPHA),
    g: clamp255(desaturated.g * (1 - COMPACT_NAV_OVERLAY_ALPHA) + COMPACT_NAV_OVERLAY_RGB.g * COMPACT_NAV_OVERLAY_ALPHA),
    b: clamp255(desaturated.b * (1 - COMPACT_NAV_OVERLAY_ALPHA) + COMPACT_NAV_OVERLAY_RGB.b * COMPACT_NAV_OVERLAY_ALPHA),
  });
}
