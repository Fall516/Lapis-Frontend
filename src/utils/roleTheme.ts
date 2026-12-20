import { useEffect, useSyncExternalStore } from 'react';
import { useAppStore, type Role, type RoleThemeSchemeOverride, type Room } from '../stores/appStore';

export interface RoleThemeOption extends RoleThemeSchemeOverride {
  description?: string;
  builtIn?: boolean;
}

type CachedTheme = { name: string; data: Record<string, any> } | null;
const cache = new Map<string, CachedTheme>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function loadScheme(schemeId: string): Promise<void> {
  if (!schemeId || cache.has(schemeId)) return;
  const existing = loading.get(schemeId);
  if (existing) return existing;
  const task = import('../pages/SettingsPage').then(async ({ loadSchemesAsync, materializeThemeSchemeData }) => {
    const scheme = (await loadSchemesAsync()).find((row) => row.id === schemeId);
    cache.set(schemeId, scheme ? { name: scheme.name, data: materializeThemeSchemeData(scheme) } : null);
    notify();
  }).catch(() => { cache.set(schemeId, null); notify(); }).finally(() => loading.delete(schemeId));
  loading.set(schemeId, task);
  return task;
}

export async function loadRoleThemeOptions(): Promise<RoleThemeOption[]> {
  const { loadSchemesAsync } = await import('../pages/SettingsPage');
  return (await loadSchemesAsync()).map((scheme) => ({
    id: scheme.id,
    name: scheme.name,
    description: scheme.description,
    builtIn: scheme.builtIn,
  }));
}

export function resolveRoleThemeSchemeId(state: { currentPage: string; minimalChatMode: boolean; currentRoomId: string | null; currentAiId: string; roles: Role[]; rooms: Room[] }): string {
  const isChat = state.currentPage === 'chat' || state.minimalChatMode;
  if (!isChat) return '';
  if (state.currentRoomId) return state.rooms.find((room) => room.id === state.currentRoomId)?.themeSchemeOverride?.id || '';
  return state.roles.find((role) => role.id === state.currentAiId)?.themeSchemeOverride?.id || '';
}

/** 聊天页按当前单聊角色或群聊房间覆盖；离开聊天或未选择时立即回到全局主题。 */
export function useActiveRoleThemeData(): Record<string, any> | undefined {
  const schemeId = useAppStore(resolveRoleThemeSchemeId);
  useSyncExternalStore(subscribe, () => version, () => version);
  useEffect(() => { if (schemeId) void loadScheme(schemeId); }, [schemeId]);
  return schemeId ? cache.get(schemeId)?.data : undefined;
}

export function roleThemeValue<T>(data: Record<string, any> | undefined, key: string, fallback: T): T {
  return data && key in data ? data[key] as T : fallback;
}

export function invalidateRoleThemeScheme(schemeId?: string): void {
  if (schemeId) cache.delete(schemeId); else cache.clear();
  notify();
}
