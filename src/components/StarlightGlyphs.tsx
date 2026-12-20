import { memo } from 'react';

// 1106 前端优化 FE-1：纯 SVG 小图标从 StarlightConstellation.tsx 原样搬出。
// 只用图标的页面（空间主页签、ModuleSummary）从这里导入，不再静态拖入 three.js 3D 球分块；
// StarlightConstellation.tsx 原位 re-export，其余 3D 页面零改动。内容与原文件逐字相同。

interface FallSeedGlyphProps {
  x: number;
  y: number;
  size?: number;
  color?: string;
  opacity?: number;
  emphasis?: boolean;
  compact?: boolean;
}

/** 小尺寸装饰用的2D绒籽；正式统计概览由 StarlightSphere3D 负责。 */
export const FallSeedGlyph = memo(function FallSeedGlyph({
  x, y, size = 3, color = '#d7bd82', opacity = 0.78, emphasis = false, compact = false,
}: FallSeedGlyphProps) {
  const plume = size * (emphasis ? 2.9 : 2.35);
  const rayCount = compact ? 9 : 16;
  const wobble = (index: number) => (((index * 17) % 7) - 3) * (compact ? 1.15 : 1.7);
  const primary = Array.from({ length: rayCount }, (_, index) => (360 / rayCount) * index + wobble(index));
  const secondaryCount = compact ? 8 : 18;
  const secondary = Array.from({ length: secondaryCount }, (_, index) => (360 / secondaryCount) * index + 14 + wobble(index + 5));
  const fluffCount = compact ? 12 : 24;
  const fluff = Array.from({ length: fluffCount }, (_, index) => (360 / fluffCount) * index + 8 + wobble(index + 11));
  const ray = (degrees: number, scale: number, key: string, faint = false) => {
    const angle = (degrees - 90) * Math.PI / 180;
    const length = plume * scale;
    const tipX = x + Math.cos(angle) * length;
    const tipY = y + Math.sin(angle) * length;
    const bend = Math.max(0.45, length * 0.14);
    return <g key={key} opacity={faint ? .48 : 1}><path d={`M${x} ${y} Q${x + Math.cos(angle) * bend} ${y + Math.sin(angle) * bend} ${tipX} ${tipY}`} fill="none" stroke={color} strokeWidth={faint ? .46 : (emphasis ? .9 : .68)} strokeLinecap="round" /><circle cx={tipX} cy={tipY} r={Math.max(.38, size * (faint ? .07 : (emphasis ? .13 : .1)))} fill={color} opacity={faint ? .42 : (emphasis ? .78 : .62)} /></g>;
  };
  return (
    <g data-starlight-seed="true" pointerEvents="none" opacity={opacity}>
      {secondary.map((degrees, index) => ray(degrees, .72 + (index % 2) * .07, `secondary-${index}`, true))}
      {primary.map((degrees, index) => ray(degrees, 1, `primary-${index}`))}
      {fluff.map((degrees, index) => {
        const angle = (degrees - 90) * Math.PI / 180;
        const radius = plume * (.8 + (index % 4) * .055);
        return <circle key={`fluff-${index}`} cx={x + Math.cos(angle) * radius} cy={y + Math.sin(angle) * radius} r={Math.max(.28, size * .065)} fill={color} opacity={.24 + (index % 3) * .08} />;
      })}
      <circle cx={x} cy={y} r={Math.max(.7, size * .28)} fill={color} opacity={emphasis ? .96 : .82} />
      <path d={`M${x} ${y + size * .2} Q${x + size * .28} ${y + size * 1.12} ${x + size * .58} ${y + size * 1.75}`} fill="none" stroke={color} strokeWidth={Math.max(.45, size * .16)} strokeLinecap="round" opacity=".68" />
      <ellipse cx={x + size * .62} cy={y + size * 1.92} rx={Math.max(.42, size * .17)} ry={Math.max(.75, size * .31)} fill={color} opacity=".78" transform={`rotate(-18 ${x + size * .62} ${y + size * 1.92})`} />
    </g>
  );
});

export function FallMark({ className = '', color = 'currentColor' }: { className?: string; color?: string }) {
  const fibers = Array.from({ length: 28 }, (_, index) => {
    const angle = (index * 137.508 - 92) * Math.PI / 180;
    const radius = 17 + (index % 5) * 1.8;
    return { x: 30 + Math.cos(angle) * radius, y: 27 + Math.sin(angle) * radius };
  });
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" data-starlight-mark="true">
      <path d="M30 29 C29 39 24 48 18 58" fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round" opacity=".45" />
      {fibers.map((point, index) => <g key={index} opacity={.23 + (index % 3) * .1}><line x1="30" y1="27" x2={point.x} y2={point.y} stroke={color} strokeWidth=".65" strokeLinecap="round" /><circle cx={point.x} cy={point.y} r=".85" fill={color} /></g>)}
      <circle cx="30" cy="27" r="3.2" fill={color} opacity=".25" /><circle cx="30" cy="27" r="1.1" fill={color} opacity=".8" />
      <path d="M48 14 q4 2 5 6" fill="none" stroke={color} strokeWidth=".7" strokeLinecap="round" opacity=".34" /><FallSeedGlyph x={48} y={14} size={1.8} color={color} opacity={.5} compact />
    </svg>
  );
}
