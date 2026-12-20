// 完整存档里的「连接与模型」显式快照。
// fall-app 主档本来就包含这些字段，但 localStorage 配额写败时它可能落后于当前内存状态；
// 因此导出再从正在运行的 store 抄一份小而明确的配置块，导入时最后覆盖回主档。

const GLOBAL_CONNECTION_FIELDS = [
  'subscriptionService',
  'roamingConnectionId',
  'roamingModel',
  'systemAiConnectionId',
  'systemAiModel',
  'systemAiFallbackConnectionId',
  'systemAiFallbackModel',
  'systemAiPatienceSec',
  'imageService',
  'ttsEnabled',
  'ttsApiKey',
  'ttsVoice',
  'ttsSpeed',
  'ttsProfiles',
  'ttsProfileId',
  'rechargeLinks',
] as const;

const ROLE_CONNECTION_FIELDS = [
  'transportMode',
  'connectionId',
  'model',
  'subModel',
  'gptReasoningEffort',
  'claudeReasoningEffort',
  'apiThinkingEnabled',
  'reasoningSettingsRevision',
  'lastClaudeTransportMode',
  'lastClaudeConnectionId',
  'lastClaudeModel',
  'lastGptTransportMode',
  'lastGptConnectionId',
  'lastGptModel',
  'lastApiConnectionId',
  'lastApiModel',
  'bgConnectionId',
  'bgModel',
  'systemAiConnectionId',
  'systemAiModel',
  'ttsProfileId',
  'ttsVoice',
  'ttsSpeed',
  'ttsMode',
  'ttsLanguage',
  'ttsStyle',
] as const;

export interface ConnectionSettingsSnapshot {
  schemaVersion: 1;
  capturedAt: string;
  apiConnections: Record<string, unknown>[];
  roles: Record<string, unknown>[];
  [key: string]: unknown;
}

const copyJson = <T>(value: T): T => {
  const encoded = JSON.stringify(value);
  return encoded === undefined ? value : JSON.parse(encoded) as T;
};

function pickOwn(source: Record<string, any>, fields: readonly string[]): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(source, field)) picked[field] = copyJson(source[field]);
  }
  return picked;
}

/** 从实时 zustand state 取出所有可跨设备迁移的连接、密钥与模型选择。 */
export function captureConnectionSettings(state: Record<string, any>, now = Date.now()): ConnectionSettingsSnapshot {
  const roles = Array.isArray(state.roles)
    ? state.roles
        .filter((role: any) => role && typeof role.id === 'string')
        .map((role: Record<string, any>) => ({ id: role.id, ...pickOwn(role, ROLE_CONNECTION_FIELDS) }))
    : [];
  const apiConnections = Array.isArray(state.apiConnections) ? copyJson(state.apiConnections) : [];
  return {
    schemaVersion: 1,
    capturedAt: new Date(now).toISOString(),
    apiConnections,
    roles,
    ...pickOwn(state, GLOBAL_CONNECTION_FIELDS),
  };
}

/**
 * 把显式快照合并进备份里的 fall-app persist 主档。
 * 未列入白名单的顶层字段一律不接收；角色只按 id 覆盖通道字段，不碰人设、头像或记忆设置。
 */
export function mergeConnectionSettingsIntoPersisted(
  persistedRaw: string | null | undefined,
  snapshot: unknown,
): string | null {
  if (!persistedRaw || !snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  let persisted: any;
  try { persisted = JSON.parse(persistedRaw); } catch { return null; }
  if (!persisted || typeof persisted !== 'object' || !persisted.state || typeof persisted.state !== 'object') return null;

  const snap = snapshot as Record<string, any>;
  const state = { ...persisted.state };
  if (Array.isArray(snap.apiConnections)) state.apiConnections = copyJson(snap.apiConnections);
  Object.assign(state, pickOwn(snap, GLOBAL_CONNECTION_FIELDS));

  if (Array.isArray(state.roles) && Array.isArray(snap.roles)) {
    const archivedById = new Map<string, Record<string, any>>(
      snap.roles
        .filter((role: any) => role && typeof role.id === 'string')
        .map((role: Record<string, any>) => [role.id, role]),
    );
    state.roles = state.roles.map((role: any) => {
      if (!role || typeof role.id !== 'string') return role;
      const archived = archivedById.get(role.id);
      return archived ? { ...role, ...pickOwn(archived, ROLE_CONNECTION_FIELDS) } : role;
    });
  }

  return JSON.stringify({ ...persisted, state });
}
