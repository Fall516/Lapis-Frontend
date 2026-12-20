import { reportStorageFailure, setLocalStorageWithCacheRecovery } from './storageFailure.ts';
import type { CompactNavPosition } from './compactNavPosition.ts';

export interface CompactUiPreferences {
  compactBottomNav?: boolean;
  compactNavPosition?: CompactNavPosition | null;
  compactNavShortcuts?: string[];
}

export const COMPACT_UI_PREFERENCES_KEY = 'pgy-compact-ui-preferences-v1';
// 仅保存页面 ID，即使全部空间入口都选中也只是少量文本；留出后续新增入口的余量。
export const MAX_COMPACT_NAV_SHORTCUTS = 48;

type CompactPreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function normalizePosition(value: unknown): CompactNavPosition | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as { x?: unknown; y?: unknown };
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
  };
}

function normalizeShortcuts(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [...new Set(value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean))].slice(0, MAX_COMPACT_NAV_SHORTCUTS);
}

/**
 * 收纳开关很小、却不能继续和整份 App 设置共沉浮。
 * 主档因网页配额写失败时，这份几十字节的保险仍能让重开后的 UI 保持用户刚选的状态。
 */
export function readCompactUiPreferences(
  storage: Pick<Storage, 'getItem'> = localStorage,
): CompactUiPreferences {
  try {
    const raw = JSON.parse(storage.getItem(COMPACT_UI_PREFERENCES_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    const position = normalizePosition(raw.compactNavPosition);
    const shortcuts = normalizeShortcuts(raw.compactNavShortcuts);
    return {
      ...(typeof raw.compactBottomNav === 'boolean' ? { compactBottomNav: raw.compactBottomNav } : {}),
      ...(position !== undefined ? { compactNavPosition: position } : {}),
      ...(shortcuts !== undefined ? { compactNavShortcuts: shortcuts } : {}),
    };
  } catch {
    return {};
  }
}

export function saveCompactUiPreferences(
  patch: CompactUiPreferences,
  storage: CompactPreferenceStorage = localStorage,
): boolean {
  const current = readCompactUiPreferences(storage);
  const next: CompactUiPreferences = { ...current, ...patch };
  const result = setLocalStorageWithCacheRecovery(
    storage,
    COMPACT_UI_PREFERENCES_KEY,
    JSON.stringify(next),
  );
  if (!result.ok) reportStorageFailure(result.error, 'UI收纳设置', { confirmed: true, backend: 'localStorage' });
  return result.ok;
}
