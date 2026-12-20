export interface SmartHomeEntity {
  entityId: string;
  domain: string;
  name: string;
  state: string;
  actions: string[];
  deviceClass: string;
  unit: string;
  highRisk: boolean;
}

export interface SmartHomeRolePolicy {
  enabled: boolean;
  entities: Record<string, string[]>;
  updatedAt: number;
}

export interface SmartHomePending {
  id: string;
  createdAt: number;
  expiresAt: number;
  summary: string;
  request: { aiId: string; entityId: string; action: string; value?: unknown; source?: string };
}

export interface SmartHomeAudit {
  id: string;
  at: number;
  aiId: string;
  entityId: string;
  action: string;
  source: string;
  status: 'executed' | 'pending' | 'approved' | 'rejected' | 'failed';
  summary: string;
  error?: string;
}

export interface SmartHomeStatus {
  configured: boolean;
  baseUrl: string;
  tokenConfigured: boolean;
  homeName: string;
  homeVersion: string;
  policies: Record<string, SmartHomeRolePolicy>;
  pending: SmartHomePending[];
  audit: SmartHomeAudit[];
  updatedAt: number;
}

export interface SmartHomeActionResult {
  ok: boolean;
  status: 'executed' | 'approval_required' | 'rejected' | 'failed';
  message: string;
  approvalId?: string;
  expiresAt?: number;
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000), ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok && !(response.status === 202 && data?.ok)) throw new Error(data?.error || data?.message || `服务器返回 ${response.status}`);
  return data as T;
}

export function getSmartHomeStatus(): Promise<SmartHomeStatus> {
  return json('/api/smart-home/status');
}

export async function getSmartHomeEntities(refresh = false): Promise<SmartHomeEntity[]> {
  const data = await json<{ ok: boolean; entities: SmartHomeEntity[] }>(`/api/smart-home/entities${refresh ? '?refresh=1' : ''}`);
  return Array.isArray(data.entities) ? data.entities : [];
}

export async function refreshSmartHome(): Promise<{ refreshedAt: number; count: number }> {
  return json<{ ok: boolean; refreshedAt: number; count: number }>('/api/smart-home/refresh', { method: 'POST' });
}

export async function saveSmartHomeConfig(baseUrl: string, token: string): Promise<SmartHomeStatus> {
  const result = await json<SmartHomeStatus>('/api/smart-home/config', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl, token }),
  });
  clearSmartHomeContextCache();
  return result;
}

export async function testSmartHome(): Promise<string> {
  const data = await json<{ ok: boolean; message: string }>('/api/smart-home/test', { method: 'POST' });
  return data.message || '连接正常';
}

export function disconnectSmartHome(): Promise<SmartHomeStatus> {
  return json('/api/smart-home/disconnect', { method: 'POST' });
}

export async function saveSmartHomeRolePolicy(aiId: string, enabled: boolean, entities: Record<string, string[]>): Promise<SmartHomeRolePolicy> {
  const data = await json<{ ok: boolean; policy: SmartHomeRolePolicy }>(`/api/smart-home/roles/${encodeURIComponent(aiId)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, entities }),
  });
  return data.policy;
}

const contextCache = new Map<string, { at: number; line: string }>();
export async function smartHomeCapabilityLine(aiId: string): Promise<string> {
  const cached = contextCache.get(aiId);
  if (cached && Date.now() - cached.at < 20_000) return cached.line;
  try {
    const data = await json<{ ok: boolean; line: string }>(`/api/smart-home/context?aiId=${encodeURIComponent(aiId)}`);
    const line = String(data.line || '');
    contextCache.set(aiId, { at: Date.now(), line });
    return line;
  } catch { return '【智能家居不可用】这轮没有取得当前权限，不要执行旧设备指令。'; }
}

export async function runSmartHomeProtocol(aiId: string, parts: string[]): Promise<SmartHomeActionResult> {
  const entityId = String(parts[0] || '').trim();
  const action = String(parts[1] || '').trim();
  const value = parts.slice(2).join('|').trim() || undefined;
  if (!entityId || !action) return { ok: false, status: 'failed', message: '指令格式不完整，没有操作设备' };
  try {
    return await json<SmartHomeActionResult>('/api/smart-home/action', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        aiId, entityId, action, value, source: 'chat',
        requestId: `chat-home:${aiId}:${crypto.randomUUID()}`,
      }),
    });
  } catch (error: any) {
    return { ok: false, status: 'failed', message: String(error?.message || error).slice(0, 180) || '智能家居动作失败' };
  }
}

export async function decideSmartHomeApproval(id: string, approve: boolean): Promise<SmartHomeActionResult> {
  return json(`/api/smart-home/approvals/${encodeURIComponent(id)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: approve ? 'approve' : 'reject' }),
  });
}

export function clearSmartHomeContextCache(aiId?: string): void {
  if (aiId) contextCache.delete(aiId); else contextCache.clear();
}
