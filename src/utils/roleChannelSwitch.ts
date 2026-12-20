import { isClaudeOfficialModelId } from './modelOwners';
import type { ApiConnection, Role } from '../stores/appStore';

export type RoleChannelFamily = 'claude' | 'gpt' | 'api' | 'other-subscription';
export type SubscriptionTarget = 'claude' | 'gpt';

export const DEFAULT_GPT_SUB_MODEL = 'gpt-5.6-sol';
const DEFAULT_CLAUDE_SWITCH_MODEL = 'claude-opus-4-6';

export function isSubscriptionConnection(conn?: ApiConnection): boolean {
  return !!conn && (conn.kind === 'subscription' || /:8787(?:\/|$)/i.test(conn.baseUrl || ''));
}

export function isGptSubscriptionModel(model?: string): boolean {
  return /^(?:gpt|chatgpt|codex|o\d)/i.test(String(model || '').trim());
}

export function effectiveRoleModel(role: Role, connections: ApiConnection[]): string {
  if (role.transportMode === 'A') return role.subModel || DEFAULT_CLAUDE_SWITCH_MODEL;
  const conn = connections.find((c) => c.id === role.connectionId);
  return role.model || conn?.model || '';
}

export function effectiveRoleChannel(role: Role, connections: ApiConnection[]): RoleChannelFamily {
  if (role.transportMode === 'B') {
    const conn = connections.find((c) => c.id === role.connectionId);
    if (!isSubscriptionConnection(conn)) return 'api';
  }
  const model = effectiveRoleModel(role, connections);
  if (isClaudeOfficialModelId(model)) return 'claude';
  if (isGptSubscriptionModel(model)) return 'gpt';
  return 'other-subscription';
}

/**
 * Remember only the current role's phone line. These tiny fields live with the
 * role config; they never fork chat, memory, cache, persona, or role identity.
 */
export function rememberRoleChannelSelection(role: Role, connections: ApiConnection[]): Partial<Role> {
  const family = effectiveRoleChannel(role, connections);
  const model = effectiveRoleModel(role, connections);
  if (family === 'claude') return {
    lastClaudeTransportMode: role.transportMode,
    lastClaudeConnectionId: role.transportMode === 'B' ? role.connectionId : undefined,
    lastClaudeModel: model || DEFAULT_CLAUDE_SWITCH_MODEL,
  };
  if (family === 'gpt') return {
    lastGptTransportMode: role.transportMode,
    lastGptConnectionId: role.transportMode === 'B' ? role.connectionId : undefined,
    lastGptModel: model || DEFAULT_GPT_SUB_MODEL,
  };
  if (family === 'api') return {
    lastApiConnectionId: role.connectionId,
    lastApiModel: model || undefined,
  };
  return {};
}

function validRememberedSubscription(
  role: Role,
  connections: ApiConnection[],
  target: SubscriptionTarget,
): { mode?: 'A' | 'B'; connection?: ApiConnection; model?: string } {
  const mode = target === 'claude' ? role.lastClaudeTransportMode : role.lastGptTransportMode;
  const connectionId = target === 'claude' ? role.lastClaudeConnectionId : role.lastGptConnectionId;
  const model = target === 'claude' ? role.lastClaudeModel : role.lastGptModel;
  if (mode === 'A') return { mode, model };
  const connection = connections.find((c) => c.id === connectionId && isSubscriptionConnection(c));
  return connection ? { mode: 'B', connection, model } : {};
}

/** Build a one-tap per-role Claude/GPT switch without clearing dormant lines. */
export function buildRoleChannelSwitch(
  role: Role,
  connections: ApiConnection[],
  target: SubscriptionTarget,
): Partial<Role> {
  const rememberedCurrent = rememberRoleChannelSelection(role, connections);
  const hydrated = { ...role, ...rememberedCurrent };
  const fallbackModel = target === 'claude' ? DEFAULT_CLAUDE_SWITCH_MODEL : DEFAULT_GPT_SUB_MODEL;
  const remembered = validRememberedSubscription(hydrated, connections, target);
  if (remembered.mode === 'A') {
    return { ...rememberedCurrent, transportMode: 'A', subModel: remembered.model || fallbackModel };
  }
  if (remembered.connection) {
    return {
      ...rememberedCurrent,
      transportMode: 'B',
      connectionId: remembered.connection.id,
      model: remembered.model || remembered.connection.model || fallbackModel,
    };
  }

  const exact = connections.find((c) => isSubscriptionConnection(c) && (
    target === 'claude' ? isClaudeOfficialModelId(c.model) : isGptSubscriptionModel(c.model)
  ));
  const bridge = exact || connections.find(isSubscriptionConnection);
  if (bridge) {
    return {
      ...rememberedCurrent,
      transportMode: 'B',
      connectionId: bridge.id,
      model: exact?.model || fallbackModel,
    };
  }

  // The built-in subscription service is the final fallback. For Claude this
  // preserves the server-side static-US-IP route enforced by the bridge.
  return { ...rememberedCurrent, transportMode: 'A', subModel: fallbackModel };
}

/** Apply only the selection the user edited, preserving the other saved lines. */
export function buildRoleModelSelectionEdit(
  role: Role,
  connections: ApiConnection[],
  edit: { channel?: 'claude' | 'gpt' | 'api'; model?: string; effort?: string; connectionId?: string },
): Partial<Role> {
  let patch: Partial<Role> = {};
  if (edit.channel === 'claude' || edit.channel === 'gpt') {
    if (effectiveRoleChannel(role, connections) !== edit.channel) {
      patch = buildRoleChannelSwitch(role, connections, edit.channel);
    }
  } else if (edit.channel === 'api' || edit.connectionId) {
    patch = { transportMode: 'B', ...(edit.connectionId ? { connectionId: edit.connectionId } : {}) };
  }
  const selected = { ...role, ...patch };
  if (edit.model?.trim()) {
    const model = edit.model.trim();
    if (selected.transportMode === 'A') patch.subModel = model;
    else patch.model = model;
  }
  if (edit.effort) {
    const model = effectiveRoleModel({ ...role, ...patch }, connections);
    if (isGptSubscriptionModel(model)) patch.gptReasoningEffort = edit.effort as Role['gptReasoningEffort'];
    else patch.claudeReasoningEffort = edit.effort as Role['claudeReasoningEffort'];
  }
  return patch;
}
