/**
 * 聊天壁纸只有一条明确的优先级：会话自己的专属图永远压过主题图，
 * 主题图再自行回落到全局默认。角色主题是否已加载不应改变专属图的权重。
 */
export function resolveChatWallpaper(
  dedicatedBackground: string | null | undefined,
  themedOrGlobalBackground: string,
): string {
  return dedicatedBackground || themedOrGlobalBackground;
}
