// 聊天右侧抽屉的分组小标题（六四一批建，八七一批对齐全站分节标题家族）：治"一堆卡片看不出哪块是哪块"。
// 与人格空间 SectionLabel / 酒馆页 TavernSection 同款视觉语言：亮色 /70、暗色 /40、右侧渐隐细线。
// 纯视觉分节，不承载任何逻辑；单聊(ChatWindow)与群聊(RoomDrawer)共用同一款式。
export function DrawerSection({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-2.5 px-1 pt-1.5 select-none">
      <span className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.22em] uppercase font-display whitespace-nowrap">{title}</span>
      <span className="flex-1 h-px bg-gradient-to-r from-brown-light/40 dark:from-brown-light/25 to-transparent" />
    </div>
  );
}
