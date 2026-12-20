// ── 九九一批：全站统一「编辑感分节眉」──
// 之前人格空间(SectionLabel)/酒馆(TavernSection)/聊天抽屉(DrawerSection)各养一份同款，
// 详情页改版要大面积用，抽成公共组件：小号大写字 + 渐变发丝线 + 可选计数/右侧小字。
// 视觉规格与三处旧款一致（text-[10px] tracking-[0.22em] uppercase font-display + h-px 渐变线），别随手改数值。
export function SectionLabel({ children, count, right, className = '' }: {
  children: React.ReactNode;
  count?: number;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-2.5 px-0.5 ${className}`}>
      <span className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.22em] uppercase font-display whitespace-nowrap">{children}</span>
      <span className="flex-1 h-px bg-gradient-to-r from-brown-light/40 dark:from-brown-light/25 to-transparent" />
      {count != null && <span className="text-[10px] text-brown-light/25 font-mono shrink-0">{count}</span>}
      {right != null && <span className="shrink-0">{right}</span>}
    </div>
  );
}
