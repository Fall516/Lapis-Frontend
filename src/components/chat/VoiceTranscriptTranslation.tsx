import { useEffect, useRef, useState } from 'react';

export function VoiceTranscriptTranslation({ text }: { text: string }) {
  const [translation, setTranslation] = useState('');
  const [showing, setShowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    const owner = ++generation.current;
    setTranslation(''); setShowing(false); setBusy(false); setError('');
    return () => { if (generation.current === owner) generation.current++; active.current?.abort(); active.current = null; };
  }, [text]);
  const translate = async () => {
    if (active.current) return;
    if (translation) { setShowing(value => !value); return; }
    const owner = generation.current;
    const controller = new AbortController();
    active.current = controller;
    const valid = () => generation.current === owner && active.current === controller && !controller.signal.aborted;
    setBusy(true); setError('');
    try {
      const { translateVoiceTranscript } = await import('../../utils/freeVoiceTranslation');
      if (!valid()) return;
      const result = await translateVoiceTranscript(text, { signal: controller.signal });
      if (valid()) { setTranslation(result); setShowing(true); }
    } catch (cause) {
      if (valid()) setError(cause instanceof Error ? cause.message : '免费翻译暂不可用。');
    } finally {
      if (valid()) setBusy(false);
      if (active.current === controller) active.current = null;
    }
  };
  return <div className="mt-2 border-t border-accent/10 pt-1.5">
    <button type="button" onClick={() => void translate()} disabled={busy}
      className="min-h-7 text-[10px] text-accent/80 disabled:opacity-50"
      title="免费机器翻译，经Fall云端把这段文字发送给Google翻译；不使用你的模型额度。"
      aria-expanded={showing} aria-label={showing ? '收起中文译文' : '翻译语音文字为中文'}>
      {busy ? '翻译中…' : showing ? '收起译文' : translation ? '显示中文译文' : error ? '重试中文翻译' : '翻译成中文'}
    </button>
    {showing && <div className="mt-1 whitespace-pre-wrap text-[10.5px] leading-relaxed text-brown-light/90" lang="zh-CN" data-voice-translation>{translation}</div>}
    {error && <div role="status" className="mt-1 text-[10px] leading-relaxed text-rose-warm/85">{error}</div>}
  </div>;
}
