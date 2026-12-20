import { CLIENT_ERROR_ENDPOINT } from './clientErrorReport.ts';
import { summarizeQuotaDisplayCaches } from './quotaDisplayCacheCleanup.ts';

// ── 1024·F11②：设置档案区（localStorage ~5MB）到底被什么占满 ──
// 10-23 生产只知道「已用 5.1MB、可清理 0B」，旧的用量速写早已滚出服务器 300 条环形账本，迁哪块进 IDB
// 只能猜。这里按「类」汇总（键名里的角色/消息 id 一律归并，零内容零隐私），主档再拆到顶层字段和角色子字段：
// ①设置页存储卡直接显示占用最多的几类；②接近满或启动救援没回到常态时，每次会话上报一条 k='storage'。
// 纯函数部分 storage 可注入，便于测试。

type StorageLike = Pick<Storage, 'key' | 'getItem' | 'length'>;
export interface UsageGroup { id: string; label: string; chars: number; count: number }
export interface ArchiveBreakdown { chars: number; fields: Array<{ key: string; chars: number }>; roles: number; roleFields: Array<{ key: string; chars: number }> }

const GROUPS: Array<[RegExp, string, string]> = [
  [/^fall-app$/, 'xa', '设置主档'],
  [/^persona-legacy$/, 'legacy', '人格传承'],
  [/^fall-gamecards$/, 'cards', '游戏卡库'],
  [/^gamecard-session-/, 'cardSess', '游戏卡存档'],
  [/^pgy-stable-role-layer-v1:/, 'slow', '角色慢层快照'],
  [/^roaming-data-/, 'roam', '漫游进度'],
  [/^tavo-frame-height:/, 'frameH', '消息高度缓存'],
  [/^space-tiles-v2-bad$/, 'tiles', '空间页缓存'],
  [/^pgy:(?:subquota|relayquota):/, 'quotaSnap', '额度显示快照'],
  [/-data-/, 'pageCache', '页面缓存'],
];
const FIELD_LABELS: Record<string, string> = {
  roles: '角色', presets: '预设', worldbooks: '世界书', regexScripts: '正则脚本', tokenDaily: '用量流水',
  hiddenMsgIds: '隐藏消息', collapsedMsgIds: '折叠消息', rooms: '群聊', persona: '人设', gameAssistant: '游戏卡',
  identityWorldbook: '身份世界书', roam: '漫游设置',
};
export const fieldLabel = (key: string): string => FIELD_LABELS[key] || key;

function groupOf(key: string): { id: string; label: string } {
  for (const [re, id, label] of GROUPS) if (re.test(key)) return { id, label };
  // 未登记的键只取第一段 ASCII 前缀（角色 id/名字常拼在后段，可能是中文名），其余一律 other
  const id = /^([A-Za-z][A-Za-z0-9]{0,15})(?:[-:_.]|$)/.exec(key)?.[1] || 'other';
  return { id, label: id };
}

export function groupLocalStorageUsage(storage: StorageLike): { chars: number; groups: UsageGroup[] } {
  const map = new Map<string, UsageGroup>();
  let chars = 0;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    const size = key.length + (storage.getItem(key)?.length || 0);
    chars += size;
    const g = groupOf(key);
    const row = map.get(g.id) || { ...g, chars: 0, count: 0 };
    row.chars += size; row.count += 1;
    map.set(g.id, row);
  }
  return { chars, groups: [...map.values()].sort((a, b) => b.chars - a.chars) };
}

const sizeOf = (value: unknown): number => { try { return JSON.stringify(value)?.length || 0; } catch { return 0; } };

export function breakdownSettingsArchive(raw: string | null): ArchiveBreakdown | null {
  if (!raw) return null;
  try {
    const state = (JSON.parse(raw) as { state?: Record<string, unknown> })?.state;
    if (!state || typeof state !== 'object') return null;
    const fields = Object.entries(state).map(([key, value]) => ({ key, chars: sizeOf(value) })).sort((a, b) => b.chars - a.chars);
    const roles = Array.isArray(state.roles) ? state.roles as Array<Record<string, unknown>> : [];
    const sums = new Map<string, number>();
    for (const role of roles) if (role && typeof role === 'object') {
      for (const [key, value] of Object.entries(role)) sums.set(key, (sums.get(key) || 0) + sizeOf(value));
    }
    const roleFields = [...sums].map(([key, chars]) => ({ key, chars })).sort((a, b) => b.chars - a.chars);
    return { chars: raw.length, fields, roles: roles.length, roleFields };
  } catch { return null; }
}

// localStorage 按 UTF-16 计：1 字符≈2 字节
const kb = (chars: number) => `${Math.max(1, Math.round(chars / 512))}KB`;

export function formatStorageBreakdown(usage: { chars: number; groups: UsageGroup[] }, archive: ArchiveBreakdown | null, outcome = ''): { m: string; s: string } {
  const m = `storage-breakdown${outcome ? ` rescue=${outcome}` : ''} ls≈${kb(usage.chars)} keys=${usage.groups.reduce((n, g) => n + g.count, 0)} `
    + usage.groups.slice(0, 6).map(g => `${g.id}≈${kb(g.chars)}${g.count > 1 ? `×${g.count}` : ''}`).join(' ');
  const s = archive
    ? `xa: ${archive.fields.slice(0, 5).map(f => `${f.key}≈${kb(f.chars)}`).join(' ')} | roles×${archive.roles}: ${archive.roleFields.slice(0, 5).map(f => `${f.key}≈${kb(f.chars)}`).join(' ')}`
    : '';
  return { m: m.slice(0, 200), s: s.slice(0, 220) };
}

const NEAR_FULL_CHARS = 2 * 1024 * 1024; // ≈4MB
let reported = false;

/** 启动救援结束后调用：接近满或救援没回到常态时，本会话上报一次用量分解。观测层异常一律吞掉。 */
export function reportSettingsArchiveBreakdown(outcome: string, storage?: StorageLike | null, post?: (body: string) => void): boolean {
  try {
    if (reported) return false;
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return false;
    const usage = groupLocalStorageUsage(s);
    if (outcome === 'clean' && usage.chars < NEAR_FULL_CHARS) return false;
    reported = true;
    const line = formatStorageBreakdown(usage, breakdownSettingsArchive(s.getItem('fall-app')), outcome);
    // 1024：服务器上的设置云备份停在 10-12，顺带报云保险的本机状态（绑定基线在不在、「未定论」挂了几天）。
    const unresolvedAt = Number(s.getItem('settings-cloud-unresolved-v1')) || 0;
    const cloud = `cloud=b${s.getItem('settings-cloud-base-v1') ? 1 : 0}u${unresolvedAt ? `${Math.max(0, Math.round((Date.now() - unresolvedAt) / 86_400_000))}d` : 0}`;
    let qs = '';
    try { qs = summarizeQuotaDisplayCaches(s); } catch { /* 观测层 */ }
    const body = JSON.stringify({ k: 'storage', m: line.m, s: `${cloud}${qs ? ` ${qs}` : ''} ${line.s}`.slice(0, 220), p: 'storage-breakdown', v: 'boot' });
    if (post) post(body);
    else if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
      void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
    }
    return true;
  } catch { return false; }
}

/** 仅供单元测试复位每会话一次的闸。 */
export function resetSettingsArchiveBreakdownForTest(): void { reported = false; }
