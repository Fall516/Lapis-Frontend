import { CircleAlert, CircleCheck, Layers, MessageSquarePlus, Send } from 'lucide-react';
import type { Message } from '../../types';
import { HOLD_TERMINAL_ACTION_EVENT, holdTerminalView, type HoldTerminalAction, type HoldTerminalActionDetail } from '../../utils/holdTerminal';

const LABEL: Record<HoldTerminalAction, string> = {
  resend: '重新发送', compact: '重试压缩', 'open-window': '开新窗口', dismiss: '知道了',
};
const ICON = { resend: Send, compact: Layers, 'open-window': MessageSquarePlus, dismiss: CircleCheck } as const;

/** 1112 I4：拦截到期的终态卡。结论与可点操作在前，原因代码折叠。 */
export function HoldTerminalCard({ message }: { message: Message }) {
  const notice = message.holdTerminal;
  if (!notice) return null;
  const view = holdTerminalView(notice);
  const aiId = message.aiId || 'companion';
  const fire = (action: HoldTerminalAction) => {
    const detail: HoldTerminalActionDetail = { action, aiId, messageId: message.id, requestId: notice.requestId };
    window.dispatchEvent(new CustomEvent(HOLD_TERMINAL_ACTION_EVENT, { detail }));
  };
  const resolvedText = notice.resolved === 'resent'
    ? notice.autoResend === 'claimed' ? '已交给发送流程，正在等待回复' : '已重新发送这一条'
    : notice.resolved === 'dismissed' ? '已收起' : '';
  const resendStatus = notice.autoResend === 'claimed' ? '正在准备发送这条消息；尚未确认实际发送。'
    : notice.autoResend === 'stopping' ? '正在向服务器确认停止…'
    : notice.autoResend === 'unconfirmed' ? '服务器未确认停止；这条可能已经开始发送。'
      : notice.autoResend === 'releasing' ? '自动发送还没开始，正在恢复这次认领。'
      : '';
  // 1121：与聊天流里的系统提示同一块磨砂玻璃（.chat-system-notice），不再自带琥珀/玫瑰底色；
  // 轻重只留在左上角的小图标上，文字跟随玻璃自己的前景色。
  return (
    <div data-hold-terminal={notice.kind} role="status" aria-live="polite"
      className="chat-system-notice mx-auto w-full max-w-sm px-3.5 py-3 text-[11.5px] leading-relaxed">
      <div className="flex items-start gap-2">
        <CircleAlert size={16} aria-hidden="true" data-notice-icon={view.tone}
          className={`mt-0.5 shrink-0 ${view.tone === 'retry' ? 'text-amber-700/70 dark:text-amber-200/70' : 'text-rose-600/80 dark:text-rose-300/80'}`} />
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-medium break-words">{view.title}</div>
          <div className="break-words opacity-80">{view.summary}</div>
        </div>
      </div>
      {resendStatus ? <div role="status" className="mt-2 text-right text-[10.5px] opacity-75">{resendStatus}</div> : null}
      {resolvedText ? (
        <div className="mt-2 text-right text-[10.5px] opacity-70">{resolvedText}</div>
      ) : (
        <div className="mt-2.5 flex flex-wrap justify-end gap-1.5">
          {view.actions.map((action) => {
            const Icon = ICON[action];
            const primary = action === view.actions[0] && action !== 'dismiss';
            return (
              <button key={action} type="button" onClick={() => fire(action)} aria-label={LABEL[action]}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] transition-colors ${primary
                  ? 'bg-accent text-white'
                  : 'border border-accent/25 bg-white/60 text-accent dark:bg-white/[0.06]'}`}>
                <Icon size={13} aria-hidden="true" />{LABEL[action]}
              </button>
            );
          })}
        </div>
      )}
      <details className="mt-1.5 text-[10.5px] opacity-70">
        <summary className="cursor-pointer select-none">详情</summary>
        <ul className="mt-1 space-y-0.5">{view.detail.map((line) => <li key={line} className="break-words">{line}</li>)}</ul>
      </details>
    </div>
  );
}
