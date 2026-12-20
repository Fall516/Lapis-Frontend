import {
  MessageCircle, Heart, BookOpen, Wrench, Lock,
  Smile, CalendarHeart, Moon, Music, BookOpenCheck,
  HelpCircle, Puzzle, ListTodo, PiggyBank,
  Activity, Download, Camera, Brain, Sparkles, X, Leaf, ReceiptText
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore';

const NAV_SECTIONS = [
  {
    title: '核心',
    items: [
      { id: 'chat', label: '聊天', icon: MessageCircle, color: 'text-rose-warm' },
    ],
  },
  {
    title: '角色空间',
    items: [
      { id: 'companion-space', label: '角色空间', icon: Heart, color: 'text-rose-warm' },
      { id: 'memory', label: '记忆中心', icon: Brain, color: 'text-lavender' },
      { id: 'persona', label: '情绪面板', icon: Activity, color: 'text-mint' },
      { id: 'dream', label: '梦境', icon: Moon, color: 'text-sky' },
    ],
  },
  {
    title: '日常',
    items: [
      { id: 'phone', label: '查手机', icon: Camera, color: 'text-peach' },
      { id: 'mumble', label: '碎碎念', icon: Sparkles, color: 'text-lavender' },
      { id: 'diary', label: '日记', icon: BookOpen, color: 'text-peach' },
      { id: 'mood', label: '心情日历', icon: Smile, color: 'text-rose-warm' },
      { id: 'countdown', label: '纪念日', icon: CalendarHeart, color: 'text-rose-warm' },
    ],
  },
  {
    title: '玩乐',
    items: [
      { id: 'music', label: '点歌', icon: Music, color: 'text-sky' },
      { id: 'read', label: '共读', icon: BookOpenCheck, color: 'text-mint' },
      { id: 'qa', label: '今日问答', icon: HelpCircle, color: 'text-peach' },
      { id: 'games', label: '小游戏', icon: Puzzle, color: 'text-sky' },
    ],
  },
  {
    title: '工具',
    items: [
      { id: 'todo', label: '时间规划', icon: ListTodo, color: 'text-mint' },
      { id: 'ledger', label: '记账本', icon: ReceiptText, color: 'text-lavender' },
      { id: 'money', label: '零花钱', icon: PiggyBank, color: 'text-peach' },
      { id: 'backup', label: '备份导出', icon: Download, color: 'text-sky' },
      { id: 'settings', label: '设置', icon: Wrench, color: 'text-brown-light/60' },
    ],
  },
  {
    title: '私密',
    items: [
      { id: 'doi', label: '加密手记', icon: Lock, color: 'text-rose-deep' },
    ],
  },
];

export function Sidebar() {
  const roleName = useAppStore((s) => s.roles.find((r) => r.id === s.currentAiId)?.name || '角色');
  const userName = useAppStore((s) => s.userProfile.name || '我');
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const currentPage = useAppStore((s) => s.currentPage);
  const setPage = useAppStore((s) => s.setPage);

  return (
    <>
      <div
        className={`fixed inset-0 bg-brown/20 z-40 transition-opacity duration-300 ${sidebarOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={() => setSidebarOpen(false)}
      />

      <div
        className={`fixed top-0 left-0 h-full w-[260px] bg-white/98 dark:bg-[#1a1816]/98 z-50 shadow-2xl transition-transform duration-300 ease-[cubic-bezier(.22,.9,.36,1)] ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="px-5 pt-6 pb-4 border-b border-cream-dark/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-rose-warm/20 to-lavender-light/40 flex items-center justify-center">
                <span className="text-sm">🌙</span>
              </div>
              <div>
                <span className="font-serif text-[15px] text-brown tracking-wide">{userName} & {roleName}</span>
                <div className="text-[10px] text-brown-light/40 mt-0.5 flex items-center gap-1">
                  <Leaf size={8} className="animate-leaf" />
                  <span>2026.01.01</span>
                </div>
              </div>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="p-1.5 rounded-lg text-brown-light/30 hover:text-brown-light/60 hover:bg-cream/60 transition-all"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Nav */}
        <div className="overflow-y-auto h-[calc(100%-88px)] py-3 px-2">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="mb-1.5">
              <div className="px-3 py-2 text-[10px] uppercase tracking-[0.12em] text-brown-light/35 font-medium">
                {section.title}
              </div>
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setPage(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] transition-all ${
                      isActive
                        ? 'bg-cream/80 text-brown font-medium shadow-sm'
                        : 'text-brown-light hover:bg-cream/40'
                    }`}
                  >
                    <Icon size={16} className={isActive ? item.color : 'text-brown-light/40'} />
                    {item.id === 'companion-space' ? `${roleName}的空间` : item.label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
