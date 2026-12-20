import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Loader2, Send, X } from 'lucide-react';
import { hasQueuedOutbox, useChatStore } from '../../stores/chatStore';
import { dispatchChoiceAsUser, readChosenChoice, writeChosenChoice } from '../../utils/chatChoices';

/** 同一条消息可能有多组选项；按选项内容区分“已选”记录，避免互相覆盖。 */
export function choiceGroupKey(messageId: string, options: string[]): string {
  let hash = 5381;
  for (const ch of options.join('\u0001')) hash = ((hash * 33) ^ ch.codePointAt(0)!) >>> 0;
  return `${messageId}:${hash.toString(36)}`;
}

type ChoicesViewProps = {
  options: string[];
  chosen: string | null;
  confirming: string | null;
  pending: boolean;
  error: string;
  onPick: (option: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
};

/** 纯展示层：全部为 React 文字节点，不插 HTML、不开 iframe。 */
export function ChatChoicesView({ options, chosen, confirming, pending, error, onPick, onCancel, onConfirm }: ChoicesViewProps) {
  const locked = pending || !!chosen;
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
  return (
    <div className="min-w-0 max-w-full space-y-1.5" role="group" aria-label="回复选项" data-chat-choices={chosen ? 'chosen' : 'open'} onPointerDown={stop}>
      <div className="px-0.5 text-[10px] text-brown-light/60">{chosen ? '已选择' : '点一个选项作为你的回复'}</div>
      <div className="grid gap-1.5">
        {options.map((option, index) => {
          const selected = chosen === option;
          const active = confirming === option;
          return (
            <button
              key={`${index}:${option}`}
              type="button"
              disabled={locked}
              aria-pressed={selected || active}
              data-chat-choice={index}
              data-chat-choice-selected={selected ? true : undefined}
              onClick={(event) => { event.stopPropagation(); onPick(option); }}
              className={`flex min-h-10 w-full min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-[13px] leading-snug transition-colors ${
                selected
                  ? 'border-accent/60 bg-accent/15 text-brown dark:text-[#edf1f7]'
                  : active
                    ? 'border-accent/50 bg-accent/10 text-brown dark:text-[#edf1f7]'
                    : 'border-cream-dark/40 dark:border-white/12 bg-white/45 dark:bg-white/[0.05] text-brown dark:text-[#edf1f7] active:bg-accent/10'
              } disabled:cursor-default ${locked && !selected ? 'opacity-45' : ''}`}
            >
              <span className="min-w-0 flex-1 break-words">{option}</span>
              {selected && <Check size={14} className="shrink-0 text-accent" aria-label="已选" />}
            </button>
          );
        })}
      </div>
      {confirming && !chosen && (
        <div className="rounded-xl border border-accent/30 bg-cream-dark/12 dark:bg-white/[0.05] px-3 py-2.5" role="alertdialog" aria-label="确认发送选项" data-chat-choice-confirm>
          <div className="text-[11px] text-brown-light/70">将作为你的回复发送：</div>
          <div className="mt-1 break-words text-[13px] text-brown dark:text-[#edf1f7]" data-chat-choice-preview>「{confirming}」</div>
          <div className="mt-1 text-[10px] leading-relaxed text-brown-light/55">发送后角色会照常回复一轮，和你自己打字发送一样计入额度。</div>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={(event) => { event.stopPropagation(); onCancel(); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-3 text-[12px] text-brown-light/80 active:bg-cream-dark/25 disabled:opacity-40" data-chat-choice-cancel>
              <X size={13} />取消
            </button>
            <button type="button" disabled={pending} onClick={(event) => { event.stopPropagation(); onConfirm(); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-accent/85 px-3 text-[12px] text-white active:bg-accent disabled:opacity-60" data-chat-choice-send>
              {pending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}{pending ? '发送中' : '发送'}
            </button>
          </div>
        </div>
      )}
      {error && <div role="alert" className="px-0.5 text-[11px] text-rose-warm">{error}</div>}
    </div>
  );
}

/**
 * ```choices 围栏 → 按钮组。只给角色（assistant）消息；用户消息、找不到原消息时显示 fallback（原文件卡）。
 * 点按 → 内联确认（显示将发送的原文）→ 复用聊天输入框同一发送入口。
 */
export function ChatChoices({ options, messageId, roleId, roomId, fallback }: { options: string[]; messageId: string; roleId?: string; roomId?: string; fallback: ReactNode }) {
  const author = useChatStore((state) => {
    const message = state.messages.find((row) => row.id === messageId);
    if (!message) return 'missing';
    return message.role === 'assistant' && !message.isSystem && !message.isStreaming ? 'role' : 'other';
  });
  const storageKey = useMemo(() => choiceGroupKey(messageId, options), [messageId, options]);
  const [chosen, setChosen] = useState<string | null>(() => readChosenChoice(storageKey));
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  if (author !== 'role') return <>{fallback}</>;
  const confirm = () => {
    const text = confirming;
    if (!text || inFlight.current || chosen) return;
    inFlight.current = true;
    setPending(true);
    setError('');
    dispatchChoiceAsUser(useChatStore.getState(), (room) => hasQueuedOutbox(undefined, room), { roleId, roomId }, text)
      .then(() => {
        writeChosenChoice(storageKey, text);
        setChosen(text);
        setConfirming(null);
      })
      .catch((reason) => setError(reason instanceof Error && reason.message ? `没有发出：${reason.message}` : '没有发出，请稍后再试'))
      .finally(() => { inFlight.current = false; setPending(false); });
  };
  return (
    <ChatChoicesView
      options={options}
      chosen={chosen}
      confirming={confirming}
      pending={pending}
      error={error}
      onPick={(option) => { if (!pending && !chosen) { setError(''); setConfirming(option); } }}
      onCancel={() => setConfirming(null)}
      onConfirm={confirm}
    />
  );
}
