import { hexToRgba } from './image';

/**
 * 聊天输入区外围与完整底栏背板必须共用同一条合成公式。
 * 返回稳定的实际颜色，避免一个走主题CSS、另一个走行内色时出现肉眼可见的色差。
 */
export function chatBottomSurfaceColor(
  customColor: string | undefined,
  dark: boolean,
  barAlpha: number | null,
): string {
  const base = customColor || (dark ? '#15120f' : '#ffffff');
  const alpha = barAlpha != null ? barAlpha : (customColor ? 1 : 0.97);
  return hexToRgba(base, alpha);
}
