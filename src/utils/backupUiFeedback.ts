import type { CloudBackupResult } from './settingsCloudBackup';

export interface BackupImportResult { imported: number; errors: string[]; warnings?: string[] }

/** A new file/start error belongs to this interaction; the background task stays intact. */
export function backupImportFeedback(
  task: { kind: string | null; phase: string; result?: BackupImportResult },
  localResult: BackupImportResult | null,
  awaitingFileConfirmation: boolean,
): BackupImportResult | null {
  if (localResult) return localResult;
  if (awaitingFileConfirmation) return null;
  return task.kind === 'full-import' && task.phase === 'done' ? task.result ?? null : null;
}

/** A skipped request is not confirmation that the user's current settings were saved. */
export function settingsBackupFeedback(result: CloudBackupResult): string {
  if (!result.ok) return `⚠️ ${result.error || '设置备份失败，请重试'}`;
  if (result.skipped !== undefined) {
    switch (result.skipped) {
      case 'cooldown': return '刚备份过，本次已跳过；当前改动尚未确认写入。';
      case 'restoring': return '正在恢复备份，本次设置备份已让路；恢复完成后再试。';
      case 'busy': return '已有设置备份正在进行，本次未单独写入；请稍后确认结果。';
      case 'superseded-by-restore': return '新的恢复操作已接手，本次设置备份未获确认；恢复完成后再试。';
      default: return '本次设置备份已跳过，尚未确认写入；请稍后查看备份状态。';
    }
  }
  if (typeof result.bytes !== 'number' || !Number.isSafeInteger(result.bytes) || result.bytes < 0) {
    return '服务器尚未完整确认本次设置备份，请稍后查看备份状态。';
  }
  return `✅ 设置档已存到服务器（${Math.round(result.bytes / 1024)}KB）`;
}
