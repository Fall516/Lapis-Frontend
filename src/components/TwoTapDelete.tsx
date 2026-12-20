// ── 九九二批：高价值内容的「两击确认删除」──
// 工作台项目删除早就是「再点一次真删」的两击款（WorkbenchPage confirmDel），
// 但日记/带锁日记/问答/纪念日/共读书这些同样删了就没的内容还是一击直删。
// 抽成公共组件：第一击进入待确认（变红脉动，2.5秒没动静自动收回），第二击才真删。
// 触控规格同九九二批扫除标准：p-2.5 -m-2（命中区≥32px，布局不涨）。
import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';

export function TwoTapDelete({ onConfirm, title = '删除', armedTitle = '再点一次确认删除', size = 13, variant = 'trash', className = '' }: {
  onConfirm: () => void;
  title?: string;
  armedTitle?: string;
  size?: number;
  variant?: 'trash' | 'x';    // 沿用原图标，别让用户找不到熟悉的按钮
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 2500);
    return () => clearTimeout(t);
  }, [armed]);
  const Icon = variant === 'x' ? X : Trash2;
  return (
    <button
      type="button"
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else { setArmed(true); } }}
      className={`p-2.5 -m-2 shrink-0 active:scale-95 transition-all ${armed ? 'text-rose-warm' : 'text-brown-light/25 hover:text-rose-warm'} ${className}`}
      title={armed ? armedTitle : title}
      aria-label={armed ? armedTitle : title}
    >
      {/* 一三三〇批：待确认时先「摇头」示警再接脉动（twotap-armed-icon = wiggle-once + armed-pulse，
          见 motion.css；motion-off 总闸下两段都停，红色待确认态本身仍在） */}
      <Icon size={size} className={armed ? 'twotap-armed-icon' : ''} />
    </button>
  );
}
