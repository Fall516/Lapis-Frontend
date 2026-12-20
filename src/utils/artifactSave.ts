/**
 * 文件卡“下载”三级回退（照 utils/backupTask.ts saveBackupFile 的写法）：
 *   1. showSaveFilePicker —— 桌面 Chromium 直接存到用户选的位置；
 *   2. navigator.share({ files }) —— iOS/Android PWA 弹系统分享面板，可“存储到文件”；
 *   3. a.download —— 其它浏览器的传统下载（由调用方注入，内容一律惰性 octet-stream）。
 * 用户取消（AbortError）立即停止，不再降级弹第二个面板。
 * 必须在用户点击的同一事件里调用：没有保存面板时，第 2 级之前不能有任何 await，
 * 否则 iOS 会因失去“用户激活”拒绝 share。
 */

export type ArtifactSaveResult = 'saved' | 'shared' | 'downloaded' | 'cancelled';

export interface ArtifactSaveEnv {
  showSaveFilePicker?: (options: unknown) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>;
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: { files: File[]; title?: string }) => Promise<void>;
}

/**
 * 保存/分享时用的 MIME：可执行类型（HTML/SVG/XML/JS）一律降为 text/plain，
 * 文件名保留原扩展名；系统拿到的是一份文字文件，不会在本源里被当页面打开。
 */
export function inertArtifactMime(mime: string): string {
  const base = String(mime || '').split(';')[0].trim().toLowerCase();
  if (!base || /html|svg|xml|javascript|ecmascript/.test(base)) return 'text/plain';
  return base;
}

function extensionOf(name: string): string | null {
  return String(name || '').toLowerCase().match(/(\.[a-z0-9]{1,12})$/)?.[1] || null;
}

function isAbort(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError';
}

export function defaultArtifactSaveEnv(): ArtifactSaveEnv {
  const w = (typeof window !== 'undefined' ? window : {}) as { showSaveFilePicker?: ArtifactSaveEnv['showSaveFilePicker'] };
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as Navigator & { canShare?: ArtifactSaveEnv['canShare']; share?: ArtifactSaveEnv['share'] };
  return {
    showSaveFilePicker: typeof w.showSaveFilePicker === 'function' ? w.showSaveFilePicker.bind(w) : undefined,
    canShare: typeof nav.canShare === 'function' ? nav.canShare.bind(nav) : undefined,
    share: typeof nav.share === 'function' ? nav.share.bind(nav) : undefined,
  };
}

export async function saveArtifactWithFallback(
  artifact: { name: string; mime: string; body: string },
  anchorDownload: () => void,
  env: ArtifactSaveEnv = defaultArtifactSaveEnv(),
): Promise<ArtifactSaveResult> {
  const mime = inertArtifactMime(artifact.mime);
  const blob = new Blob([artifact.body], { type: mime });
  if (env.showSaveFilePicker) {
    try {
      const ext = extensionOf(artifact.name);
      const handle = await env.showSaveFilePicker({
        suggestedName: artifact.name,
        ...(ext ? { types: [{ description: '角色生成的文件', accept: { [mime]: [ext] } }] } : {}),
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return 'saved';
    } catch (error) {
      if (isAbort(error)) return 'cancelled';
      // 类型不被接受、权限被拒等：继续降级到分享 / 传统下载。
    }
  }
  if (env.share && env.canShare) {
    try {
      const file = new File([blob], artifact.name, { type: mime });
      if (env.canShare({ files: [file] })) {
        await env.share({ files: [file], title: artifact.name });
        return 'shared';
      }
    } catch (error) {
      if (isAbort(error)) return 'cancelled';
    }
  }
  anchorDownload();
  return 'downloaded';
}
