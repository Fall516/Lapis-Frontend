import { memo } from 'react';

// 四芒星（柔角）路径
const FOUR = 'M12 2 C12.3 9 9 12.3 2 12 C9 12.3 12.3 15 12 22 C12 15 15 12.3 22 12 C15 12 12 9 12 2Z';

/** 单颗装饰星：四芒星或八芒星（八芒=两颗四芒叠加旋转45°）。缓慢明灭+自转，纯背景装饰。 */
function Star({ size, left, top, delay, dur, eight, min, max }: {
  size: number; left: string; top: string; delay: number; dur: number; eight?: boolean; min: number; max: number;
}) {
  return (
    <svg
      className="absolute pointer-events-none animate-star-twinkle star-decor"
      style={{ width: size, height: size, left, top, animationDelay: `${delay}s`, animationDuration: `${dur}s`, ['--star-min' as any]: min, ['--star-max' as any]: max }}
      viewBox="0 0 24 24"
    >
      <path d={FOUR} fill="currentColor" />
      {eight && <path d={FOUR} fill="currentColor" transform="rotate(45 12 12)" opacity="0.7" />}
    </svg>
  );
}

/**
 * 全站氛围星点：几颗四芒星/八芒星散布在背景，极低透明度、缓慢明灭，pointer-events-none。
 * 软策略：只做氛围，不挡内容、不抢视线。
 */
export const AmbientStars = memo(function AmbientStars() {
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
      <Star size={26} left="8%" top="14%" delay={0} dur={8} eight min={0.05} max={0.12} />
      <Star size={16} left="82%" top="22%" delay={2.5} dur={6.5} min={0.04} max={0.10} />
      <Star size={34} left="68%" top="64%" delay={1.2} dur={9} eight min={0.03} max={0.08} />
      <Star size={14} left="20%" top="74%" delay={3.4} dur={7} min={0.05} max={0.11} />
      <Star size={20} left="46%" top="40%" delay={4.6} dur={8.5} eight min={0.02} max={0.06} />
    </div>
  );
});
