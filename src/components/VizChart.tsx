import { useMemo } from 'react';
import { StarlightConstellation, FallMark, FallSeedGlyph } from './StarlightConstellation';

// 可视化统计图：保留各板块原有图形语义，在同一展示层叠一层轻量Fall星群。
// 统计口径、交互和图形类型不变；这里只统一记忆相关概览的视觉语言。

export interface VizDatum {
  id?: string;
  label: string;
  value: number;
  color?: string;
  detail?: string;
  details?: string[];
  children?: VizDatum[];
  aggregateOnly?: boolean;
}
export interface VizSpec {
  form: 'donut' | 'radar' | 'heat' | 'line' | 'bars' | 'scatter' | 'ring' | 'progress' | 'wordcloud' | 'moonphase' | 'waterfall' | 'vinyl' | 'timeline' | 'network' | 'orbits';
  items?: VizDatum[];
  series?: number[];
  center?: string;
  centerSub?: string;
  hex: string;
  palette?: string[];
  dark?: boolean;
  colors?: string[]; // heat 按颜色渲染时用(如心情按当天心情色)
}

// 多色调色板分白天(鲜艳活泼)/夜间(柔和低饱和)——修"切主题颜色不变"(环形/词云是多色,原来固定不随主题)。
const PAL_DAY = ['#e6c684', '#cbb4e6', '#a6cbe8', '#a8dcc0', '#f0aec0', '#f2c3a0', '#ecd79a', '#b8cbe0'];
const PAL_NIGHT = ['#b89b6e', '#9a86b0', '#7f9bb5', '#84ac97', '#bd8b93', '#c2a079', '#a89478', '#8f9bab'];

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

// 背景Fall层：只作视觉归属，不伪造新的数据点或关系。
function FallField({ hex }: { hex: string }) {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
      <FallMark className="absolute -left-4 -bottom-7 w-[92px] h-[92px] opacity-[.11]" color={hex} />
      <FallMark className="absolute -right-5 -top-8 w-[78px] h-[78px] opacity-[.07] rotate-[24deg]" color={hex} />
    </div>
  );
}

function MiniFall({ color, size = 2.4, className = '' }: { color: string; size?: number; className?: string }) {
  return <svg viewBox="0 0 20 20" className={`shrink-0 ${className}`} aria-hidden="true"><FallSeedGlyph x={10} y={8} size={size} color={color} opacity={.86} compact /></svg>;
}

export function VizChart({ spec, overviewOnly = true, contextText, contextDetails }: { spec: VizSpec; overviewOnly?: boolean; contextText?: string; contextDetails?: string[] }) {
  const { form, hex } = spec;
  const pal = spec.palette || (spec.dark ? PAL_NIGHT : PAL_DAY);

  const overviewItems = useMemo<VizDatum[]>(() => {
    const overviewSeen = new Map<string, number>();
    const overviewSource: VizDatum[] = spec.items?.length
      ? spec.items
      : (spec.series || []).map((value, index) => ({ label: `第${index + 1}个时间片`, value, color: hex }));
    return overviewSource.map((item, index) => {
      const base = item.id || `${form}:${item.label.normalize('NFKC')}`;
      const occurrence = (overviewSeen.get(base) || 0) + 1;
      overviewSeen.set(base, occurrence);
      const hasSourceContent = Boolean(item.detail || item.details?.length || item.children?.length);
      return { ...item, id: `viz:${base}:${occurrence || index + 1}`, aggregateOnly: !hasSourceContent };
    });
  }, [form, hex, spec.items, spec.series]);
  const overviewTotal = spec.items?.length
    ? spec.items.reduce((n, d) => n + Math.max(0, d.value), 0)
    : (spec.series || []).reduce((n, value) => n + Math.max(0, value), 0);
  const overviewCenter = spec.center || (overviewTotal > 0 ? String(overviewTotal) : '—');
  const formCaption: Record<VizSpec['form'], string> = {
    donut: '每片花瓣代表一个分类占比', ring: '完成度会改变花冠亮度', radar: '每颗绒籽代表一个情绪维度', heat: '绒籽按时间片环绕；底部柱列看最近趋势',
    line: '绒籽按时间片环绕；底部柱列看最近趋势', bars: '绒籽按时间片环绕；底部柱列看最近趋势', scatter: '每颗绒籽代表一次记录', progress: '花冠按各项进度生长，中心是平均进度',
    wordcloud: '高频主题会长成更大的绒籽', moonphase: '月相大小随每日记录变化', waterfall: '收入、支出与结余分开显示', vinyl: '每颗绒籽是一首最近点歌',
    timeline: '每颗绒籽是一项纪念日', network: '绒籽是实际节点，连线仅表示原图路径', orbits: '每圈对应一个真实分类',
  };

  const wrap = (inner: React.ReactNode, h = 'min-h-[68px]') => (
    <div
      className={`relative ${h} space-y-2`}
      data-memory-overview="starlight-constellation"
      data-viz-overview-only={overviewOnly ? 'true' : undefined}
    >
      <StarlightConstellation
        items={overviewItems}
        center={overviewCenter}
        centerSub={spec.centerSub || formCaption[form]}
        accent={hex}
        trend={spec.series}
        caption={formCaption[form]}
        contextText={contextText}
        contextDetails={contextDetails}
        compact
        showLegend={Boolean(spec.items?.length)}
        ariaLabel={`${formCaption[form]}·Fall概览`}
      />
      {!overviewOnly && <div className="relative rounded-2xl border border-cream-dark/12 dark:border-accent/8 bg-white/22 dark:bg-black/8 px-3 py-2">
        <div className="mb-1 text-[9px] tracking-[.18em] uppercase text-brown-light/35">细看原统计 · {form}</div>
        <FallField hex={hex} />
        {inner}
      </div>}
    </div>
  );

  if (form === 'donut' || form === 'ring') {
    const items = (spec.items || []).filter((d) => d.value > 0);
    const total = items.reduce((a, b) => a + b.value, 0) || 1;
    let acc = 0; const R = 32, C = 2 * Math.PI * R;
    return wrap(
      <div className="relative flex items-center gap-4">
        <div className="relative shrink-0">
          <svg viewBox="0 0 80 80" className="w-[112px] h-[112px] -rotate-90">
            <circle cx="40" cy="40" r={R} fill="none" stroke={hex} strokeOpacity="0.10" strokeWidth="8" />
            {items.map((d, i) => {
              const frac = d.value / total; const dash = frac * C;
              const el = <circle key={i} cx="40" cy="40" r={R} fill="none" stroke={form === 'ring' ? hex : (d.color || pal[i % pal.length])} strokeWidth="8" strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={-acc * C} strokeLinecap="butt" style={{ filter: `drop-shadow(0 0 2px ${form === 'ring' ? hex : (d.color || pal[i % pal.length])}66)` }} />;
              acc += frac; return el;
            })}
          </svg>
          {spec.center && <div className="absolute inset-0 flex flex-col items-center justify-center leading-none"><span className="text-[25px] font-medium text-brown dark:text-[#f2ead9]">{spec.center}</span>{spec.centerSub && <span className="text-[9.5px] text-brown-light/40 mt-1">{spec.centerSub}</span>}</div>}
        </div>
        <div className="min-w-0 flex-1 grid grid-cols-2 gap-x-3 gap-y-2">
          {items.slice(0, 6).map((d, i) => (
            <div key={i} className="flex items-center gap-1.5 min-w-0">
              <MiniFall color={form === 'ring' ? hex : (d.color || pal[i % pal.length])} size={1.35} className="w-4 h-4" />
              <span className="text-[11px] text-brown-light/60 truncate">{d.label}</span>
              <span className="text-[11px] text-brown-light/35 tabular-nums shrink-0">{Math.round(d.value / total * 100)}%</span>
            </div>
          ))}
        </div>
      </div>, 'min-h-[118px]',
    );
  }

  // 同心细圈环（漫游用）：每类内容一条细圈，弧长=该类占比，圈尾缀一颗Fall绒籽。
  // 右侧图例=两列紧凑小字，垂直居中、整体靠右。
  if (form === 'orbits') {
    const items = (spec.items || []).filter((d) => d.value > 0).sort((a, b) => b.value - a.value).slice(0, 6);
    const total = items.reduce((a, b) => a + b.value, 0) || 1;
    const S = 124, c = S / 2, R0 = 55, STEP = 7, SW = 2.5;
    return wrap(
      <div className="relative flex items-center gap-2">
        <div className="relative shrink-0">
          <svg viewBox={`0 0 ${S} ${S}`} className="w-[128px] h-[128px]">
            {items.map((d, i) => {
              const r = R0 - i * STEP;
              const C = 2 * Math.PI * r;
              const frac = Math.max(0.02, d.value / total);
              const dash = Math.min(frac, 0.999) * C;
              const col = d.color || pal[i % pal.length];
              const [sx, sy] = polar(c, c, r, Math.min(frac, 0.999) * 360); // 弧末端（从正上方顺时针）
              return (
                <g key={i}>
                  {/* 底圈：极淡整圆 */}
                  <circle cx={c} cy={c} r={r} fill="none" stroke={col} strokeOpacity="0.14" strokeWidth="1" />
                  {/* 弧：占比长度的细圈 */}
                  <circle
                    cx={c} cy={c} r={r} fill="none" stroke={col} strokeWidth={SW} strokeLinecap="round"
                    strokeDasharray={`${dash} ${C - dash}`} transform={`rotate(-90 ${c} ${c})`}
                    style={{ filter: `drop-shadow(0 0 2px ${col}55)` }}
                  />
                  {/* 圈尾Fall绒籽 */}
                  <g transform={`translate(${sx}, ${sy})`}>
                    <FallSeedGlyph x={0} y={0} size={2.2} color={col} opacity={.92} compact />
                  </g>
                </g>
              );
            })}
          </svg>
          {spec.center && (
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-none pointer-events-none">
              <span className="text-[16px] font-medium text-brown dark:text-[#f2ead9]">{spec.center}</span>
              {spec.centerSub && <span className="text-[8px] text-brown-light/40 mt-0.5">{spec.centerSub}</span>}
            </div>
          )}
        </div>
        {/* 图例：两列紧凑、垂直居中、整体靠右 */}
        <div className="flex-1 min-w-0 self-center flex justify-end pr-0.5">
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-1">
            {items.map((d, i) => {
              const col = d.color || pal[i % pal.length];
              return (
                <div key={i} className="flex items-center gap-1 min-w-0">
                  <MiniFall color={col} size={1.25} className="w-4 h-4" />
                  <span className="text-[10px] text-brown-light/60 truncate">{d.label}</span>
                  <span className="text-[9px] text-brown-light/35 tabular-nums shrink-0">{Math.round(d.value / total * 100)}%</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>, 'min-h-[130px]',
    );
  }

  if (form === 'progress') {
    const items = (spec.items || []).slice(0, 6);
    return wrap(
      <div className="relative space-y-2 py-1">
        {items.map((d, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="text-[10px] text-brown-light/55 w-14 shrink-0 truncate">{d.label}</span>
            <div className="flex-1 h-2.5 rounded-full bg-brown-light/10 overflow-hidden relative">
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, d.value)}%`, background: `linear-gradient(90deg, ${hex}99, ${hex})`, boxShadow: `0 0 4px ${hex}66` }} />
            </div>
            <span className="text-[10px] text-brown-light/40 w-8 text-right tabular-nums">{Math.round(d.value)}%</span>
          </div>
        ))}
      </div>,
    );
  }

  if (form === 'radar') {
    const items = (spec.items || []).slice(0, 8);
    const n = items.length || 1; const cx = 58, cy = 56, R = 40;
    const pts = items.map((d, i) => polar(cx, cy, R * Math.max(0.1, Math.min(1, d.value)), (360 / n) * i));
    const grid = [0.25, 0.5, 0.75, 1].map((g) => items.map((_, i) => polar(cx, cy, R * g, (360 / n) * i).join(',')).join(' '));
    const top = [...items].sort((a, b) => b.value - a.value).slice(0, 6);
    const hasData = items.some((d) => d.value > 0.15);
    return wrap(
      <div className="relative flex items-center gap-2">
        {/* 雷达在左 */}
        <svg viewBox="0 0 116 112" className="w-1/2 h-28 shrink-0">
          {grid.map((p, i) => <polygon key={i} points={p} fill="none" stroke={hex} strokeOpacity={0.08 + i * 0.03} strokeWidth="0.5" />)}
          {items.map((_, i) => { const [x, y] = polar(cx, cy, R, (360 / n) * i); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={hex} strokeOpacity="0.1" strokeWidth="0.5" />; })}
          <polygon points={pts.map((p) => p.join(',')).join(' ')} fill={hex} fillOpacity="0.22" stroke={hex} strokeWidth="1.3" style={{ filter: `drop-shadow(0 0 3px ${hex}55)` }} />
          {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="1.6" fill={hex} />)}
          {items.map((d, i) => { const [x, y] = polar(cx, cy, R + 8, (360 / n) * i); return <text key={i} x={x} y={y} fontSize="6" fill="currentColor" className="text-brown-light/55" textAnchor="middle" dominantBaseline="middle">{d.label.slice(0, 3)}</text>; })}
        </svg>
        {/* 文字补充在右 */}
        <div className="flex-1 min-w-0">
          {hasData ? (
            <>
              <div className="text-[10px] text-brown-light/40 mb-1">此刻最强</div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                {top.map((d, i) => (
                  <div key={i} className="flex items-center gap-1 min-w-0">
                    <span className="shrink-0" style={{ opacity: 1 - Math.min(i, 5) * 0.13 }}><MiniFall color={hex} size={1.2} className="w-4 h-4" /></span>
                    <span className="text-[10px] text-brown-light/65 truncate">{d.label}</span>
                    <span className="text-[9px] text-brown-light/35 tabular-nums shrink-0">{Math.round(d.value * 100)}%</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="text-[10px] text-brown-light/35 leading-relaxed">还没自评。点上面「自评一次」，TA 会给各项情感打分，雷达就成形了。</div>
          )}
        </div>
      </div>, 'min-h-[112px]',
    );
  }

  if (form === 'heat') {
    // 固定 20 列 × 3 排（至少 60 格）的小方格热力图：格子 aspect-square 随宽度铺满整行、小而密，数据不足的位置用极淡底铺满，多了就往下多排。
    const COLS = 20;
    const isColor = !!(spec.colors && spec.colors.length);
    const raw: (string | number | undefined)[] = isColor ? spec.colors! : (spec.series || []);
    const max = isColor ? 1 : Math.max(1, ...(spec.series || []));
    const target = Math.max(60, Math.ceil(raw.length / COLS) * COLS);
    const cells = Array.from({ length: target }, (_, i) => raw[i]);
    return wrap(
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}>
        {cells.map((v, i) => {
          let bg = hex, op = 0.06;
          if (isColor) { if (v) { bg = String(v); op = 0.85; } }
          else { const n = Number(v || 0); op = n > 0 ? 0.22 + Math.min(0.72, (n / max) * 0.72) : 0.06; }
          return <div key={i} className="aspect-square rounded-[2px]" style={{ background: bg, opacity: op }} />;
        })}
      </div>, 'min-h-[36px]',
    );
  }

  if (form === 'line') {
    const s = spec.series || []; const max = Math.max(1, ...s); const w = Math.max(2, s.length);
    const X = (i: number) => (i / (w - 1)) * 100; const Y = (n: number) => 42 - (n / max) * 34;
    const pts = s.map((n, i) => `${X(i)},${Y(n)}`);
    return wrap(
      <svg viewBox="0 0 100 48" preserveAspectRatio="none" className="w-full h-16">
        {[0.25, 0.5, 0.75].map((g, i) => <line key={i} x1="0" y1={42 - g * 34} x2="100" y2={42 - g * 34} stroke={hex} strokeOpacity="0.07" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />)}
        <path d={`M0,44 L${pts.join(' L')} L100,44 Z`} fill={hex} fillOpacity="0.14" />
        <polyline points={pts.join(' ')} fill="none" stroke={hex} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" style={{ filter: `drop-shadow(0 0 2px ${hex}66)` }} />
        {s.map((n, i) => (n >= max && max > 1) ? <g key={i} transform={`translate(${X(i)},${Y(n)})`}><FallSeedGlyph x={0} y={0} size={2.4} color={hex} opacity={.9} compact /></g> : <circle key={i} cx={X(i)} cy={Y(n)} r="1" fill={hex} vectorEffect="non-scaling-stroke" />)}
      </svg>, 'min-h-[64px]',
    );
  }

  if (form === 'scatter') {
    const s = spec.series || [];
    return wrap(
      <div className="relative h-20 w-full">
        {s.map((n, i) => { if (n <= 0) return null; const left = (i / Math.max(1, s.length - 1)) * 94; const top = 6 + ((i * 41) % 66); const sz = 8 + Math.min(14, n * 3); return <div key={i} className="absolute" style={{ left: `${left}%`, top: `${top}%`, width: sz, height: sz, filter: `drop-shadow(0 0 ${sz / 2}px ${hex}66)` }}><MiniFall color={hex} size={Math.max(1.8, sz / 3.5)} className="w-full h-full" /></div>; })}
      </div>, 'min-h-[80px]',
    );
  }

  if (form === 'wordcloud') {
    // 词云布局：频率最高的词【最大、居中】，其余按频率递减环绕四周(离中心越远字越小)，大小梯度拉开。
    const items = [...(spec.items || [])].sort((a, b) => b.value - a.value).slice(0, 13);
    const max = Math.max(1, ...items.map((d) => d.value));
    const W = (d: VizDatum | undefined, i: number, center = false) => {
      if (!d) return null;
      return (
        <span
          key={d.label}
          className="leading-none whitespace-nowrap"
          style={{
            fontSize: center ? 26 : Math.round(9 + (d.value / max) * 13),
            color: pal[i % pal.length],
            opacity: center ? 1 : 0.45 + (d.value / max) * 0.5,
            fontWeight: center ? 700 : (d.value / max) > 0.55 ? 600 : 400,
            filter: center ? `drop-shadow(0 0 6px ${pal[i % pal.length]}44)` : undefined,
          }}
        >{d.label}</span>
      );
    };
    const [c, ...r] = items; // c=频率第一(中心)；r 按频率降序环绕：越靠中心排名越高
    const rows = [
      [W(r[8], 9), W(r[10], 11)],                          // 最外上(最小)
      [W(r[4], 5), W(r[2], 3), W(r[5], 6)],                // 上排
      [W(r[1], 2), c ? W(c, 0, true) : null, W(r[0], 1)],  // 中排：第2/第3大贴着中心词
      [W(r[6], 7), W(r[3], 4), W(r[7], 8)],                // 下排
      [W(r[9], 10), W(r[11], 12)],                         // 最外下(最小)
    ].filter((row) => row.some(Boolean));
    return wrap(
      <div className="relative flex flex-col items-center justify-center gap-y-1.5 py-1.5">
        {rows.map((row, ri) => (
          <div key={ri} className="flex items-center justify-center gap-x-3">{row}</div>
        ))}
      </div>, 'min-h-[88px]',
    );
  }

  if (form === 'moonphase') {
    const s = (spec.series || []).slice(-14); const n = s.length; const max = Math.max(1, ...s);
    return wrap(
      <div className="relative flex items-end justify-between h-16 px-1">
        {s.map((cnt, i) => {
          const phase = i / Math.max(1, n - 1);          // 0→满月在中间的完整月相周期
          const sz = 9 + (cnt / max) * 11;                // 活跃度决定大小
          const p = Math.abs(phase - 0.5) * 2;            // 0=满月(中) 1=新月(两端)
          const lit = 0.35 + (1 - p) * 0.55;              // 满月更亮
          const waxing = phase < 0.5;                     // 上弦/下弦：亮的一侧不同
          const cut = p * sz;                             // 阴影遮挡宽度
          return (
            <div key={i} className="relative rounded-full shrink-0" style={{ width: sz, height: sz, background: `${hex}20`, boxShadow: cnt > 0 ? `0 0 5px ${hex}66` : undefined }}>
              <div className="absolute rounded-full" style={{ inset: 0, background: hex, opacity: cnt > 0 ? lit : 0.12, clipPath: `inset(0 ${waxing ? cut : 0}px 0 ${waxing ? 0 : cut}px round 50%)` }} />
            </div>
          );
        })}
      </div>, 'min-h-[64px]',
    );
  }

  if (form === 'waterfall') {
    const items = (spec.items || []); const max = Math.max(1, ...items.map((d) => Math.abs(d.value)));
    return wrap(
      <div className="relative h-16 flex items-end justify-around gap-2 pt-2">
        {items.map((d, i) => { const h = (Math.abs(d.value) / max) * 100; const pos = d.value >= 0; return (
          <div key={i} className="flex-1 flex flex-col items-center justify-end h-full">
            <span className="text-[8px] mb-0.5" style={{ color: hex, opacity: 0.6 }}>{pos ? '+' : ''}{Math.round(d.value)}</span>
            <div className="w-full rounded-t-[2px]" style={{ height: `${Math.max(8, h)}%`, background: pos ? `linear-gradient(180deg,${hex},${hex}66)` : `linear-gradient(180deg,#c98f8f,#c98f8f66)` }} />
            <span className="text-[8px] text-brown-light/45 mt-0.5 truncate w-full text-center">{d.label}</span>
          </div>); })}
      </div>, 'min-h-[64px]',
    );
  }

  if (form === 'vinyl') {
    const items = (spec.items || []).slice(0, 5);
    return wrap(
      <div className="relative flex items-center gap-3.5">
        <div className="relative w-[70px] h-[70px] shrink-0">
          <svg viewBox="0 0 70 70" className="w-full h-full animate-[spin_8s_linear_infinite]">
            {[33, 27, 21, 15].map((r, i) => <circle key={i} cx="35" cy="35" r={r} fill="none" stroke={hex} strokeOpacity={0.15 + i * 0.05} strokeWidth="0.6" />)}
            <circle cx="35" cy="35" r="34" fill="none" stroke={hex} strokeOpacity="0.3" strokeWidth="1.5" />
            <circle cx="35" cy="35" r="9" fill={hex} fillOpacity="0.25" />
            <circle cx="35" cy="35" r="2.5" fill={hex} />
          </svg>
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          {spec.center && <div className="text-[13px] font-medium text-brown mb-1">{spec.center}<span className="text-[9px] text-brown-light/40 ml-1">{spec.centerSub}</span></div>}
          {items.map((d, i) => <div key={i} className="flex items-center gap-1.5"><MiniFall color={hex} size={1.15} className="w-4 h-4" /><span className="text-[10px] text-brown-light/55 truncate flex-1">{d.label}</span><span className="text-[9px] text-brown-light/30">{d.value}</span></div>)}
        </div>
      </div>,
    );
  }

  if (form === 'timeline') {
    const items = (spec.items || []).slice(0, 8);
    return wrap(
      <div className="relative py-3">
        <div className="absolute left-1 right-1 top-1/2 h-px" style={{ background: `${hex}44` }} />
        <div className="relative flex items-center justify-between px-1">
          {items.map((d, i) => (
            <div key={i} className="flex flex-col items-center gap-1">
              <span className="text-[8px] text-brown-light/45 truncate max-w-[44px] text-center">{d.label}</span>
              <MiniFall color={hex} size={1.25} className="w-4 h-4" />
              <span className="text-[8px] text-brown-light/30">{d.value > 0 ? `${d.value}天` : ''}</span>
            </div>
          ))}
        </div>
      </div>,
    );
  }

  if (form === 'network') {
    const s = (spec.series || []); const active = s.map((n, i) => ({ n, i })).filter((x) => x.n > 0);
    // 节点位置(稳定，按 index 分布)；相邻活跃节点连线，成"探索轨迹网"。
    const nodes = active.slice(0, 10).map((x, k) => ({ x: 8 + ((x.i * 53) % 84), y: 12 + ((x.i * 31 + k * 17) % 66), r: 2 + Math.min(4, x.n) }));
    return wrap(
      <div className="relative flex items-center gap-3">
        <svg viewBox="0 0 100 88" className="w-2/3 h-20">
          {nodes.map((a, i) => nodes.slice(i + 1, i + 3).map((b, j) => <line key={`${i}-${j}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={hex} strokeOpacity="0.18" strokeWidth="0.4" />))}
          {nodes.map((p, i) => <g key={i}><circle cx={p.x} cy={p.y} r={p.r + 1.5} fill={hex} fillOpacity="0.12" /><FallSeedGlyph x={p.x} y={p.y} size={p.r * .95} color={hex} opacity={.92} compact /></g>)}
        </svg>
        <div className="flex-1 space-y-1">
          {(spec.items || []).slice(0, 3).map((d, i) => <div key={i} className="flex items-center gap-1.5"><MiniFall color={hex} size={1.15} className="w-4 h-4" /><span className="text-[10px] text-brown-light/55 flex-1 truncate">{d.label}</span><span className="text-[10px] text-brown-light/35">{d.value}</span></div>)}
        </div>
      </div>, 'min-h-[80px]',
    );
  }

  // bars
  const items = (spec.items && spec.items.length ? spec.items.map((d) => d.value) : (spec.series || []));
  const max = Math.max(1, ...items);
  return wrap(
    <div className="relative h-16 flex items-end gap-[3px]">
      {items.map((n, i) => <div key={i} className="flex-1 rounded-t-[2px]" style={{ background: `linear-gradient(180deg, ${hex}, ${hex}66)`, opacity: n > 0 ? 1 : 0.14, height: `${Math.max(6, (n / max) * 100)}%`, boxShadow: (n >= max && max > 1) ? `0 0 4px ${hex}66` : undefined }} />)}
    </div>, 'min-h-[64px]',
  );
}
