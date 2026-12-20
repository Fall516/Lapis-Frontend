import { Fragment, useState, type ReactNode } from 'react';
import { splitStickerContent } from '../../utils/stickerFormat';

function StickerImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  return failed
    ? <span data-sticker-load-error className="inline-flex max-w-full flex-col gap-1 rounded-lg border border-brown-light/15 px-3 py-2 align-middle text-xs">
        <span>{alt || '表情包'}</span>
        <button type="button" className="text-accent" onClick={() => { setAttempt((value) => value + 1); setFailed(false); }}>图片未加载，点击重试</button>
      </span>
    : <img key={attempt} src={attempt ? `${src}?sticker_retry=${attempt}` : src} alt={alt || '表情包'} title={alt} loading="lazy" decoding="async" data-chat-sticker
        className="inline-block h-auto max-h-40 max-w-[min(160px,100%)] object-contain align-middle rounded-lg mx-1 my-2"
        onError={() => setFailed(true)} />;
}

export function StickerContent({ text, renderText = (value) => value }: { text: string; renderText?: (value: string) => ReactNode }) {
  return <>{splitStickerContent(text).map((part, i) => part.type === 'text'
    ? <Fragment key={i}>{renderText(part.text)}</Fragment>
    : <StickerImage key={`${i}:${part.src}`} src={part.src} alt={part.alt} />)}</>;
}
