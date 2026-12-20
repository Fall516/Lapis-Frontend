import type { PixelArtData } from '../utils/gachaPool';

// 五二四〇批A段：像素奖品图渲染器。12×12 位图 → SVG 方块（crispEdges 保块面锐利，
// 沿 5030 像素农场 NEAREST 工艺同一条美学）。零图片资产、零网络请求。
export function PixelPrizeArt({
  art, size = 40, className = '', fill = false,
}: { art: PixelArtData; size?: number; className?: string; fill?: boolean }) {
  const rows = art.rows.length || 12;
  const cols = art.rows[0]?.length || rows;
  const cells: Array<{ x: number; y: number; c: string }> = [];
  art.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const d = row[x];
      if (d === '0') continue;
      const idx = parseInt(d, 16) - 1;
      const c = art.palette[idx];
      if (c) cells.push({ x, y, c });
    }
  });
  return (
    <svg
      width={fill ? '100%' : size}
      height={fill ? '100%' : size}
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="xMidYMid meet"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      {cells.map((p, i) => <rect key={i} x={p.x} y={p.y} width="1" height="1" fill={p.c} />)}
    </svg>
  );
}
