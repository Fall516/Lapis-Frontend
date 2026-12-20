// ── 二一七〇批：云端自动备份新鲜度（纯函数层，BackupPage 的卡片用） ──
// 放 utils 而不内联进页面：node 测试只能剥 .ts 类型、啃不动 .tsx 的 JSX，
// 纯逻辑放这里契约测试才能真跑（舰队既有惯例）。

/** 相对时刻。 */
export function describeBackupAge(ageMs: number): string {
  if (!Number.isFinite(ageMs) || ageMs < 0) return '时间读不出来';
  if (ageMs < 90_000) return '刚刚';
  if (ageMs < 3_600_000) return `${Math.max(1, Math.round(ageMs / 60_000))} 分钟前`;
  if (ageMs < 86_400_000) return `${Math.round(ageMs / 3_600_000)} 小时前`;
  return `${Math.round(ageMs / 86_400_000)} 天前`;
}

/** 新鲜度判色：ok=绿 warn=琥珀 bad=玫红；时间读不出保守 warn（不装绿也不吓红）。 */
export function backupAgeTone(ageMs: number, warnMs: number, badMs: number): 'ok' | 'warn' | 'bad' {
  if (!Number.isFinite(ageMs) || ageMs < 0) return 'warn';
  if (ageMs >= badMs) return 'bad';
  if (ageMs >= warnMs) return 'warn';
  return 'ok';
}

// 聊天备份跟着聊天活动走（正常一天内必有推送）；记忆快照是周任务——阈值分开定。
export const CHAT_BACKUP_WARN_MS = 48 * 3_600_000;
export const CHAT_BACKUP_BAD_MS = 7 * 86_400_000;
export const MEMORY_BACKUP_WARN_MS = 8 * 86_400_000;
export const MEMORY_BACKUP_BAD_MS = 15 * 86_400_000;

// ── 四四七〇批：手动全量导出新鲜度 ──
// 云端两条自动线只兜聊天（GitHub私仓）和记忆（周快照）；浏览器本地的设置/头像底图/角色/
// API连接/录音/书，**只有手动导出这一份保险**——但这台设备多久没导出过，此前完全无账。
// 键名刻意含 '-data-'：cache.ts 导出白名单会跳过含 '-data-' 的键、导入收尾也会清掉它们，
// 于是这枚戳永远不进备份包、不随包漂到别的设备——「这台设备上次导出」说的是本地真话
// （新设备/刚恢复完=还没导出过，语义诚实）。改这个键名前先去 cache.ts 核对这两条规则还在。
export const MANUAL_EXPORT_STAMP_KEY = 'companion-manual-export-data-at';
// 手动导出是用户驱动的最低频备份线：两周提个醒（琥珀）、一个半月催一次（玫红）。
export const MANUAL_EXPORT_WARN_MS = 14 * 86_400_000;
export const MANUAL_EXPORT_BAD_MS = 45 * 86_400_000;

/** 读这台设备上次手动全量导出的时刻（毫秒戳）；没记过/值坏/无 localStorage 环境=null。 */
export function readManualExportAt(): number | null {
  try {
    const raw = localStorage.getItem(MANUAL_EXPORT_STAMP_KEY);
    if (!raw) return null;
    const at = Number(raw);
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch { return null; }
}

/** 导出真正把文件交到用户手里之后记一笔（用户取消"另存为"不算）。 */
export function markManualExportNow(now = Date.now()): number {
  try { localStorage.setItem(MANUAL_EXPORT_STAMP_KEY, String(now)); } catch { /* 配额满等失败不拦导出 */ }
  return now;
}
