import { useAppStore } from '../stores/appStore';
import { resolveRoamConn } from '../stores/roamStore';

export const PET_AI_ID = 'pet:home';

export interface PetConnection {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** 探险主持人继续复用系统AI选择，不另建宠物专用Provider。 */
export function resolvePetGmConnection(): PetConnection | null {
  const app = useAppStore.getState() as any;
  const id = app.systemAiConnectionId as string | undefined;
  const sub = app.subscriptionService;
  if (id === 'sub' && sub?.baseUrl && sub?.apiKey) {
    return { baseUrl: sub.baseUrl, apiKey: sub.apiKey, model: app.systemAiModel || 'gpt-5.4-mini' };
  }
  const conns = app.apiConnections as Array<{ id: string; baseUrl: string; apiKey: string; model?: string; kind?: string }>;
  const byId = id ? conns.find((connection) => connection.id === id) : null;
  if (byId?.baseUrl && byId?.apiKey) {
    return { baseUrl: byId.baseUrl, apiKey: byId.apiKey, model: app.systemAiModel || byId.model || '' };
  }
  const automatic = conns.find((connection) => connection.kind === 'subscription' || /:8787(\/|$)/.test(connection.baseUrl || ''));
  if (automatic?.baseUrl && automatic?.apiKey) {
    return { baseUrl: automatic.baseUrl, apiKey: automatic.apiKey, model: automatic.model || 'gpt-5.4-mini' };
  }
  if (sub?.baseUrl && sub?.apiKey) {
    return { baseUrl: sub.baseUrl, apiKey: sub.apiKey, model: 'gpt-5.4-mini' };
  }
  return null;
}

export function currentPetConnections(): { conn: PetConnection | null; gmConn: PetConnection | null } {
  return { conn: resolveRoamConn(PET_AI_ID), gmConn: resolvePetGmConnection() };
}

function petAutoPayload(enabled: boolean) {
  const app = useAppStore.getState();
  const role = app.roles.find((item) => item.id === PET_AI_ID);
  const { conn, gmConn } = currentPetConnections();
  const iconUrl = [role?.avatarUrl, role?.avatar].find((value) => typeof value === 'string' && /^https?:\/\//.test(value)) || '';
  return {
    enabled,
    petName: role?.name || '小幽灵',
    barkKey: app.barkKey || '',
    // 两个字段始终显式发送；null 的意义是清掉服务器旧值，不能再悄悄沿用旧通道。
    conn,
    gmConn,
    iconUrl,
  };
}

export async function setPetAutoEnabled(enabled: boolean): Promise<{ ok: boolean; enabled: boolean; reason?: string }> {
  const response = await fetch('/api/pet/auto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(petAutoPayload(enabled)),
    signal: AbortSignal.timeout(12_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.ok !== true) throw new Error(String(result?.reason || result?.error || '自主出门设置没有保存成功'));
  return { ok: true, enabled: !!result.enabled, reason: result.reason ? String(result.reason) : undefined };
}

/**
 * 角色页换 GPT / Claude / API 后，服务器不会自动知道浏览器里的新角色设置。
 * 只在原自主开关已经开启时刷新连接；不创建行程、不调用模型，也不擅自打开开关。
 */
export async function syncPetAutoConnectionIfEnabled(): Promise<'off' | 'synced'> {
  const statusResponse = await fetch('/api/pet/status', { cache: 'no-store', signal: AbortSignal.timeout(8_000) });
  const status = await statusResponse.json().catch(() => ({}));
  if (!statusResponse.ok) throw new Error('没有读到小幽灵的自主出门状态');
  if (!status?.autoEnabled) return 'off';
  await setPetAutoEnabled(true);
  return 'synced';
}
