import type { Role, RoleMinecraftCompanion } from '../stores/appStore';
import type { MinecraftRolePreferences } from './minecraftEffectiveMode';

export const DEFAULT_MINECRAFT_COMPANION: RoleMinecraftCompanion = {
  bodyIntervalSeconds: 45,
  modelIntervalSeconds: 8 * 60,
  chatColor: '#55AAFF',
  playerChatColor: '#C8A8FF',
  skinModel: 'wide',
};

export function isNameMinecraftRole(role: Pick<Role, 'id' | 'name'>): boolean {
  return role.id.toLowerCase() === 'companion' || role.name.trim() === 'name';
}

/**
 * 新配置独立于文字游戏助手；旧版本已写进 gameAssistant 的三个字段只在这里
 * 读一次作为兼容底座，任何新保存都会写到 minecraftCompanion。
 */
export function resolveMinecraftCompanion(
  role: Pick<Role, 'id' | 'name' | 'minecraftCompanion' | 'gameAssistant'>,
  patch: Partial<RoleMinecraftCompanion> = {},
): RoleMinecraftCompanion {
  const legacy = role.gameAssistant;
  const storedModelSeconds = role.minecraftCompanion?.modelIntervalSeconds
    ?? (role.minecraftCompanion?.modelIntervalMinutes === undefined
      ? undefined
      : Number(role.minecraftCompanion.modelIntervalMinutes) * 60);
  const legacyModelSeconds = legacy?.minecraftModelIntervalMinutes === undefined
    ? undefined
    : Number(legacy.minecraftModelIntervalMinutes) * 60;
  const merged = {
    bodyIntervalSeconds: role.minecraftCompanion?.bodyIntervalSeconds ?? legacy?.minecraftBodyIntervalSeconds ?? DEFAULT_MINECRAFT_COMPANION.bodyIntervalSeconds,
    modelIntervalSeconds: storedModelSeconds ?? legacyModelSeconds ?? DEFAULT_MINECRAFT_COMPANION.modelIntervalSeconds,
    chatColor: role.minecraftCompanion?.chatColor ?? DEFAULT_MINECRAFT_COMPANION.chatColor,
    playerChatColor: role.minecraftCompanion?.playerChatColor ?? DEFAULT_MINECRAFT_COMPANION.playerChatColor,
    skinModel: role.minecraftCompanion?.skinModel ?? legacy?.minecraftSkinModel ?? DEFAULT_MINECRAFT_COMPANION.skinModel,
    ...patch,
  };
  const bodyRaw = Number(merged.bodyIntervalSeconds);
  const modelRaw = Number(merged.modelIntervalSeconds);
  const bodyIntervalSeconds = Number.isFinite(bodyRaw)
    ? Math.max(0, Math.round(bodyRaw))
    : DEFAULT_MINECRAFT_COMPANION.bodyIntervalSeconds;
  const modelIntervalSeconds = Number.isFinite(modelRaw)
    ? Math.max(0, Math.round(modelRaw))
    : DEFAULT_MINECRAFT_COMPANION.modelIntervalSeconds;
  const chatColor = /^#[0-9a-f]{6}$/i.test(String(merged.chatColor || ''))
    ? String(merged.chatColor).toUpperCase()
    : DEFAULT_MINECRAFT_COMPANION.chatColor;
  const playerChatColor = /^#[0-9a-f]{6}$/i.test(String(merged.playerChatColor || ''))
    ? String(merged.playerChatColor).toUpperCase()
    : DEFAULT_MINECRAFT_COMPANION.playerChatColor;
  const skinModel: 'wide' | 'slim' = isNameMinecraftRole(role)
    ? 'wide'
    : merged.skinModel === 'slim' ? 'slim' : 'wide';
  return { bodyIntervalSeconds, modelIntervalSeconds, chatColor, playerChatColor, skinModel };
}

export function minecraftCompanionRequestPreferences(
  role: Pick<Role, 'id' | 'name' | 'minecraftCompanion' | 'gameAssistant'>,
  patch: Partial<RoleMinecraftCompanion> = {},
): MinecraftRolePreferences {
  const value = resolveMinecraftCompanion(role, patch);
  return {
    localAutonomyMs: value.bodyIntervalSeconds * 1000,
    backgroundDecisionMs: value.modelIntervalSeconds * 1000,
    chatColor: value.chatColor,
    playerChatColor: value.playerChatColor,
    skinModel: value.skinModel,
  };
}
