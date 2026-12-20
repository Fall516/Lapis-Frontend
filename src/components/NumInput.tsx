import { useEffect, useRef, useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { resolveNumInputBlur } from '../utils/numInputBehavior';

// 数字输入框通病根治（2026-07-10 用户点名，二〇二六〇九一一批按新要求补强）：
// 老写法 value={数字} + onChange 里"非数字就不更新"，导致把内容删空的瞬间旧值立刻顶回来——
// "30 删成 3，3 永远删不掉"。
// 这里在聚焦期间用本地字符串草稿：允许空着、允许中间态("1."、"-")，打字过程中不提交；
// 失焦时才提交：填了有效数字 → onNum；留空或非法 → 回退显示外部当前值（用户旧值不动）并轻提示。
export function NumInput({ value, onNum, ...rest }: { value: number; onNum: (v: number) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [draft, setDraft] = useState<string | null>(null); // null = 没在编辑，直接显示外部值
  const [hint, setHint] = useState<{ text: string; x: number; y: number } | null>(null);
  const focused = useRef(false);
  const edited = useRef(false);
  // 外部值变了（点了±按钮/滑杆/切模式）→ 没在打字就放弃草稿跟随外部；正在打字但还没动过键盘 → 草稿同步新外部值
  useEffect(() => {
    if (!focused.current) setDraft(null);
    else if (!edited.current) setDraft(String(value));
  }, [value]);
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), 2400);
    return () => clearTimeout(timer);
  }, [hint]);
  return (
    <>
      <input
        {...rest}
        // 一八九批：type="number" 在 iOS 上删首位/清空行为诡异("14改不成8")——改 text+inputMode，
        // 数字键盘照常弹，编辑行为回归普通文本框，草稿逻辑不变。
        type="text" inputMode="decimal"
        value={draft !== null ? draft : String(value)}
        onFocus={(e) => { focused.current = true; edited.current = false; setDraft(String(value)); rest.onFocus?.(e); }}
        onChange={(e) => { edited.current = true; setDraft(e.target.value); }}
        onBlur={(e) => {
          focused.current = false;
          const resolved = resolveNumInputBlur(draft);
          setDraft(null);
          if (resolved && resolved.value !== value) onNum(resolved.value);
          else if (!resolved) {
            const rect = e.currentTarget.getBoundingClientRect();
            setHint({ text: '这里要填数字，已恢复原值', x: rect.left + rect.width / 2, y: rect.bottom + 6 });
          }
          rest.onBlur?.(e);
        }}
      />
      {hint && typeof document !== 'undefined' && createPortal(
        <div
          role="status"
          aria-live="polite"
          className="pgy-num-hint fixed z-[220] -translate-x-1/2 px-2.5 py-1.5 rounded-lg modal-sheet backdrop-blur-xl border modal-line text-brown dark:text-[#e4ddd4] text-[11px] leading-snug pointer-events-none whitespace-nowrap"
          style={{ left: hint.x, top: hint.y }}
        >
          {hint.text}
        </div>,
        document.body,
      )}
    </>
  );
}
