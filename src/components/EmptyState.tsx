// ── 九九一批：全站统一「编辑感空状态」──
// 编辑系页面的空态公认最好看（英文眉 + 衬线中文，如牵挂页 Nothing Yet），
// 但机社交/账本/共读笔记等还是裸字一行。统一到这里：页级用默认，卡片/分段里用 compact。
export function EmptyState({ en, zh, icon, compact = false }: {
  en: string;                 // 英文眉（小号大写，如 Nothing Yet）
  zh: React.ReactNode;        // 中文说明（衬线，可带换行/引导）
  icon?: React.ReactNode;     // 可选图标（放眉标上方）
  compact?: boolean;          // 分段/卡片内的紧凑款
}) {
  return (
    <div className={`text-center ${compact ? 'py-6' : 'py-14'}`}>
      {icon != null && <div className={`flex justify-center text-brown-light/30 ${compact ? 'mb-2' : 'mb-3'}`}>{icon}</div>}
      <div className="text-[10px] text-brown-light/40 tracking-[0.28em] uppercase font-display">{en}</div>
      <p className={`font-serif text-brown-light/40 leading-relaxed ${compact ? 'text-[12px] mt-1.5' : 'text-[13px] mt-2'}`}>{zh}</p>
    </div>
  );
}
