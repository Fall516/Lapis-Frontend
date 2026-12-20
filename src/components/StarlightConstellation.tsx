import { StarlightSphere3D } from './StarlightSphere3D';

export interface FallDatum {
  id?: string | number;
  label: string;
  value: number;
  color?: string;
  detail?: string;
  details?: string[];
  children?: FallDatum[];
  aggregateOnly?: boolean;
}

// 1106 前端优化 FE-1：纯 SVG 小图标（FallSeedGlyph / FallMark）原样搬到 StarlightGlyphs.tsx，这里原位 re-export，
// 所有现有导入零改动；只用图标的页面改从 StarlightGlyphs 导入，就不再静态拖入本模块背后的 three.js 3D 球分块。
export { FallSeedGlyph, FallMark } from './StarlightGlyphs';

interface StarlightConstellationProps {
  items: FallDatum[];
  center?: string | number;
  centerSub?: string;
  accent?: string;
  className?: string;
  compact?: boolean;
  ariaLabel?: string;
  showLegend?: boolean;
  loading?: boolean;
  trend?: number[];
  caption?: string;
  contextText?: string;
  contextDetails?: string[];
  onSelect?: (item: FallDatum) => void;
}

/**
 * 统一记忆概览。数据分簇思想参考 MemoryConstellations，渲染为项目原创的 Three.js
 * 3D Fall绒籽球：全量分类不截断，文字、数量和占比直接附着球面节点。
 */
export function StarlightConstellation({
  items,
  center,
  centerSub,
  accent = '#c7a66a',
  className = '',
  compact = false,
  ariaLabel = 'Fall记忆星群概览',
  loading = false,
  caption,
  contextText,
  contextDetails,
  onSelect,
}: StarlightConstellationProps) {
  return <StarlightSphere3D items={items} center={center} centerSub={centerSub} accent={accent} className={className} compact={compact} ariaLabel={ariaLabel} loading={loading} caption={caption} contextText={contextText} contextDetails={contextDetails} onSelect={onSelect} />;
}
