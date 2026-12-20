// 1106·实时语音通话 · 转写（主控硬要求③：零模型、去密、不进记忆）
//
// 与输入框麦克风完全同一条线：POST /api/relay-transcribe；有自备 API 连接才带 x-stt-* 头，
// 否则服务器走内置免费 SenseVoice；音频 Blob 只在内存、不落盘、不进 collectedMsgs/记忆；
// 这里只返回文本，调用方把它当作用户打字的一句话交给 ChatWindow.handleSend。

import type { ApiConnection } from '../../stores/appStore';

export const CALL_TRANSCRIBE_TIMEOUT_MS = 95_000;

/** 与 MessageInput 的 speechConnection 三段 fallback 完全一致（当前连接→默认→任一，均排除订阅桥）。 */
export function pickSpeechConnection(apiConnections: ReadonlyArray<ApiConnection>, currentConnection?: ApiConnection | null): ApiConnection | undefined {
  return (currentConnection?.kind !== 'subscription' ? currentConnection || undefined : undefined)
    || apiConnections.find((c) => c.kind !== 'subscription' && c.isDefault)
    || apiConnections.find((c) => c.kind !== 'subscription');
}

export class TranscribeError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export type CallTranscribeTiming = {
  via?: string;
  sttTiming?: unknown;
  requestMs: number;
  responseMs: number;
};

export async function transcribeCallSegment(
  blob: Blob,
  connection: ApiConnection | undefined,
  signal?: AbortSignal,
  onTiming?: (meta: CallTranscribeTiming) => void,
): Promise<string> {
  const headers: Record<string, string> = {
    'Content-Type': blob.type || 'application/octet-stream',
    'x-stt-mode': 'call',
  };
  if (connection) {
    headers['x-stt-base-url'] = connection.baseUrl.trim().replace(/\/+$/, '');
    headers['x-stt-api-key'] = connection.apiKey;
    headers['x-stt-model'] = connection.speechModel?.trim() || 'whisper-1';
    headers['x-stt-explicit-model'] = connection.speechModel?.trim() ? '1' : '0';
  }
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException('语音转写等待超时', 'TimeoutError')), CALL_TRANSCRIBE_TIMEOUT_MS);
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const response = await fetch('/api/relay-transcribe', { method: 'POST', headers, body: blob, signal: controller.signal });
    const headersAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const data: any = await response.json().catch(() => ({}));
    const doneAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!response.ok) throw new TranscribeError(String(data?.error || `HTTP ${response.status}`), response.status);
    try {
      onTiming?.({
        via: typeof data?.via === 'string' ? data.via : undefined,
        sttTiming: data?.sttTiming,
        requestMs: Math.max(0, headersAt - startedAt),
        responseMs: Math.max(0, doneAt - headersAt),
      });
    } catch { /* 诊断回调不影响转写结果 */ }
    return typeof data?.text === 'string' ? data.text.trim() : '';
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}
