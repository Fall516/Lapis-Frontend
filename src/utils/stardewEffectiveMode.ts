import { useEffect, useState } from 'react';
import type { StardewRelationshipStyle } from '../stores/appStore';
import { knownQuotaModeOr, normalizeQuotaMode, type QuotaMode } from '../../shared/conversationModes.mjs';

export interface StardewEffectiveModeSnapshot {
  effectiveMode: 'game' | null;
  activeAiIds: string[];
  selectedAiId: string | null;
  maintenanceOccupied: boolean;
  savedMode: QuotaMode | null;
  checkedAt: number;
}

export interface StardewRolePreferences {
  backgroundDecisionMs: number;
  planHorizonMinutes: number;
  localReflexesEnabled: boolean;
  relationshipStyle: StardewRelationshipStyle;
}

const EMPTY: StardewEffectiveModeSnapshot = {
  effectiveMode: null, activeAiIds: [], selectedAiId: null, maintenanceOccupied: false, savedMode: null, checkedAt: 0,
};

let current = EMPTY;
let polling: ReturnType<typeof setInterval> | null = null;
let refreshPromise: Promise<boolean> | null = null;
let roleSessionSyncFlight: Promise<boolean> | null = null;
let lastRoleSessionSyncKey = '';
let lastRoleSessionSyncAt = 0;
const listeners = new Set<(snapshot: StardewEffectiveModeSnapshot) => void>();

function publish(next: StardewEffectiveModeSnapshot): void {
  const same = current.effectiveMode === next.effectiveMode
    && current.maintenanceOccupied === next.maintenanceOccupied
    && current.savedMode === next.savedMode
    && current.selectedAiId === next.selectedAiId
    && current.activeAiIds.join('|') === next.activeAiIds.join('|');
  current = next;
  if (!same) for (const listener of listeners) listener(current);
}

async function syncStardewOriginalRoleSession(aiId: string, force = false): Promise<boolean> {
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
      if (!force && syncKey === lastRoleSessionSyncKey && Date.now() - lastRoleSessionSyncAt < 5 * 60_000) return true;
      const systemPrompt = await chat.buildRoleSystemPrompt(role, { noEpochBump: true });
      if (!systemPrompt.trim()) return false;
      const response = await fetch('/api/stardew-play/role-snapshot', {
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

export function refreshStardewEffectiveMode(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const response = await fetch('/api/stardew-play/status', { cache: 'no-store' });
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
      if (selectedAiId) void syncStardewOriginalRoleSession(selectedAiId);
      return true;
    } catch {
      if (current.checkedAt && Date.now() - current.checkedAt > 45_000) publish({ ...EMPTY, checkedAt: Date.now() });
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function selectStardewRole(aiId: string, preferences: StardewRolePreferences): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!await syncStardewOriginalRoleSession(aiId, true)) {
      return { ok: false, error: '没有取得这个角色的原聊天会话，请先确认角色连接仍然可用' };
    }
    const response = await fetch('/api/stardew-play/select-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId, preferences }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.ok !== true) return { ok: false, error: String(body?.error || '角色切换暂时失败') };
    await refreshStardewEffectiveMode();
    return { ok: true };
  } catch {
    return { ok: false, error: '暂时连接不上星露谷陪玩服务' };
  }
}

export function stardewMaintenanceOccupied(now = Date.now()): boolean {
  return current.maintenanceOccupied === true && current.checkedAt > 0 && now - current.checkedAt <= 45_000;
}

function start(): void {
  if (polling || typeof document === 'undefined') return;
  void refreshStardewEffectiveMode();
  polling = setInterval(() => {
    if (document.visibilityState === 'visible') void refreshStardewEffectiveMode();
  }, 15_000);
}

function stop(): void {
  if (polling) clearInterval(polling);
  polling = null;
}

export function useStardewEffectiveMode(aiId?: string): StardewEffectiveModeSnapshot & { activeForRole: boolean } {
  const [snapshot, setSnapshot] = useState(current);
  useEffect(() => {
    const listener = (next: StardewEffectiveModeSnapshot) => setSnapshot(next);
    listeners.add(listener);
    start();
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshStardewEffectiveMode(); };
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
