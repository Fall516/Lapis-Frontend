const GAME_OVERLAY_QUERY_KEY = 'game-overlay';

export type NativeGameOverlayMessage =
  | { kind: 'screenshot'; dataUrl: string; receiverId?: string }
  | { kind: 'ready'; detail: string }
  | { kind: 'error'; detail: string }
  | { kind: 'click-through'; enabled: boolean }
  | { kind: 'opacity'; value: number }
  | { kind: 'unknown' };

type WebViewBridge = {
  postMessage: (message: string) => void;
  addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
  removeEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
};

export function isGameOverlayShell(search?: string): boolean {
  const raw = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  try {
    return new URLSearchParams(raw).get(GAME_OVERLAY_QUERY_KEY) === '1';
  } catch {
    return false;
  }
}

export function gameOverlayBridge(): WebViewBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as Window & { chrome?: { webview?: WebViewBridge } }).chrome?.webview;
  return bridge || null;
}

export function parseNativeGameOverlayMessage(value: unknown): NativeGameOverlayMessage {
  if (typeof value !== 'string') return { kind: 'unknown' };
  const scoped = /^pgy-overlay-screenshot:([a-z0-9-]+):(data:image\/(?:jpeg|png|webp);base64,.*)$/i.exec(value);
  if (scoped) return { kind: 'screenshot', receiverId: scoped[1], dataUrl: scoped[2] };
  if (/^data:image\/(?:jpeg|png|webp);base64,/i.test(value)) return { kind: 'screenshot', dataUrl: value };
  if (value === 'pgy-overlay-click-through:on') return { kind: 'click-through', enabled: true };
  if (value === 'pgy-overlay-click-through:off') return { kind: 'click-through', enabled: false };
  if (value.startsWith('pgy-overlay-opacity:')) {
    const parsed = Number(value.slice('pgy-overlay-opacity:'.length));
    return Number.isFinite(parsed) && parsed >= 0.4 && parsed <= 1
      ? { kind: 'opacity', value: parsed }
      : { kind: 'unknown' };
  }
  if (value.startsWith('pgy-overlay-ready:')) return { kind: 'ready', detail: value.slice('pgy-overlay-ready:'.length) };
  if (value.startsWith('pgy-overlay-error:')) return { kind: 'error', detail: value.slice('pgy-overlay-error:'.length) };
  return { kind: 'unknown' };
}

export async function gameScreenshotFileFromDataUrl(dataUrl: string): Promise<File> {
  if (!/^data:image\/(?:jpeg|png|webp);base64,/i.test(dataUrl)) throw new Error('截图数据格式不正确');
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  if (!blob.size || !blob.type.startsWith('image/')) throw new Error('截图内容为空');
  const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
  return new File([blob], `game-screen-${Date.now()}.${ext}`, { type: blob.type, lastModified: Date.now() });
}

function waitForVideoFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer = window.setTimeout(() => finish(new Error('没有取得可用画面')), 5000);
    video.onloadeddata = () => requestAnimationFrame(() => finish());
    video.onerror = () => finish(new Error('画面读取失败'));
    void video.play().catch(() => { /* loadeddata 仍可能正常到达 */ });
  });
}

export async function captureDisplayScreenshot(): Promise<File> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('这个浏览器没有提供屏幕截图能力');
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await waitForVideoFrame(video);
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    if (!sourceWidth || !sourceHeight) throw new Error('没有取得可用画面');
    const scale = Math.min(1, 1920 / sourceWidth, 1080 / sourceHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('截图画布不可用');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!blob) throw new Error('截图生成失败');
    return new File([blob], `game-screen-${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}
