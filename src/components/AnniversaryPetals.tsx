import { useState, useEffect } from 'react';
import { bjDayKey, bjShift } from '../utils/bjTime.ts';
import { X } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { useAppStore } from '../stores/appStore';

// 纪念日彩蛋（首页顶部）：countdown_items 里今天正好是某个纪念日/生日（按月-日匹配，往年今日也算）
// → 自动飘落花瓣/星屑（纯 CSS，12 个元素、低透明度）+ 一行小字「今天是「xx」」，可点 × 收起。
// 收起状态存 localStorage（键以 anniv- 开头、以 UTC 日期结尾——复用 chatStore 的 anniv- 天级清扫，自清理不堆积）。

interface Hit { title: string; emoji: string }

// 12 片花瓣/星屑：位置/时长/延迟/大小/颜色 预生成常量（挂载间稳定，不闪跳）
const PETALS = Array.from({ length: 12 }, (_, i) => ({
  left: (i * 8.3 + (i % 3) * 2.4 + 3) % 96,
  size: 5 + (i % 4) * 2,
  delay: (i * 1.7) % 9,
  dur: 9 + (i % 5) * 2,
  gold: i % 3 === 0,
  sway: i % 2 === 0 ? 1 : -1,
}));

export function AnniversaryPetals() {
  const [hit, setHit] = useState<Hit | null>(null);
  const currentAiId = useAppStore((s) => s.currentAiId); // 二三三批·串台清剿：全前端唯一漏网——花瓣彩蛋不过滤角色，别的角色的纪念日会飘到当前角色首页
  const dismissKey = `anniv-egg-${bjDayKey()}`; // 同 chatStore anniv- 键的日期口径，隔天自动被清扫

  useEffect(() => {
    if (localStorage.getItem(dismissKey)) return;
    (async () => {
      try {
        const { data } = await supabase.from('countdown_items').select('title, target_date, emoji').eq('ai_id', currentAiId || 'companion').limit(100);
        const b = bjShift();
        const md = `${String(b.getUTCMonth() + 1).padStart(2, '0')}-${String(b.getUTCDate()).padStart(2, '0')}`;
        const f = (data || []).find((r: any) => String(r.target_date || '').slice(5, 10) === md);
        if (f) setHit({ title: String((f as any).title || ''), emoji: String((f as any).emoji || '✨') });
      } catch { /* 查不到就不飘 */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentAiId]);

  if (!hit) return null;

  return (
    <div className="absolute inset-x-0 top-0 h-[62vh] overflow-hidden pointer-events-none z-[5]" aria-hidden="true">
      <style>{`
        @keyframes petal-fall-a { 0% { transform: translate(0, -4vh) rotate(0deg); opacity: 0 } 8% { opacity: 1 } 82% { opacity: .7 } 100% { transform: translate(3vw, 60vh) rotate(280deg); opacity: 0 } }
        @keyframes petal-fall-b { 0% { transform: translate(0, -4vh) rotate(0deg); opacity: 0 } 8% { opacity: 1 } 82% { opacity: .7 } 100% { transform: translate(-3vw, 60vh) rotate(-280deg); opacity: 0 } }
      `}</style>
      {PETALS.map((p, i) => (
        <span
          key={i}
          className="absolute block"
          style={{
            left: `${p.left}%`,
            top: 0,
            width: p.size,
            height: p.size * 1.35,
            borderRadius: '80% 20% 70% 30% / 60% 40% 60% 40%',
            background: p.gold ? 'rgba(200, 164, 112, 0.30)' : 'rgba(226, 168, 156, 0.30)',
            animation: `${p.sway > 0 ? 'petal-fall-a' : 'petal-fall-b'} ${p.dur}s linear ${p.delay}s infinite`,
            opacity: 0,
          }}
        />
      ))}
      {/* 一行小字：当天显示、可点 × 收起（localStorage 天级） */}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 pointer-events-auto flex items-center gap-1.5 px-3 py-1 rounded-full border border-accent/25 bg-white/55 dark:bg-[#252220]/60 backdrop-blur-sm shadow-sm">
        <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/80 whitespace-nowrap">{hit.emoji} 今天是「{hit.title}」</span>
        <button
          onClick={() => { localStorage.setItem(dismissKey, '1'); setHit(null); }}
          className="p-0.5 -m-0.5 text-brown-light/40 hover:text-brown transition-colors"
          title="今天先收起"
        >
          <X size={10} />
        </button>
      </div>
    </div>
  );
}
