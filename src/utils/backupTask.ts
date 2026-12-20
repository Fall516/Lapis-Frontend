import { useSyncExternalStore } from 'react';
import type { RoleExportFile } from './roleTransfer';

export type BackupTaskKind = 'full-export' | 'full-import' | 'role-export' | 'role-import';
export type BackupTaskPhase = 'idle' | 'running' | 'ready' | 'done' | 'failed';

export interface BackupTaskSnapshot {
  id: number;
  kind: BackupTaskKind | null;
  phase: BackupTaskPhase;
  title: string;
  detail: string;
  startedAt: number;
  roleId?: string;
  filename?: string;
  blob?: Blob;
  summary?: string;
  needsReload?: boolean;
  result?: any;
}

const idle: BackupTaskSnapshot = {
  id: 0, kind: null, phase: 'idle', title: '', detail: '', startedAt: 0,
};
let snapshot = idle;
let nextId = 1;
let saving = false;
let fullExportCancel: { id: number; controller: AbortController } | null = null;
const listeners = new Set<() => void>();

function publish(next: BackupTaskSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function patch(id: number, change: Partial<BackupTaskSnapshot>): void {
  if (snapshot.id !== id) return;
  publish({ ...snapshot, ...change });
}

function reserve(kind: BackupTaskKind, title: string, detail: string, roleId?: string): number | null {
  // ready 里还握着刚生成的 Blob；覆盖它会让用户白等。先保存或关闭，才允许下一单。
  if (snapshot.phase === 'running' || snapshot.phase === 'ready') return null;
  const id = nextId++;
  publish({ id, kind, phase: 'running', title, detail, startedAt: Date.now(), roleId });
  return id;
}

export function subscribeBackupTask(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getBackupTaskSnapshot(): BackupTaskSnapshot {
  return snapshot;
}

export function useBackupTask(): BackupTaskSnapshot {
  return useSyncExternalStore(subscribeBackupTask, getBackupTaskSnapshot, getBackupTaskSnapshot);
}

export function dismissBackupTask(): void {
  if (snapshot.phase === 'running') return;
  publish(idle);
}

function busyFailureMessage(): string {
  return snapshot.phase === 'ready' ? '上一份备份已经打包好，请先保存或关闭它' : '已有备份任务正在后台进行';
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 1 : 2)} MB`;
}

function elapsedText(startedAt: number): string {
  const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  return `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
}

export function startFullBackupExport(): { ok: boolean; error?: string } {
  const id = reserve('full-export', '正在导出全部数据', '正在同时读取本机与服务器数据…');
  if (id == null) return { ok: false, error: busyFailureMessage() };
  const controller = new AbortController();
  fullExportCancel = { id, controller };
  const startedAt = Date.now();
  void (async () => {
    try {
      const [{ exportAllData }, { prepareBackupArchive }, { bjDetailedFileStamp }] = await Promise.all([
        import('./cache'), import('./backupArchive'), import('./bjTime.ts'),
      ]);
      const progress = (detail: string) => { if (!controller.signal.aborted) patch(id, { detail }); };
      controller.signal.throwIfAborted();
      const jsonBlob = await exportAllData(progress, controller.signal);
      const archive = await prepareBackupArchive(jsonBlob, progress, { speedFirst: true, signal: controller.signal });
      controller.signal.throwIfAborted();
      // 单扩展名：时间戳已含「年/月/日/时/分/秒」，不再叠 .json.gz 双扩展名（iPhone 会把它拆成两份文件）。
      const filename = `Lapis-${bjDetailedFileStamp()}${archive.compressed ? '.gz' : '.json'}`;
      const elapsed = elapsedText(startedAt);
      const summary = archive.compressed
        ? `耗时 ${elapsed}；已压缩：${megabytes(archive.rawBytes)} → ${megabytes(archive.savedBytes)}`
        : archive.compressionSkippedReason === 'low-benefit'
          ? `耗时 ${elapsed}；快速导出 ${megabytes(archive.savedBytes)}（原图已压缩，已跳过低收益二次压缩，内容不减少）`
          : `耗时 ${elapsed}；文件大小 ${megabytes(archive.savedBytes)}`;
      patch(id, {
        phase: 'ready', title: '全部数据已经打包好',
        detail: '点“一键保存”交给 iPhone 文件/分享面板；离开备份页也不会丢。',
        blob: archive.blob, filename, summary,
      });
    } catch (error: any) {
      patch(id, { phase: 'failed', title: controller.signal.aborted ? '全部数据导出已取消' : '全部数据导出失败', detail: error?.message || '导出失败，请重试' });
    } finally {
      if (fullExportCancel?.id === id) fullExportCancel = null;
    }
  })();
  return { ok: true };
}

export function cancelFullBackupExport(): void {
  const current = fullExportCancel;
  if (!current || current.id !== snapshot.id || snapshot.kind !== 'full-export' || snapshot.phase !== 'running') return;
  patch(current.id, { detail: '正在取消导出，等待当前读取结束；原数据不会改动。' });
  current.controller.abort(new Error('已取消导出；原数据未改动，可以重新导出。'));
}

export function startFullBackupImport(data: Record<string, any>, filename: string): { ok: boolean; error?: string } {
  const id = reserve('full-import', '正在恢复全部数据', `正在导入「${filename}」；请等恢复完成后再继续聊天或修改设置。`);
  if (id == null) return { ok: false, error: busyFailureMessage() };
  void (async () => {
    try {
      const { importAllData } = await import('./cache');
      const result = await importAllData(data, (detail) => patch(id, { detail }));
      patch(id, {
        phase: 'done', title: result.errors.length ? '备份已部分恢复' : '备份恢复完成',
        detail: (result.errors.length
          ? `已导入 ${result.imported} 条；${result.errors.join('；')}`
          : `已导入 ${result.imported} 条。角色与设置已载入；刷新可重新载入各页面和聊天记录。`)
          + (result.warnings?.length ? ` 提醒：${result.warnings.join('；')}` : ''),
        result, needsReload: result.imported > 0,
      });
    } catch (error: any) {
      patch(id, { phase: 'failed', title: '备份恢复失败', detail: error?.message || '导入失败，当前数据没有被清空' });
    }
  })();
  return { ok: true };
}

export function startRoleBackupExport(roleId: string, roleName: string): { ok: boolean; error?: string } {
  const id = reserve('role-export', `正在导出「${roleName}」`, '正在并行读取聊天、记忆、头像和全部角色功能…', roleId);
  if (id == null) return { ok: false, error: busyFailureMessage() };
  void (async () => {
    try {
      const { buildRoleExport } = await import('./roleTransfer');
      const ready = await buildRoleExport(roleId, (detail) => patch(id, { detail }));
      patch(id, {
        phase: 'ready', title: `「${roleName}」完整角色包已打好`,
        detail: '点“一键保存”保存角色包；头像、聊天原图、记忆和角色功能数据都在里面。',
        blob: ready.blob, filename: ready.filename,
        summary: ready.compressed
          ? `已压缩：${megabytes(ready.rawBytes)} → ${megabytes(ready.savedBytes)}`
          : `文件大小 ${megabytes(ready.savedBytes)}`,
      });
    } catch (error: any) {
      patch(id, { phase: 'failed', title: `「${roleName}」导出失败`, detail: error?.message || '角色包没有生成' });
    }
  })();
  return { ok: true };
}

export function startRoleBackupImport(
  data: RoleExportFile,
  target: { mode: 'new' } | { mode: 'existing'; roleId: string },
): { ok: boolean; error?: string } {
  const label = data.role?.name || '角色';
  const id = reserve('role-import', `正在导入「${label}」`, '正在恢复聊天、记忆与角色功能；可以先去其他页面。');
  if (id == null) return { ok: false, error: busyFailureMessage() };
  void (async () => {
    try {
      const { importRole } = await import('./roleTransfer');
      const result = await importRole(data, target, (detail) => patch(id, { detail }));
      patch(id, {
        phase: 'done', title: result.errors.length ? '角色数据已部分导入' : `「${result.targetRoleName || label}」导入完成`,
        detail: result.errors.length
          ? `聊天 ${result.chat} 条、记忆 ${result.memory} 条；${result.errors.join('；')}`
          : `聊天 ${result.chat} 条、记忆 ${result.memory} 条、功能数据 ${result.tableRows} 条已恢复。`,
        result,
      });
    } catch (error: any) {
      patch(id, { phase: 'failed', title: `「${label}」导入失败`, detail: error?.message || '导入没成功，原数据没有被清空' });
    }
  })();
  return { ok: true };
}

export async function saveReadyBackup(): Promise<'saved' | 'cancelled' | 'unavailable'> {
  const current = snapshot;
  if (saving || current.phase !== 'ready' || !current.blob || !current.filename) return 'unavailable';
  saving = true;
  patch(current.id, { detail: '正在打开系统保存面板…' });
  try {
    const result = await saveBackupFile(current.blob, current.filename);
    if (result === 'cancelled') {
      patch(current.id, { detail: '已取消保存；备份仍在这里，随时可以再点一次。' });
      return 'cancelled';
    }
    if (current.kind === 'full-export') {
      const { markManualExportNow } = await import('./backupFreshness');
      markManualExportNow();
      window.dispatchEvent(new Event('pgy-manual-backup-saved'));
    }
    patch(current.id, {
      phase: 'done', title: current.kind === 'role-export' ? '角色包已交给系统保存' : '全部数据备份已交给系统保存',
      detail: current.filename, blob: undefined, needsReload: false,
    });
    return 'saved';
  } finally {
    saving = false;
  }
}

// 保存必须由用户点击触发，才能可靠打开 iOS 分享/文件面板；打包阶段则完全在后台进行。
async function saveBackupFile(blob: Blob, filename: string): Promise<'saved' | 'shared' | 'downloaded' | 'cancelled'> {
  const w = window as any;
  const compressed = filename.endsWith('.gz');
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: filename,
        types: compressed
          ? [{ description: '压缩 JSON 备份', accept: { 'application/gzip': ['.gz'] } }]
          : [{ description: 'JSON 备份', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return 'saved';
    } catch (error: any) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    const file = new File([blob], filename, { type: blob.type || (compressed ? 'application/gzip' : 'application/json') });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    }
  } catch (error: any) {
    if (error?.name === 'AbortError') return 'cancelled';
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
