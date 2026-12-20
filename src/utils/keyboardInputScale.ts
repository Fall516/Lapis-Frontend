/**
 * App.tsx 用 CSS zoom 实现整站字号缩放。iOS 会按 zoom 后的实际字号判断表单是否小于
 * 16px；若小于，聚焦 textarea 时会再缩放视觉视口，整张聊天壁纸便像跟着键盘抽动。
 * 这里只反向补偿聊天输入框的 CSS 字号，原有 0.8 绘制缩放继续保持同样的小字观感。
 */
export function keyboardSafeInputFontPx(globalFontSize: number): number {
  const safeGlobalFontSize = Number.isFinite(globalFontSize)
    ? Math.max(12, Math.min(28, globalFontSize))
    : 16;
  const pageZoom = safeGlobalFontSize / 16;
  return Math.max(16, Math.ceil(16 / pageZoom));
}
