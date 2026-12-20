import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';

type ToggleSwitchProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  size?: 'compact' | 'regular';
  className?: string;
  testId?: string;
};

/**
 * 全站统一开关。
 * 圆点始终从 2px 内边距开始，只按“轨道宽 - 轨道高”平移，避免不同 DPR 下
 * left 像素取整造成偏斜；toggle-thumb 也保证深色主题不会把圆点改成半透明卡片色。
 * 一三三〇批：拨动瞬间挂 ~320ms 的 data-flip，CSS 给圆点一记「压扁→回弹」（knob-pop，
 * 独立 scale 属性不碰滑动位移）；motion-off 总闸下花活自动撤掉，滑动 transition 反馈仍在。
 */
export function ToggleSwitch({
  checked,
  onCheckedChange,
  label,
  disabled = false,
  size = 'regular',
  className = '',
  testId,
}: ToggleSwitchProps) {
  const [flipping, setFlipping] = useState(false);
  const flipTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(flipTimer.current), []);

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setFlipping(true);
    window.clearTimeout(flipTimer.current);
    flipTimer.current = window.setTimeout(() => setFlipping(false), 320);
    onCheckedChange(!checked);
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      data-flip={flipping ? '' : undefined}
      disabled={disabled}
      onClick={onClick}
      className={`ui-toggle ui-toggle--${size} ${checked ? 'ui-toggle--checked' : ''} ${className}`.trim()}
    >
      <span className="ui-toggle__thumb toggle-thumb" aria-hidden="true" />
    </button>
  );
}
