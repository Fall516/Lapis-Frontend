import { useEffect, useRef, useState } from 'react';

export function ThinkingTranslationButton({ roleId, messageId, roomId, text, onText }: {
  roleId: string; messageId: string; roomId?: string | null; text: string; onText: (translated: string | null) => void;
}) {
  const [state, setState] = useState<{ source: string; translated?: string; showing?: boolean; busy?: boolean; error?: string }>({ source: text });
  const current = useRef({ roleId, messageId, roomId, text, mounted: true });
  current.current = { roleId, messageId, roomId, text, mounted: true };
  useEffect(() => { current.current.mounted = true; return () => { current.current.mounted = false; }; }, []);
  useEffect(() => { onText(null); setState({ source: text }); }, [roleId, messageId, roomId, text]);
  async function click() {
    if (state.busy) return;
    if (state.source === text && state.translated) {
      onText(state.showing ? null : state.translated);
      setState({ ...state, showing: !state.showing });
      return;
    }
    const source = { roleId, messageId, roomId, text };
    const valid = () => current.current.mounted && current.current.roleId === source.roleId
      && current.current.messageId === source.messageId && current.current.roomId === source.roomId && current.current.text === source.text;
    setState({ source: text, busy: true });
    try {
      // Translation code and system-AI setup are downloaded only after a human click.
      const [{ translateThinking }, { resolveSystemAiConn }] = await Promise.all([
        import('../../utils/thinkingTranslation'), import('../../utils/summaryGen'),
      ]);
      if (!valid()) return;
      const translated = await translateThinking(source, { resolveConnection: () => resolveSystemAiConn(roleId), isStillValid: valid });
      if (!valid()) return;
      setState({ source: text, translated, showing: true });
      onText(translated);
    } catch (error) {
      if (valid()) setState({ source: text, error: error instanceof Error ? error.message : '翻译暂不可用。' });
    }
  }
  return <span className="ml-auto relative tracking-normal font-sans">
    <button type="button" onClick={click} disabled={!!state.busy}
      title="点击后使用系统AI翻译，可能消耗其额度；同一段译文会缓存。"
      aria-label={state.showing ? '显示thinking原文' : '翻译thinking为中文'}
      className="px-1 py-0.5 text-[10px] text-brown-light/60 hover:text-brown-light disabled:opacity-50">
      {state.busy ? '翻译中…' : state.showing ? '原文' : state.translated ? '译文' : '翻译'}
    </button>
    {state.error && <span role="status" className="absolute right-0 top-full z-10 w-52 rounded-lg bg-white/95 p-2 text-[11px] leading-relaxed text-brown-light shadow">{state.error}</span>}
  </span>;
}
