import { memo, type CSSProperties } from 'react';
import { useAppStore } from '../stores/appStore';

/**
 * 一二二〇批·极地记录（themeSkin='polar'）专属氛围层：
 * 白天=细雪飘落（14片，纯 transform/opacity 动画，零 backdrop-filter 零常驻JS）；
 * 夜间=极光幔两层缓慢摇曳 + 疏雪（雪片减半、更暗，让位给极光）。
 * 挂载走 Layout 的 motionEffects 总闸（八〇〇批：关掉=整层不挂载）；
 * prefers-reduced-motion 由 index.css 媒体查询兜底（雪片隐藏、极光静止为柔光）。
 * 雪片布局用写死的伪随机表：每次进来都是同一场雪，安静，也没有渲染期随机数。
 */
const FLAKES = [
  { left: '4%', size: 3.5, delay: 0, dur: 17, drift: 24 },
  { left: '12%', size: 2.5, delay: 5.2, dur: 23, drift: -18 },
  { left: '19%', size: 4.2, delay: 2.1, dur: 15, drift: 30 },
  { left: '27%', size: 2.8, delay: 8.4, dur: 21, drift: -12 },
  { left: '34%', size: 3.2, delay: 3.6, dur: 19, drift: 16 },
  { left: '43%', size: 2.4, delay: 11, dur: 25, drift: -26 },
  { left: '50%', size: 4.4, delay: 1.4, dur: 14, drift: 20 },
  { left: '58%', size: 2.6, delay: 6.8, dur: 22, drift: -16 },
  { left: '65%', size: 3.8, delay: 4.4, dur: 16, drift: 28 },
  { left: '73%', size: 2.5, delay: 9.6, dur: 24, drift: -20 },
  { left: '80%', size: 3.4, delay: 2.8, dur: 18, drift: 14 },
  { left: '87%', size: 2.7, delay: 7.5, dur: 20, drift: -24 },
  { left: '93%', size: 4, delay: 0.8, dur: 15, drift: 18 },
  { left: '97%', size: 2.4, delay: 12.4, dur: 26, drift: -14 },
] as const;

export const PolarEffects = memo(function PolarEffects() {
  const dark = useAppStore((s) => s.darkMode === 'dark');
  // 夜里雪要让位给极光：片数减半、更暗更慢的那批留下
  const flakes = dark ? FLAKES.filter((_, i) => i % 2 === 0) : FLAKES;
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none z-0" aria-hidden="true">
      {dark && (
        <>
          <div className="polar-aurora" />
          <div className="polar-aurora polar-aurora-b" />
        </>
      )}
      {flakes.map((f, i) => (
        <span
          key={i}
          className="polar-flake"
          style={{
            left: f.left,
            width: f.size,
            height: f.size,
            animationDelay: `${f.delay}s`,
            animationDuration: `${f.dur}s`,
            ['--flake-drift' as string]: `${f.drift}px`,
            ['--flake-opacity' as string]: dark ? 0.34 : 0.6,
          } as CSSProperties}
        />
      ))}
    </div>
  );
});
