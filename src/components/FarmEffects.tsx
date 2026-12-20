import { memo, type CSSProperties } from 'react';
import { useAppStore } from '../stores/appStore';

/**
 * 五〇三〇批·像素农场（themeSkin='farm'）专属氛围层，工艺照抄 PolarEffects 的纪律：
 * 白天=田间飘絮（12枚暖金小方粒缓缓飘落，方形不圆角=像素味；纯 transform/opacity 动画，
 * 零 backdrop-filter 零常驻JS）；夜间=萤火虫（絮粒让位，10只萤火自下而上漂移+呼吸明灭）。
 * 挂载走 Layout 的 motionEffects 总闸（八〇〇批：关掉=整层不挂载）；
 * prefers-reduced-motion 由 index.css 媒体查询兜底（絮粒/萤火全部隐藏）。
 * 布局用写死的伪随机表：每次进来都是同一场絮/同一群萤火，安静，无渲染期随机数。
 */
const MOTES = [
  { left: '6%', size: 4, delay: 0, dur: 19, drift: 26 },
  { left: '14%', size: 3, delay: 6.2, dur: 24, drift: -16 },
  { left: '23%', size: 4.5, delay: 2.8, dur: 16, drift: 32 },
  { left: '31%', size: 3, delay: 9.4, dur: 22, drift: -12 },
  { left: '40%', size: 3.5, delay: 4.1, dur: 20, drift: 18 },
  { left: '49%', size: 3, delay: 12, dur: 26, drift: -24 },
  { left: '57%', size: 4.5, delay: 1.6, dur: 15, drift: 22 },
  { left: '66%', size: 3, delay: 7.3, dur: 23, drift: -18 },
  { left: '74%', size: 4, delay: 5, dur: 17, drift: 28 },
  { left: '82%', size: 3, delay: 10.6, dur: 25, drift: -20 },
  { left: '90%', size: 3.5, delay: 3.2, dur: 19, drift: 15 },
  { left: '96%', size: 3, delay: 13.8, dur: 27, drift: -14 },
] as const;

const FIREFLIES = [
  { left: '8%', bottom: '12%', size: 3.5, delay: 0, dur: 11 },
  { left: '18%', bottom: '26%', size: 3, delay: 2.4, dur: 13 },
  { left: '29%', bottom: '9%', size: 4, delay: 4.8, dur: 10 },
  { left: '41%', bottom: '21%', size: 3, delay: 1.2, dur: 14 },
  { left: '53%', bottom: '15%', size: 3.5, delay: 6.1, dur: 12 },
  { left: '64%', bottom: '30%', size: 3, delay: 3.5, dur: 15 },
  { left: '73%', bottom: '11%', size: 4, delay: 7.7, dur: 10 },
  { left: '82%', bottom: '24%', size: 3, delay: 5.3, dur: 13 },
  { left: '90%', bottom: '17%', size: 3.5, delay: 9, dur: 12 },
  { left: '96%', bottom: '28%', size: 3, delay: 2.9, dur: 16 },
] as const;

export const FarmEffects = memo(function FarmEffects() {
  const dark = useAppStore((s) => s.darkMode === 'dark');
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none z-0" aria-hidden="true">
      {!dark && MOTES.map((m, i) => (
        <span
          key={i}
          className="farm-mote"
          style={{
            left: m.left,
            width: m.size,
            height: m.size,
            animationDelay: `${m.delay}s`,
            animationDuration: `${m.dur}s`,
            ['--mote-drift' as string]: `${m.drift}px`,
          } as CSSProperties}
        />
      ))}
      {dark && FIREFLIES.map((f, i) => (
        <span
          key={i}
          className="farm-firefly"
          style={{
            left: f.left,
            bottom: f.bottom,
            width: f.size,
            height: f.size,
            animationDelay: `${f.delay}s`,
            animationDuration: `${f.dur}s`,
          } as CSSProperties}
        />
      ))}
    </div>
  );
});
