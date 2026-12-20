import { useEffect, useState } from 'react';
import { knownQuotaModeOr, normalizeQuotaMode, type QuotaMode } from '../../shared/conversationModes.mjs';

export interface MinecraftEffectiveModeSnapshot {
  effectiveMode: 'game' | null;
  activeAiIds: string[];
  selectedAiId: string | null;
  maintenanceOccupied: boolean;
  savedMode: QuotaMode | null;
  checkedAt: number;
}

const EMPTY: MinecraftEffectiveModeSnapshot = {
  effectiveMode: null, activeAiIds: [], selectedAiId: null, maintenanceOccupied: false, savedMode: null, checkedAt: 0,
};

export interface MinecraftRolePreferences {
  localAutonomyMs: number;
  backgroundDecisionMs: number;
  chatColor: string;
  playerChatColor: string;
  skinModel: 'wide' | 'slim';
}

let current = EMPTY;
let polling: ReturnType<typeof setInterval> | null = null;
let refreshPromise: Promise<boolean> | null = null;
let roleSessionSyncFlight: Promise<boolean> | null = null;
let lastRoleSessionSyncKey = '';
let lastRoleSessionSyncAt = 0;
const listeners = new Set<(snapshot: MinecraftEffectiveModeSnapshot) => void>();

function publish(next: MinecraftEffectiveModeSnapshot): void {
  const same = current.effectiveMode === next.effectiveMode
    && current.maintenanceOccupied === next.maintenanceOccupied
    && current.savedMode === next.savedMode
    && current.selectedAiId === next.selectedAiId
    && current.activeAiIds.join('|') === next.activeAiIds.join('|');
  current = next;
  if (!same) for (const listener of listeners) listener(current);
}

/**
 * 把前端已经存在的原私聊 transport 交给游戏陪伴；只同步本机现成资料，不发消息、
 * 不调用模型。这样角色刚被选为陪玩时，A/B 线不必等用户先回普通聊天说一句话。
 */
async function syncMinecraftOriginalRoleSession(aiId: string, force = false): Promise<boolean> {
  if (!aiId || typeof window === 'undefined') return false;
  if (roleSessionSyncFlight) return roleSessionSyncFlight;
  roleSessionSyncFlight = (async () => {
    try {
      const [{ useAppStore }, chat] = await Promise.all([
        import('../stores/appStore'),
        import('../stores/chatStore'),
      ]);
      const role = useAppStore.getState().roles.find((row) => row.id === aiId);
      if (!role) return false;
      const connection = chat.resolveRoleConn(role);
      if (!connection?.baseUrl || !connection?.apiKey || !connection?.model) return false;
      const conversationKey = chat.conversationKeyFor(role.id, null);
      const syncKey = `${role.id}|${conversationKey}|${connection.baseUrl}|${connection.model}`;
      if (!force && syncKey === lastRoleSessionSyncKey && Date.now() - lastRoleSessionSyncAt < 5 * 60_000) {
        return true;
      }
      const systemPrompt = await chat.buildRoleSystemPrompt(role, { noEpochBump: true });
      if (!systemPrompt.trim()) return false;
      const response = await fetch('/api/minecraft-play/role-snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiId: role.id,
          roleName: role.name,
          conversationKey,
          connection: { ...connection, name: role.name },
          systemPrompt,
          quotaMode: normalizeQuotaMode(role.quotaMode),
        }),
      });
      if (!response.ok || (await response.json().catch(() => ({})))?.ok !== true) return false;
      lastRoleSessionSyncKey = syncKey;
      lastRoleSessionSyncAt = Date.now();
      return true;
    } catch {
      return false;
    } finally {
      roleSessionSyncFlight = null;
    }
  })();
  return roleSessionSyncFlight;
}

export function refreshMinecraftEffectiveMode(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  // 所有调用者共等同一个真请求；若这里只用布尔 inFlight 后提前 resolve，后台维护会在
  // 状态请求仍在途中时把“未知”误当成“没有游戏”，反而和玩家抢角色通道。
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const response = await fetch('/api/minecraft-play/status', { cache: 'no-store' });
      if (!response.ok) return false;
      const row = await response.json();
      const activeAiIds = Array.isArray(row?.activeAiIds)
        ? [...new Set<string>(row.activeAiIds.map(String).filter(Boolean))].slice(0, 16)
        : [];
      publish({
        effectiveMode: row?.effectiveMode === 'game' && activeAiIds.length ? 'game' : null,
        activeAiIds,
        selectedAiId: typeof row?.binding?.aiId === 'string' && row.binding.aiId ? row.binding.aiId : null,
        maintenanceOccupied: row?.maintenanceOccupied === true,
        savedMode: knownQuotaModeOr(row?.savedMode, null),
        checkedAt: Date.now(),
      });
      const selectedAiId = typeof row?.binding?.aiId === 'string' ? row.binding.aiId : '';
      if (selectedAiId) void syncMinecraftOriginalRoleSession(selectedAiId);
      return true;
    } catch {
      // 服务端真相连续45秒不可达时释放UI租约；不能让一次旧的game状态永久盖住用户原设置。
      if (current.checkedAt && Date.now() - current.checkedAt > 45_000) publish({ ...EMPTY, checkedAt: Date.now() });
      return false;
    }
    finally { refreshPromise = null; }
  })();
  return refreshPromise;
}

/** 只切换现有Fall角色并保存游戏偏好；不会创建角色，也不会调用角色模型。 */
export async function selectMinecraftRole(aiId: string, preferences: MinecraftRolePreferences): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!await syncMinecraftOriginalRoleSession(aiId, true)) {
      return { ok: false, error: '没有取得这个角色的原聊天会话，请先确认角色连接仍然可用' };
    }
    const response = await fetch('/api/minecraft-play/select-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId, preferences }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.ok !== true) return { ok: false, error: String(body?.error || '角色切换暂时失败') };
    await refreshMinecraftEffectiveMode();
    return { ok: true };
  } catch {
    return { ok: false, error: '暂时连接不上陪玩服务' };
  }
}

export async function uploadMinecraftRoleSkin(aiId: string, dataUrl: string): Promise<{ ok: boolean; error?: string; skinKey?: string }> {
  try {
    const response = await fetch('/api/minecraft-play/role-skin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId, dataUrl }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.ok !== true) return { ok: false, error: String(body?.error || '角色皮肤保存失败') };
    await refreshMinecraftEffectiveMode();
    return { ok: true, skinKey: typeof body?.skinKey === 'string' ? body.skinKey : undefined };
  } catch {
    return { ok: false, error: '暂时连接不上角色皮肤服务' };
  }
}

export async function resetMinecraftRoleSkin(aiId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch(`/api/minecraft-play/role-skin/${encodeURIComponent(aiId)}`, { method: 'DELETE' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.ok !== true) return { ok: false, error: String(body?.error || '恢复默认皮肤失败') };
    await refreshMinecraftEffectiveMode();
    return { ok: true };
  } catch {
    return { ok: false, error: '暂时连接不上角色皮肤服务' };
  }
}

/** 自动记忆维护使用的只读硬门；game 是服务端租约，不能靠页面是否正在显示图标来猜。 */
export function minecraftMaintenanceOccupied(now = Date.now()): boolean {
  return current.maintenanceOccupied === true && current.checkedAt > 0 && now - current.checkedAt <= 45_000;
}

function start(): void {
  if (polling || typeof document === 'undefined') return;
  void refreshMinecraftEffectiveMode();
  polling = setInterval(() => {
    if (document.visibilityState === 'visible') void refreshMinecraftEffectiveMode();
  }, 15_000);
}

function stop(): void {
  if (polling) clearInterval(polling);
  polling = null;
}

/** game 是服务端 live worker/session 的临时租约；绝不写回角色保存的 normal/light。 */
export function useMinecraftEffectiveMode(aiId?: string): MinecraftEffectiveModeSnapshot & { activeForRole: boolean } {
  const [snapshot, setSnapshot] = useState(current);
  useEffect(() => {
    const listener = (next: MinecraftEffectiveModeSnapshot) => setSnapshot(next);
    listeners.add(listener);
    start();
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshMinecraftEffectiveMode(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      listeners.delete(listener);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      if (!listeners.size) stop();
    };
  }, []);
  return { ...snapshot, activeForRole: snapshot.effectiveMode === 'game' && !!aiId && snapshot.activeAiIds.includes(aiId) };
}
