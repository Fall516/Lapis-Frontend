import { Construction, ArrowLeft } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

const PAGE_INFO: Record<string, { title: string; emoji: string }> = {
  music: { title: '点歌', emoji: '🎵' },
  read: { title: '共读', emoji: '📖' },
  poem: { title: '双盲诗', emoji: '✍️' },
  qa: { title: '今日问答', emoji: '❓' },
  games: { title: '小游戏', emoji: '🎮' },
  settings: { title: '设置', emoji: '⚙️' },
};

export function PlaceholderPage({ id }: { id: string }) {
  const info = PAGE_INFO[id] || { title: id, emoji: '📌' };
  const goBack = useAppStore((s) => s.goBack);

  return (
    <div className="h-full relative flex flex-col items-center justify-center p-4 gap-3 text-center">
      {/* 返回按钮：左上角（全站统一位置） */}
      <button onClick={goBack} className="absolute top-3 left-3 p-1.5 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all" title="返回">
        <ArrowLeft size={18} />
      </button>
      <span className="text-4xl">{info.emoji}</span>
      <h2 className="text-lg font-medium text-brown">{info.title}</h2>
      <div className="flex items-center gap-1.5 text-sm text-brown-light/50">
        <Construction size={16} />
        正在开发中...
      </div>
      <p className="text-xs text-brown-light/40 max-w-[240px]">
        这个功能还在搭建，很快就好
      </p>
    </div>
  );
}
