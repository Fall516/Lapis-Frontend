export type ActiveCompanionGame = 'minecraft' | 'stardew' | null;

export function quotaModeSummary(
  quotaMode: unknown,
  minecraftActive: boolean,
  stardewActive: boolean,
  minecraftSelected = false,
  stardewSelected = false,
): { label: '正常模式' | '轻量模式' | '极简模式'; activeGame: ActiveCompanionGame } {
  return {
    label: quotaMode === 'light' ? '轻量模式' : quotaMode === 'minimal' ? '极简模式' : '正常模式',
    // 在线陪伴优先；离线时仍保留当前绑定游戏的图标，不能退成“看不出绑了谁”。
    activeGame: stardewActive
      ? 'stardew'
      : minecraftActive
        ? 'minecraft'
        : stardewSelected
          ? 'stardew'
          : minecraftSelected
            ? 'minecraft'
            : null,
  };
}
