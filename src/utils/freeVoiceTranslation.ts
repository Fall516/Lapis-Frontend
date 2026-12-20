/** Anonymous public translation, requested only by the voice transcript button.
 * Same-origin cloud forwarding; the server sends no app/model credentials to Google.
 * No role session, memory writes, automatic retry or paid fallback.
 * Availability is best effort; failure keeps the original transcript and audio.
 */
export async function translateVoiceTranscript(text: string, options: { signal?: AbortSignal; fetcher?: typeof fetch } = {}): Promise<string> {
  if (!text.trim()) throw Error('这条语音没有可翻译的文字。');
  if (Array.from(text).length > 5000) throw Error('这段文字超过免费翻译的单次长度，原文仍可查看。');
  if (options.signal?.aborted) throw Error('翻译已停止，原文仍可查看。');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 15000);
  try {
    const response = await (options.fetcher || fetch)('/api/voice-translate-free', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    });
    if (response.status === 401) throw Error('免费翻译需要先通过Fall的接入验证。');
    if (!response.ok) throw Error('免费翻译暂时不可用，稍后可重试。');
    const data: unknown = await response.json();
    const parts: unknown = Array.isArray(data) ? data[0] : undefined;
    if (!Array.isArray(parts) || !parts.length || parts.some(part => !Array.isArray(part) || typeof part[0] !== 'string' || typeof part[1] !== 'string')) {
      throw Error('暂时没有收到完整译文，原文已保留。');
    }
    if (controller.signal.aborted) throw Error('翻译已停止，原文仍可查看。');
    const compact = (value: string) => value.normalize('NFC').replace(/\s/g, '');
    if (compact(parts.map(part => part[1] as string).join('')) !== compact(text)) throw Error('暂时没有收到完整译文，原文已保留。');
    const translated = parts.map(part => part[0] as string).join('');
    if (!translated.trim()) throw Error('暂时没有收到译文，原文已保留。');
    return translated;
  } catch (error) {
    if (controller.signal.aborted) throw Error('翻译已停止或超时，稍后可重试。');
    if (error instanceof Error && /免费翻译|译文/.test(error.message)) throw error;
    throw Error('免费翻译暂时连不上，原文和语音仍可使用。');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}
