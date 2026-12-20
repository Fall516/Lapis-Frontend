import { RotateCw, Wifi } from 'lucide-react';

/** A quiet status inside the composer; reconnect uses the existing connection path.
 * 一〇一七批·系统提示规格统一（用户 10-16）：与聊天里「这条等得有点久，正在核对原回复」同一副面孔——
 * 居中、两侧细线、衬线斜体半透明、文字海浪式起伏（.status-wave），只换字。 */
const TEXT = '正在恢复连接';
export function ConnectionStatusLine({ visible, onRetry }: { visible: boolean; onRetry: () => void }) {
  if (!visible) return null;
  return (
    // 文本只出现一次（innerText 必须恰好是这六个字——connectionStatus1013 真机契约）；‹ › 用 CSS 伪元素画，
    // 不进文本；重试按钮保持 36×36 可点面积；整行不加竖向内边距，高度仍 ≤40px。
    <div role="status" aria-live="polite" aria-label={TEXT} className="relative z-[1] flex min-w-0 items-center justify-center gap-2.5 px-3 animate-fade-in select-none">
      <span className="h-px w-8 shrink-0 bg-brown-light/12" aria-hidden="true" />
      <span className="inline-flex min-w-0 items-center text-[10.5px] font-serif italic tracking-wide text-brown-light/38 text-center leading-relaxed">
        <Wifi size={11} aria-hidden="true" className="mr-1.5 shrink-0 opacity-60" />
        <span className="status-wave pgy-wave-brackets">
          {Array.from(TEXT).map((char, index) => (
            <span key={`${index}-${char}`} style={{ animationDelay: `${(index % 12) * 70}ms` }}>{char}</span>
          ))}
        </span>
        <button type="button" aria-label="重试连接" title="重试连接" onClick={onRetry}
          className="ml-1 inline-grid h-9 w-9 shrink-0 place-items-center rounded-full not-italic opacity-70 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
          <RotateCw size={12} aria-hidden="true" />
        </button>
      </span>
      <span className="h-px w-8 shrink-0 bg-brown-light/12" aria-hidden="true" />
    </div>
  );
}
