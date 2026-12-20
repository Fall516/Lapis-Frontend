import type { Role, RoleStardewCompanion, StardewRelationshipStyle } from '../stores/appStore';
import type { StardewRolePreferences } from './stardewEffectiveMode';

export const DEFAULT_STARDEW_COMPANION: RoleStardewCompanion = {
  modelIntervalSeconds: 60,
  planHorizonMinutes: 45,
  localReflexesEnabled: true,
  relationshipStyle: 'natural',
};

const RELATIONSHIP_STYLES = new Set<StardewRelationshipStyle>(['natural', 'otome', 'yandere']);

export function resolveStardewCompanion(
  role: Pick<Role, 'stardewCompanion'>,
  patch: Partial<RoleStardewCompanion> = {},
): RoleStardewCompanion {
  const merged = { ...DEFAULT_STARDEW_COMPANION, ...(role.stardewCompanion || {}), ...patch };
  const modelRaw = Number(merged.modelIntervalSeconds);
  const horizonRaw = Number(merged.planHorizonMinutes);
  const relationshipStyle = RELATIONSHIP_STYLES.has(merged.relationshipStyle) ? merged.relationshipStyle : DEFAULT_STARDEW_COMPANION.relationshipStyle;
  return {
    modelIntervalSeconds: Number.isFinite(modelRaw) ? Math.max(0, Math.round(modelRaw)) : DEFAULT_STARDEW_COMPANION.modelIntervalSeconds,
    planHorizonMinutes: Number.isFinite(horizonRaw) ? Math.min(180, Math.max(30, Math.round(horizonRaw))) : DEFAULT_STARDEW_COMPANION.planHorizonMinutes,
    localReflexesEnabled: merged.localReflexesEnabled !== false,
    relationshipStyle,
  };
}

export function stardewCompanionRequestPreferences(
  role: Pick<Role, 'stardewCompanion'>,
  patch: Partial<RoleStardewCompanion> = {},
): StardewRolePreferences {
  const value = resolveStardewCompanion(role, patch);
  return {
    backgroundDecisionMs: value.modelIntervalSeconds * 1000,
    planHorizonMinutes: value.planHorizonMinutes,
    localReflexesEnabled: value.localReflexesEnabled,
    relationshipStyle: value.relationshipStyle,
  };
}
