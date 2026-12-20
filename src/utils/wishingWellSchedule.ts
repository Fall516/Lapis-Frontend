import { useAppStore } from '../stores/appStore';
import { bjDayKey } from './bjTime';
import { updateMemory } from './memoryService';
import { supabase } from './supabase';
import { generateModuleEntry, resolveRoleCreativeConn } from './summaryGen';

export const WISHING_WELL_SETTINGS_KEY = 'wishing-well-settings-v1';
export const WISHING_WELL_SETTINGS_EVENT = 'wishing-well-settings-changed';

export interface RoleWellSettings {
  enabled: boolean;
  balance: number;
  paidDrawCost: number;
  lastAutoWishWeek?: string;
  lastFreeDrawAt?: string;
  /** 旧版按自然周记录的免费捞取额度，仅用于无缝迁移。 */
  lastDrawWeek?: string;
}

export type WellSettings = Record<string, RoleWellSettings>;

export const emptyWellSettings = (): RoleWellSettings => ({ enabled: false, balance: 0, paidDrawCost: 10 });

export const FREE_DRAW_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export function wishingWellWeekKey(ts = Date.now()): string {
  const day = bjDayKey(ts);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const mondayOffset = (weekday + 6) % 7;
  return bjDayKey(ts - mondayOffset * 86400000);
}

export function loadWishingWellSettings(): WellSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(WISHING_WELL_SETTINGS_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).map(([id, value]) => {
      const v = value && typeof value === 'object' ? value as Partial<RoleWellSettings> : {};
      return [id, {
        enabled: !!v.enabled,
        balance: Math.max(0, Math.floor(Number(v.balance) || 0)),
        paidDrawCost: Math.max(1, Math.floor(Number(v.paidDrawCost) || 10)),
        lastAutoWishWeek: v.lastAutoWishWeek,
        lastFreeDrawAt: v.lastFreeDrawAt,
        lastDrawWeek: v.lastDrawWeek,
      }];
    }));
  } catch { return {}; }
}

export function freeDrawRemainingMs(settings: RoleWellSettings, now = Date.now()): number {
  const lastAt = Date.parse(settings.lastFreeDrawAt || '');
  if (Number.isFinite(lastAt)) return Math.max(0, FREE_DRAW_INTERVAL_MS - (now - lastAt));
  // 旧版只记“本周已捞”：让本周状态继续生效，到下个北京周一自然迁移为七天制。
  if (settings.lastDrawWeek === wishingWellWeekKey(now)) {
    const nextMonday = Date.parse(`${wishingWellWeekKey(now + FREE_DRAW_INTERVAL_MS)}T00:00:00+08:00`);
    return Number.isFinite(nextMonday) ? Math.max(0, nextMonday - now) : FREE_DRAW_INTERVAL_MS;
  }
  return 0;
}

export function saveWishingWellSettings(value: WellSettings): void {
  try {
    localStorage.setItem(WISHING_WELL_SETTINGS_KEY, JSON.stringify(value));
    queueMicrotask(() => window.dispatchEvent(new CustomEvent(WISHING_WELL_SETTINGS_EVENT)));
  } catch { /* 隐私模式或本机空间不足时不阻断许愿 */ }
}

let weeklyRun: Promise<number> | null = null;

interface AutoDrawWish {
  [key: string]: unknown;
  id: string;
  type: 'free' | 'paid';
  text: string;
  probability: number;
  status: 'pending' | 'approved' | 'rejected' | 'fulfilled';
  audienceRoleIds: string[];
  fulfilledAt?: string;
  fulfilledBy?: string;
}

interface AutoDrawRow {
  id: string | number;
  ai_id: string;
  content: string;
  wish: AutoDrawWish;
}

function parseAutoDrawWish(row: Omit<AutoDrawRow, 'wish'>): AutoDrawRow | null {
  try {
    const parsed = JSON.parse(String(row.content || '')) as Partial<AutoDrawWish>;
    if (!parsed || !parsed.id || !parsed.text) return null;
    const status = String(parsed.status);
    return {
      ...row,
      wish: {
        ...parsed,
        id: String(parsed.id),
        type: parsed.type === 'paid' ? 'paid' : 'free',
        text: String(parsed.text).slice(0, 180),
        probability: Math.max(1, Math.min(100, Number(parsed.probability) || 50)),
        status: ['pending', 'approved', 'rejected', 'fulfilled'].includes(status)
          ? status as AutoDrawWish['status']
          : 'pending',
        audienceRoleIds: Array.isArray(parsed.audienceRoleIds) ? parsed.audienceRoleIds.map(String) : [],
        fulfilledAt: parsed.fulfilledAt,
        fulfilledBy: parsed.fulfilledBy,
      },
    };
  } catch { return null; }
}

function weightedWish(rows: AutoDrawRow[]): AutoDrawRow {
  const total = rows.reduce((sum, row) => sum + Math.max(1, row.wish.probability), 0);
  let cursor = Math.random() * total;
  return rows.find((row) => {
    cursor -= Math.max(1, row.wish.probability);
    return cursor <= 0;
  }) || rows[rows.length - 1];
}

/**
 * 每周自主仪式：App 启动、回前台和开关刚打开时自动检查。
 * 角色各自拥有一次自主许愿与一次免费捞取；两者都不需要用户点击。
 * 用户手动让角色许愿、花日安额外捞取走另一条入口，永远不会占用这两份自动额度。
 */
export function runWeeklyAutoWishes(): Promise<number> {
  if (weeklyRun) return weeklyRun;
  weeklyRun = (async () => {
    const app = useAppStore.getState();
    const week = wishingWellWeekKey();
    let completed = 0;
    const initialSettings = loadWishingWellSettings();
    const activeRoles = app.roles.filter((role) => initialSettings[role.id]?.enabled);
    if (!activeRoles.length) return 0;

    let pool: AutoDrawRow[] = [];
    if (activeRoles.some((role) => freeDrawRemainingMs(initialSettings[role.id]) <= 0)) {
      const { data: poolData } = await supabase.from('companion_memory')
        .select('id, ai_id, content')
        .eq('category', 'companion_wish_pool')
        .eq('archived', false)
        .order('created_at', { ascending: false })
        .limit(300);
      pool = ((poolData || []) as Array<Omit<AutoDrawRow, 'wish'>>)
        .map(parseAutoDrawWish)
        .filter((row): row is AutoDrawRow => !!row);
    }

    for (const role of activeRoles) {
      const settings = loadWishingWellSettings();
      const current = settings[role.id] || emptyWellSettings();
      if (!current.enabled) continue;

      if (current.lastAutoWishWeek !== week) {
        const conn = resolveRoleCreativeConn(role.id);
        if (conn) {
          const result = await generateModuleEntry(role.id, 'wishing-well', conn).catch(() => ({ ok: false }));
          if (result.ok) {
            const latest = loadWishingWellSettings();
            latest[role.id] = { ...emptyWellSettings(), ...(latest[role.id] || {}), lastAutoWishWeek: week };
            saveWishingWellSettings(latest);
            completed += 1;
          }
        }
      }

      const latestCurrent = loadWishingWellSettings()[role.id] || current;
      if (freeDrawRemainingMs(latestCurrent) > 0) continue;
      const candidates = pool.filter((row) => row.wish.status === 'approved'
        && row.wish.type === 'free'
        && row.wish.audienceRoleIds.includes(role.id));
      if (!candidates.length) continue;

      const chosen = weightedWish(candidates);
      const now = new Date().toISOString();
      const nextWish: AutoDrawWish = { ...chosen.wish, status: 'fulfilled', fulfilledAt: now, fulfilledBy: role.id };
      const { error } = await updateMemory(chosen.ai_id, chosen.id, { content: JSON.stringify(nextWish) });
      if (error) continue;
      chosen.wish = nextWish;
      const latest = loadWishingWellSettings();
      latest[role.id] = {
        ...emptyWellSettings(),
        ...(latest[role.id] || {}),
        lastFreeDrawAt: now,
        lastDrawWeek: undefined,
      };
      saveWishingWellSettings(latest);
      completed += 1;
    }
    return completed;
  })().finally(() => { weeklyRun = null; });
  return weeklyRun;
}
