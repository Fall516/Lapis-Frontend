import { ArrowLeft } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

interface EditorialHeaderProps {
  kicker: string;                 // 英文眉（小号大写）
  title: string;                  // 中文大标题
  icon?: React.ReactNode;         // 标题前小图标（放大到 22、并进标题）
  subtitle?: React.ReactNode;     // 标题下一行小字
  focusValue?: React.ReactNode;   // 右上角金焦点数字（页面唯一强调）
  focusLabel?: string;            // 金焦点下的英文小标签
  controls?: React.ReactNode;     // 角色选择 + 动作按钮（放右上，金数字之上）
}

/**
 * 编辑感页头：把「返回键 + 刊头标题」并排放在【左上角】，控件与金焦点数字叠在【右上角】。
 * 取代原来的「SubPageHeader 空标题 + 下面单独一张刊头」双层结构——那样左上角只剩个返回键、太空。
 */
export function EditorialHeader({ kicker, title, icon, subtitle, focusValue, focusLabel, controls }: EditorialHeaderProps) {
  const goBack = useAppStore((s) => s.goBack);
  return (
    <div className="flex items-start justify-between gap-2 pt-0.5 -ml-1">
      <div className="flex items-start gap-1 min-w-0">
        <button onClick={goBack} className="p-1 -ml-2.5 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all shrink-0" aria-label="返回">
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0">
          <div className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.28em] uppercase font-display">{kicker}</div>
          <h1 className="font-display text-[2rem] hero-title tracking-[0.04em] leading-none mt-1 flex items-center gap-2">{icon}{title}</h1>
          {subtitle != null && <p className="font-serif text-[11px] text-brown-light/45 mt-1.5 truncate">{subtitle}</p>}
        </div>
      </div>
      {(controls || focusValue != null) && (
        <div className="flex flex-col items-end gap-2 shrink-0 pl-2">
          {controls && <div className="flex flex-wrap items-center justify-end gap-1.5">{controls}</div>}
          {focusValue != null && (
            <div className="text-right">
              <div className="font-display text-[2.1rem] v4-gold leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{focusValue}</div>
              {focusLabel && <div className="text-[9px] text-brown-light/40 tracking-[0.22em] uppercase mt-1">{focusLabel}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
