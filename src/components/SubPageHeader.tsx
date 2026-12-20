import { ArrowLeft } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

interface SubPageHeaderProps {
  title: string;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  /** "选角色/全部"入口：放右上角动作组的最左（和生成/刷新/添加并排）。 */
  roleSelect?: React.ReactNode;
}

export function SubPageHeader({ title, icon, right, roleSelect }: SubPageHeaderProps) {
  const goBack = useAppStore((s) => s.goBack);

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <button
          onClick={goBack}
          aria-label="返回"
          className="p-1.5 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all shrink-0"
        >
          <ArrowLeft size={18} />
        </button>
        <h2 className="page-title flex items-center gap-2 shrink-0">
          {icon}
          {title}
        </h2>
      </div>
      {/* 选角色+动作按钮：允许换行(flex-wrap)，按钮多了就折到下一排右对齐，不再挤出屏幕外看不见(共读/状态页那种一排塞5个的情况)。 */}
      {(roleSelect || right) && <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">{roleSelect}{right}</div>}
    </div>
  );
}
