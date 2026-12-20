import { mergeRoleArchiveIntoPersisted } from './roleBackup.ts';
import { mergeConnectionSettingsIntoPersisted } from './connectionBackup.ts';

const fields = ['name', 'color', 'persona', 'identityWorldbook', 'transportMode', 'model', 'subModel', 'connectionId', 'gptReasoningEffort', 'claudeReasoningEffort', 'apiThinkingEnabled', 'reasoningSettingsRevision', 'bgConnectionId', 'bgModel', 'systemAiConnectionId', 'systemAiModel', 'lastClaudeTransportMode', 'lastClaudeConnectionId', 'lastClaudeModel', 'lastGptConnectionId', 'lastGptModel', 'lastApiConnectionId', 'lastApiModel'];
export function previewBackupRoles(data: any, currentRoles: any[]) {
  let raw = data?.__localStorage__?.['fall-app'];
  raw = mergeRoleArchiveIntoPersisted(raw, data?.__roleArchive__) || raw;
  raw = mergeConnectionSettingsIntoPersisted(raw, data?.__connectionSettings__) || raw;
  let incoming: any[];
  try { const value = JSON.parse(raw || 'null'); if (!Array.isArray(value?.state?.roles)) return null; incoming = value.state.roles; }
  catch { return null; }
  const valid = incoming.filter((r) => r && typeof r.id === 'string');
  const ids = new Set(valid.map((r) => r.id));
  const counts = new Map<string, number>();
  for (const value of Object.values(data || {})) {
    if (!Array.isArray(value)) continue;
    for (const row of value) {
      const id = row?.ai_id || row?.aiId;
      if (typeof id === 'string') counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return [
    ...valid.map((role) => {
      const old = currentRoles.find((r) => r.id === role.id);
      const changed = old && fields.some((key) => JSON.stringify(old[key] ?? null) !== JSON.stringify(role[key] ?? null));
      return { id: role.id, name: String(role.name || '未命名角色'), status: !old ? '新增角色' : changed ? '配置有变化' : '已比较的配置相同', rowsInFile: counts.get(role.id) || 0 };
    }),
    ...currentRoles.filter((r) => !ids.has(r.id)).map((r) => ({ id: r.id, name: String(r.name || '未命名角色'), status: '仅当前设备有：角色配置会被替换', rowsInFile: 0 })),
  ];
}
