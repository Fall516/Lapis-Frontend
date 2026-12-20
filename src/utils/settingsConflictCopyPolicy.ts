// 设置冲突副本的重试与限流规则（纯函数，测试直接调用；本机记录由 settingsCloudBackup 读写）。

/** 云端副本空间已满：服务器保留现有副本并拒收新副本，重试只会重复被拒。 */
export const CONFLICT_COPY_SPACE_FULL_STATUS = 507;
/** 同一次冲突里，自动副本之间至少隔一天；手动保存不受限。 */
export const AUTO_CONFLICT_COPY_GAP_MS = 24 * 3600 * 1000;
export const CONFLICT_COPY_RETRY_MAX_MS = 30 * 60 * 1000;

export type AutoConflictCopyRecord = { since: number; at: number };

export function conflictCopyUploadRetryable(kind: string, status?: number): boolean {
  return kind === 'network' && status !== 401 && status !== 403 && status !== CONFLICT_COPY_SPACE_FULL_STATUS;
}

export function conflictCopySaveRetryable(status: number): boolean {
  if (status === CONFLICT_COPY_SPACE_FULL_STATUS) return false;
  return status === 408 || status === 429 || status >= 500;
}

/** record 是本机最近一次确认保存（或因空间已满被拒）的副本；本机时钟倒退时放行一次，免得自动副本被卡住。 */
export function autoConflictCopyDue(record: AutoConflictCopyRecord | null, conflictSince: number, now: number): boolean {
  if (!record || record.since !== conflictSince || record.at > now) return true;
  return now - record.at >= AUTO_CONFLICT_COPY_GAP_MS;
}

export function conflictCopyRetryDelay(failures: number, baseMs: number): number {
  return Math.min(baseMs * 2 ** Math.max(0, failures), CONFLICT_COPY_RETRY_MAX_MS);
}
