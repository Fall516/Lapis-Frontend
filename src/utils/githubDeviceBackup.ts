// GitHub 整站灾备的“当前设备”车道：与手动完整导出共用 exportAllData，因此浏览器里服务器
// 看不到的聊天原图、录音、主题底图、相册、书、角色/API/功能开关也能进入同一代灾备。
// 上传到服务器后会逐块 AES-256-GCM 加密，GitHub 只保存密文。
import { exportAllData } from './cache';
import { prepareBackupArchive } from './backupArchive';
import { bjDetailedFileStamp } from './bjTime';
import { getAppAccessKey } from './appKey';

const CHUNK_BYTES = 12 * 1024 * 1024;
const MAX_BYTES = 512 * 1024 * 1024;

async function jsonOrError(response: Response, label: string): Promise<any> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `${label}失败（HTTP ${response.status}）`);
  return data;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('当前浏览器缺少安全摘要能力，无法校验完整包');
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', buffer));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function uploadCompleteDeviceBackup(onProgress?: (stage: string) => void): Promise<{
  deviceCommit: string;
  totalBytes: number;
  chunks: number;
}> {
  const key = getAppAccessKey();
  if (!key) throw new Error('当前设备没有接入密钥，不能上传完整设备包');
  onProgress?.('正在装箱当前设备全部数据（聊天原图、录音、主题、书、角色与设置）…');
  const json = await exportAllData(onProgress);
  const archive = await prepareBackupArchive(json, onProgress, { speedFirst: true });
  if (archive.blob.size < 1 || archive.blob.size > MAX_BYTES) throw new Error('当前设备完整包超过 512MB GitHub 安全上限，请先做一次本地文件导出留存');
  const chunks = Math.ceil(archive.blob.size / CHUNK_BYTES);
  const fileName = `Lapis-${bjDetailedFileStamp()}.json${archive.compressed ? '.gz' : ''}`;
  onProgress?.(`完整包已生成，正在建立 ${chunks} 段加密上传…`);
  const started = await jsonOrError(await fetch('/api/disaster-backup/device-upload/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-peek-key': key },
    body: JSON.stringify({ fileName, compressed: archive.compressed, totalBytes: archive.blob.size, totalChunks: chunks }),
    signal: AbortSignal.timeout(30_000),
  }), '建立设备完整包上传');
  const uploadId = String(started.uploadId || '');
  if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw new Error('服务器没有返回有效的完整包上传编号');

  for (let index = 0; index < chunks; index++) {
    const part = archive.blob.slice(index * CHUNK_BYTES, Math.min(archive.blob.size, (index + 1) * CHUNK_BYTES));
    const bytes = await part.arrayBuffer();
    const checksum = await sha256Hex(bytes);
    onProgress?.(`正在校验并上传当前设备完整包 ${index + 1}/${chunks}…`);
    await jsonOrError(await fetch('/api/disaster-backup/device-upload/chunk', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-peek-key': key,
        'x-upload-id': uploadId,
        'x-chunk-index': String(index),
        'x-chunk-sha256': checksum,
      },
      body: bytes,
      signal: AbortSignal.timeout(120_000),
    }), `上传设备完整包第 ${index + 1} 段`);
  }

  onProgress?.('全部分块已到服务器，正在逐块加密并写入 GitHub 私仓…');
  const finished = await jsonOrError(await fetch('/api/disaster-backup/device-upload/finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-peek-key': key },
    body: JSON.stringify({ uploadId }),
    signal: AbortSignal.timeout(240_000),
  }), '加密保存设备完整包');
  const deviceCommit = String(finished.commit || '').trim();
  if (!/^[0-9a-f]{40}$/i.test(deviceCommit)) throw new Error('GitHub 没有返回设备完整包版本号');
  return { deviceCommit, totalBytes: Number(finished.totalBytes) || archive.blob.size, chunks };
}
