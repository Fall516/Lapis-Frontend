import { useState } from 'react';
import { ExternalLink, Link2, Loader2, RotateCcw } from 'lucide-react';
import { getAppAccessKey } from '../../utils/appKey';
import { previewDomain, type LinkPreviewData } from '../../utils/linkPreview';

type CardState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; preview: LinkPreviewData }
  | { status: 'error'; message: string };

export function LinkPreviewCards({ urls, isUser, avatarSize }: { urls: string[]; isUser: boolean; avatarSize: number }) {
  const [states, setStates] = useState<Record<string, CardState>>({});

  const load = async (url: string) => {
    if (!getAppAccessKey()) {
      setStates((old) => ({ ...old, [url]: { status: 'error', message: '先到“设置 → 系统体检”填一次接入密钥' } }));
      return;
    }
    setStates((old) => ({ ...old, [url]: { status: 'loading' } }));
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch('/api/link-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
        signal: controller.signal,
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.preview) throw new Error(String(body?.msg || '这个链接暂时无法预览'));
      setStates((old) => ({ ...old, [url]: { status: 'ready', preview: body.preview as LinkPreviewData } }));
    } catch (error) {
      const message = error instanceof DOMException && error.name === 'AbortError'
        ? '读取超时，可以稍后再试'
        : error instanceof Error ? error.message : '这个链接暂时无法预览';
      setStates((old) => ({ ...old, [url]: { status: 'error', message: message.slice(0, 120) } }));
    } finally { window.clearTimeout(timer); }
  };

  return (
    <div
      className={`mt-1.5 flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start'}`}
      style={isUser ? { paddingRight: avatarSize + 10 } : { paddingLeft: avatarSize + 10 }}
      aria-label="链接信息"
    >
      {urls.map((url) => {
        const state = states[url] || { status: 'idle' as const };
        const domain = previewDomain(url);
        if (state.status === 'idle' || state.status === 'loading') {
          return (
            <button
              key={url}
              type="button"
              disabled={state.status === 'loading'}
              onClick={() => void load(url)}
              className="inline-flex max-w-[78%] items-center gap-1.5 rounded-full border border-accent/12 bg-white/45 dark:bg-[#1c1a17]/45 px-2.5 py-1 text-[9.5px] text-brown-light/65 backdrop-blur-sm active:opacity-75 disabled:opacity-60"
              title="只读取网页标题和摘要，不会调用AI"
            >
              {state.status === 'loading' ? <Loader2 size={10} className="animate-spin" /> : <Link2 size={10} />}
              <span className="truncate">{state.status === 'loading' ? `正在读取 ${domain}` : `查看 ${domain} 的链接信息`}</span>
            </button>
          );
        }
        if (state.status === 'error') {
          return (
            <div key={url} className="max-w-[78%] rounded-xl border border-rose-warm/15 bg-white/40 dark:bg-[#1c1a17]/40 px-2.5 py-2 text-[9.5px] leading-relaxed text-brown-light/60 backdrop-blur-sm">
              <div>{state.message}</div>
              <button type="button" onClick={() => void load(url)} className="mt-1 inline-flex items-center gap-1 text-accent/75">
                <RotateCcw size={9} /> 再试一次
              </button>
            </div>
          );
        }
        const preview = state.preview;
        return (
          <div key={url} className="w-[min(72vw,310px)] max-w-[78%] rounded-2xl border border-accent/14 bg-white/62 dark:bg-[#1c1a17]/62 px-3 py-2.5 shadow-sm backdrop-blur-md">
            <div className="flex items-center gap-1.5 text-[8.5px] tracking-wide text-brown-light/45">
              <Link2 size={9} /><span className="truncate">{preview.siteName || preview.domain}</span>
            </div>
            <div className="mt-1 line-clamp-2 break-words text-[11px] font-medium leading-snug text-brown dark:text-[#e4ddd4]">{preview.title}</div>
            {preview.description && <div className="mt-1 line-clamp-3 break-words text-[9.5px] leading-relaxed text-brown-light/60">{preview.description}</div>}
            <a href={preview.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[9px] text-accent/75">
              打开原链接 <ExternalLink size={9} />
            </a>
          </div>
        );
      })}
    </div>
  );
}
