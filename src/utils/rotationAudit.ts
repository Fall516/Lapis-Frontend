export interface RotationAudit {
  at: Record<string, number>;
  meta: Record<string, { at?: number; reason?: string }>;
  latest: { at?: number; reason?: string } | null;
  total: number;
  cold: number;
  savedAt?: number;
  unavailable?: boolean;
}

export interface RotationAuditSelection {
  at: number;
  reason: string;
  global: boolean;
}

const STORAGE_KEY = 'pgy-rotation-audit-v1';

export function rotationLedgerRequest(
  role: { transportMode?: string; connectionId?: string; subModel?: string; model?: string } | null | undefined,
  connections: Array<{ id?: string; baseUrl?: string; model?: string }> = [],
  subscriptionBaseUrl = '',
): { baseUrl?: string; model: string; internalBridge: true } | null {
  if (!role) return null;
  if (role.transportMode === 'A') {
    return {
      baseUrl: subscriptionBaseUrl || undefined,
      model: role.subModel || role.model || 'claude-opus-4-6',
      internalBridge: true,
    };
  }
  const conn = connections.find((row) => row.id === role.connectionId);
  // name现行“Claude官方”是B路订阅连接，但底层仍是本机8787 bridge。
  // 换血账属于bridge而非transportMode；只认明确8787，避免把普通外部API误当内部账。
  if (!conn || !/:8787(?:\/|$)/.test(String(conn.baseUrl || ''))) return null;
  return {
    baseUrl: conn.baseUrl,
    model: role.model || conn.model || 'claude-opus-4-6',
    internalBridge: true,
  };
}

function finiteTime(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function rotationAuditFromQuota(value: any): RotationAudit | null {
  const at: Record<string, number> = {};
  if (value?.rotatedAt && typeof value.rotatedAt === 'object') {
    for (const [key, raw] of Object.entries(value.rotatedAt)) {
      const time = finiteTime(raw);
      if (key && time) at[key] = time;
    }
  }
  const meta = value?.rotationMeta && typeof value.rotationMeta === 'object' ? value.rotationMeta : {};
  const latestAt = finiteTime(value?.latestRotation?.at);
  const totalRaw = Number(value?.stats?.rotated);
  const coldRaw = Number(value?.stats?.coldAdaptiveRotated);
  // 只有桥接真实返回了换血账字段才算有效。401、超时或 {ok:null} 不能被翻译成“0次”并覆盖旧实账。
  const hasLedger = Object.prototype.hasOwnProperty.call(value || {}, 'rotatedAt')
    || Object.prototype.hasOwnProperty.call(value || {}, 'latestRotation')
    || Number.isFinite(totalRaw);
  if (!hasLedger) return null;
  return {
    at,
    meta,
    latest: latestAt ? { at: latestAt, reason: String(value?.latestRotation?.reason || 'auto') } : null,
    total: Number.isFinite(totalRaw) ? totalRaw : 0,
    cold: Number.isFinite(coldRaw) ? coldRaw : 0,
    savedAt: Date.now(),
  };
}

/**
 * 桥接的 key 会随“手动开新窗口”追加 :eN；弹窗要看同一个角色的整条底层会话族，
 * 不能只查当前代。旧账没有当前设备 key 时，明确退到桥接全局最近一次，至少不把
 * 一份真实存在的换血账误画成 0。
 */
export function selectRotationAuditForConversation(
  audit: RotationAudit | null,
  conversationKey: string,
): RotationAuditSelection | null {
  if (!audit || !conversationKey) return null;
  const baseKey = conversationKey.replace(/:e\d+$/, '');
  let selected: RotationAuditSelection | null = null;
  for (const [key, raw] of Object.entries(audit.at)) {
    const at = finiteTime(raw);
    if (!at || (key !== baseKey && !key.startsWith(`${baseKey}:e`))) continue;
    if (!selected || at > selected.at) {
      selected = {
        at,
        reason: String(audit.meta[key]?.reason || 'auto'),
        global: false,
      };
    }
  }
  if (selected) return selected;
  const latestAt = finiteTime(audit.latest?.at);
  return latestAt
    ? { at: latestAt, reason: String(audit.latest?.reason || 'auto'), global: true }
    : null;
}

export function readRotationAudit(aiId: string): RotationAudit | null {
  if (!aiId) return null;
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const row = all?.[aiId];
    if (!row || typeof row !== 'object') return null;
    const checked = rotationAuditFromQuota({
      rotatedAt: row.at,
      rotationMeta: row.meta,
      latestRotation: row.latest,
      stats: { rotated: row.total, coldAdaptiveRotated: row.cold },
    });
    return checked ? { ...checked, savedAt: Number(row.savedAt) || checked.savedAt, unavailable: false } : null;
  } catch {
    return null;
  }
}

export function saveRotationAudit(aiId: string, value: any): RotationAudit | null {
  const audit = rotationAuditFromQuota(value);
  if (!aiId || !audit) return null;
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const compact = all && typeof all === 'object' ? all : {};
    compact[aiId] = audit;
    const entries = Object.entries(compact)
      .sort((a: any, b: any) => Number(b[1]?.savedAt || 0) - Number(a[1]?.savedAt || 0))
      .slice(0, 20);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // 无痕模式/存储满也不影响当前这次显示。
  }
  return audit;
}

export function rotationAgeLabel(at: unknown, now = Date.now()): string {
  const ms = Math.max(0, now - finiteTime(at));
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时${minutes % 60 ? `${minutes % 60}分` : ''}前`;
  const days = Math.floor(hours / 24);
  return `${days}天${hours % 24 ? `${hours % 24}小时` : ''}前`;
}
