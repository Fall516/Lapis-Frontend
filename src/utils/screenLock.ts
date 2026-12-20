import { getAppAccessKey } from './appKey';

export interface ScreenLockStatus {
  enabled: boolean; configured?: boolean;
  requests: { id: string; reason: string; state: string; requestedAt: number; message: string }[];
}
export async function screenLockJson<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(`/api/screen-lock/${path}`, {
    method: body === undefined ? 'GET' : method, cache: 'no-store', signal: AbortSignal.timeout(12_000),
    headers: { 'Content-Type': 'application/json', 'x-app-key': getAppAccessKey() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error || '暂时连不上锁屏服务');
  return data as T;
}
export async function screenLockCapabilityLine(aiId: string): Promise<string> {
  try { return (await screenLockJson<{ line: string }>(`context?aiId=${encodeURIComponent(aiId)}`)).line || ''; }
  catch { return '【iPhone锁屏不可用】当前权限读取失败，不要继续使用旧指令。'; }
}
