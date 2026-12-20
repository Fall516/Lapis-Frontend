import { RotateCcw, Sparkles, X } from 'lucide-react';

export function ThinkingIndicator({
  thinking,
  recovering = false,
  paused = false,
  statusText = '',
  recoveryKey = '',
  confirmOriginalOnly = false,
}: {
  thinking: string;
  recovering?: boolean;
  paused?: boolean;
  statusText?: string;
  recoveryKey?: string;
  confirmOriginalOnly?: boolean;
}) {
  if (!thinking) {
    return (
      <div className="chat-reply-rail">
      <div
        className={`chat-pill relative inline-flex items-center gap-2 overflow-visible px-3.5 py-1.5 text-[11px] text-brown-light/55 animate-fade-in ${recovering && !paused ? 'reply-recovery-orbit' : ''}`}
        role="status"
        aria-label={statusText || '正在回应'}
      >
        {!paused && <div className="flex gap-0.5">
          <span className="w-1.5 h-1.5 rounded-full bg-lavender typing-dot" />
          <span className="w-1.5 h-1.5 rounded-full bg-lavender typing-dot" />
          <span className="w-1.5 h-1.5 rounded-full bg-lavender typing-dot" />
        </div>}
        {/* 一〇〇六批·竖排修复:statusText 在 inline-flex 里是匿名 flex 项,长中文被压缩到
            min-content(≈一个字宽)就一字一行竖排(用户实锤"从横着变成竖着的")。
            min-w-max 保住整行宽度,max-w-full+break-words 在放不下时按容器宽换行,永不竖排。 */}
        <span className="min-w-max max-w-full break-words text-left">{statusText || '正在回应…'}</span>
        {recovering && recoveryKey ? (
          <span className="ml-0.5 inline-flex items-center gap-0.5" aria-label="回复找回操作">
            <button
              type="button"
              className="inline-grid h-5 w-5 place-items-center rounded-full text-brown-light/45 transition-colors hover:bg-white/25 hover:text-brown-light/75"
              aria-label={confirmOriginalOnly ? '核对这条原回复' : '核对并重试这条回复'}
              title={confirmOriginalOnly ? '核对原回复' : '核对并重试'}
              onClick={(event) => {
                event.stopPropagation();
                window.dispatchEvent(new CustomEvent('fall-reply-retry', { detail: { key: recoveryKey } }));
              }}
            >
              <RotateCcw size={10} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="inline-grid h-5 w-5 place-items-center rounded-full text-brown-light/40 transition-colors hover:bg-white/25 hover:text-brown-light/75"
              aria-label="取消这条正在回复"
              title="取消"
              onClick={(event) => {
                event.stopPropagation();
                window.dispatchEvent(new CustomEvent('fall-reply-cancel', { detail: { key: recoveryKey } }));
              }}
            >
              <X size={11} aria-hidden="true" />
            </button>
          </span>
        ) : null}
      </div>
      </div>
    );
  }

  return (
    <div className="thinking-glass rounded-xl mx-1 mb-2 px-3.5 py-2.5 animate-fade-in">
      <div className="flex items-center gap-1.5 text-[9px] font-mono tracking-[0.28em] text-brown-light/50 mb-1">
        <Sparkles size={9} className="text-lavender/80" /> thinking
        <span className="flex gap-0.5 ml-0.5">
          <span className="w-1 h-1 rounded-full bg-lavender/70 typing-dot" />
          <span className="w-1 h-1 rounded-full bg-lavender/70 typing-dot" />
          <span className="w-1 h-1 rounded-full bg-lavender/70 typing-dot" />
        </span>
      </div>
      <div className="text-[11.5px] font-serif italic text-brown-light/70 leading-relaxed max-h-32 overflow-y-auto whitespace-pre-wrap">
        {thinking}
      </div>
    </div>
  );
}
