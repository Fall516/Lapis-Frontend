import { roamGroupHttpError } from './roamGroupErrorText';

export interface RoamGroupAutonomousWaiting { roomName: string; reason: string; parked: boolean; failures: number }

export async function readRoamGroupChatSettings(aiId: string): Promise<{ enabled: boolean; ready: boolean; reason: string; code?: string; autonomousWaiting?: RoamGroupAutonomousWaiting }> {
  const response = await fetch(`/api/roam/group-chat?aiId=${encodeURIComponent(aiId)}`, {
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (!response.ok || data?.ok !== true || typeof data.enabled !== 'boolean') throw roamGroupHttpError(data?.error || '暂时无法读取云端群聊开关', data, response.status);
  const waiting = data.autonomousWaiting && typeof data.autonomousWaiting === 'object' ? {
    roomName: String(data.autonomousWaiting.roomName || ''), reason: String(data.autonomousWaiting.reason || ''),
    parked: data.autonomousWaiting.parked === true, failures: Number(data.autonomousWaiting.failures) || 0,
  } : undefined;
  return { enabled: data.enabled, ready: data.ready === true, reason: String(data.reason || '完整云端群聊资料尚未接通，暂不可启用'),
    ...(typeof data.code === 'string' ? { code: data.code } : {}), ...(waiting ? { autonomousWaiting: waiting } : {}) };
}

export async function readRoamGroupChatEnabled(aiId: string): Promise<boolean> {
  return (await readRoamGroupChatSettings(aiId)).enabled;
}

export async function saveRoamGroupChatEnabled(aiId: string, enabled: boolean): Promise<boolean> {
  const response = await fetch('/api/roam/group-chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ aiId, enabled }), signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok || data?.ok !== true || data.enabled !== enabled) throw roamGroupHttpError(data?.error || '云端尚未确认群聊开关，请重试', data, response.status);
  return data.enabled;
}
