import { useState, useRef, useEffect, useMemo } from 'react';
import { bjDayKey } from '../utils/bjTime.ts';
import { RefreshCw, ChevronDown, ZoomIn, ZoomOut, Locate } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { OverlayCloseButton } from '../components/OverlayCloseButton';
import { getCache, setCache } from '../utils/dataCache';
import { EditorialHeader } from '../components/EditorialHeader';
import { Expl } from '../components/Expl';
import { RolePickerModal } from '../components/RolePickerModal';
import { RoleAvatar } from '../components/RoleAvatar';
import { StarlightConstellation, FallMark, FallSeedGlyph } from '../components/StarlightConstellation';
import { useAppStore } from '../stores/appStore';

// 记忆Fall星图：按 category 聚成一朵朵种子头，每条非归档记忆是一颗会发光的绒籽。
// importance 越高绒籽越亮越大；有情绪坐标(valence)的绒籽按色温染色(暖=开心/冷=低落)。
// 纯读库不写；缓存优先、手动刷新；按角色分。支持拖动平移+双指捏合缩放(+按钮缩放兜底)。

interface StarMem {
  id: number;
  category: string;
  content: string;
  importance: number;
  created_at: string;
  valence: number | null;
  source_id?: string | null; // 二二九批：演变记忆的evolve:id组→星图画成长脉络线
}

// 七四一批：补齐记忆引擎/各板块真实会写的 category 原始键（preference/promise/roam_postcard 等英文键
// 曾在星图上裸奔）。译名对齐 memoryV2.ts 的 canonical 词表；未知键回退原样显示的兜底逻辑不变。
const CAT_LABEL: Record<string, string> = {
  companion_felt: '感受', 感受: '感受', companion_explore: '探索', 探索: '探索',
  companion_diary: '日记', companion_bottle: '漂流瓶', user_said: '我说的', companion_said: '角色说的',
  dialogue: '对话', 对话: '对话', fact: '事实', 事实: '事实', grow: '成长', hold: '永久',
  群聊: '群聊', 主动: '主动', 折叠摘要: '折叠摘要', 核心折叠: '核心折叠',
  ombre_dynamic: 'Ombre动态', ombre_feel: 'Ombre感受', companion_game: '游戏', companion_phone: '看手机',
  preference: '偏好', 偏好: '偏好', promise: '约定', 约定: '约定', relationship: '关系',
  follow_up: '待跟进', companion_daily_plan: '日计划', companion_assistant: '助手',
  roam_postcard: '明信片素材', // roam.ts 双写里给前端画图的原料行，与真回忆「明信片」并存，标清楚防混淆
  pet_trip: '宠物旅行', pet_souvenir: '宠物纪念', pet_adventure: '宠物冒险',
  st_relation: '角色印象', st_plan: '计划', st_archive: '档案',
};
const CAT_COLOR: Record<string, string> = {
  companion_felt: '#b8a4d8', 感受: '#b8a4d8', companion_explore: '#90b8d8', 探索: '#90b8d8',
  companion_diary: '#e8a0b0', companion_bottle: '#7fb0c8', user_said: '#d4728a', companion_said: '#d4728a',
  dialogue: '#e8a0b0', 对话: '#e8a0b0', fact: '#8cc8b0', 事实: '#8cc8b0', grow: '#b8a4d8', hold: '#c8a870',
  群聊: '#e0a878', 主动: '#c99ad8', 折叠摘要: '#a0b890', 核心折叠: '#d0b060',
  ombre_dynamic: '#9aa8c8', ombre_feel: '#c89aa8',
  preference: '#9fc88c', 偏好: '#9fc88c', promise: '#d8b878', 约定: '#d8b878', relationship: '#d494a8',
  follow_up: '#d8c088', companion_daily_plan: '#88b4d8', companion_assistant: '#a8b0c8',
  roam_postcard: '#7fb0c8', pet_trip: '#c89a70', pet_souvenir: '#c8ae7e', pet_adventure: '#b08858',
  st_relation: '#d494a8', st_plan: '#88b4d8', st_archive: '#a0a8b0',
};
const catLabel = (c: string) => CAT_LABEL[c] || c;
const catColor = (c: string) => CAT_COLOR[c] || '#c8b090';

// 情绪坐标 → 星的色温：暖金(开心) → 米白(平) → 冷蓝(低落)；没有坐标 = 中性象牙白。
function starColor(valence: number | null): string {
  if (valence == null) return '#f0e8d8';
  if (valence >= 0.60) return '#ffd9a0'; // 暖金
  if (valence >= 0.48) return '#ffeede'; // 暖白
  if (valence >= 0.36) return '#cfc6ec'; // 灰紫
  return '#a9c3de';                      // 冷蓝
}

// 确定性伪随机(星的位置只由记忆 id 决定，每次打开长得一样，像真的星座)。
function hash01(n: number, salt: number): number {
  let x = (n * 374761393 + salt * 668265263) >>> 0;
  x = (x ^ (x >> 13)) >>> 0; x = (x * 1274126177) >>> 0;
  return ((x ^ (x >> 16)) >>> 0) / 4294967296;
}

const W = 800, H = 800, CX = 400, CY = 400;

export function MemoryStarmap() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [aiId, setAiId] = useState(currentAiId);
  const [showPick, setShowPick] = useState(false);
  const cacheKey = `memory-starmap-${aiId}`;
  const [mems, setMems] = useState<StarMem[]>(() => getCache<StarMem[]>(cacheKey) ?? []);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<StarMem | null>(null);

  const load = async () => {
    setLoading(true);
    // 有的库没有 valence 列 → 先带 valence 查，失败退回不带(星就全用中性色)。
    let rows: any[] | null = null;
    const q1 = await supabase.from('companion_memory')
      .select('id, category, content, importance, created_at, valence, source_id')
      .eq('ai_id', aiId).eq('archived', false)
      .order('created_at', { ascending: false }).limit(300);
    if (!q1.error) rows = q1.data;
    else {
      const q2 = await supabase.from('companion_memory')
        .select('id, category, content, importance, created_at')
        .eq('ai_id', aiId).eq('archived', false)
        .order('created_at', { ascending: false }).limit(300);
      rows = (q2.data || []).map((r: any) => ({ ...r, valence: null }));
    }
    const data = (rows || []).map((r: any) => ({
      id: r.id, category: r.category || '其他', content: r.content || '',
      importance: r.importance || 0, created_at: r.created_at,
      valence: typeof r.valence === 'number' ? r.valence : null,
      source_id: r.source_id || null,
    })) as StarMem[];
    setMems(data);
    setCache(cacheKey, data);
    setLoading(false);
  };

  // 切角色：有缓存读缓存，没有才拉一次(手动刷新纪律)。
  useEffect(() => {
    const c = getCache<StarMem[]>(cacheKey);
    if (c) setMems(c);
    else load();
    setView({ tx: 0, ty: 0, k: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiId]);

  // —— 星座布局：按分类分簇，簇心沿黄金角螺旋铺开，星在簇内伪随机散布 ——
  const layout = useMemo(() => {
    const byCat = new Map<string, StarMem[]>();
    for (const m of mems) {
      const arr = byCat.get(m.category) || [];
      arr.push(m); byCat.set(m.category, arr);
    }
    const cats = [...byCat.entries()].sort((a, b) => b[1].length - a[1].length);
    const n = cats.length || 1;
    const clusters = cats.map(([cat, arr], i) => {
      const ang = i * 2.39996; // 黄金角
      const r = n === 1 ? 0 : 105 + 195 * Math.sqrt(i / n);
      const cx = CX + r * Math.cos(ang), cy = CY + r * Math.sin(ang);
      const cr = 42 + 11 * Math.sqrt(arr.length); // 簇半径随条数长大
      const stars = arr.map((m) => {
        const a = hash01(m.id, 7) * Math.PI * 2;
        const d = Math.sqrt(hash01(m.id, 13)) * cr;
        return { m, x: cx + d * Math.cos(a), y: cy + d * Math.sin(a) };
      });
      return { cat, cx, cy, cr, stars, count: arr.length };
    });
    return clusters;
  }, [mems]);

  // 3D 主视角与下方证据星图共用同一批分类/真实记录；点击分类绒籽仍回到下方已有记忆详情。
  const sphereItems = useMemo(() => layout.map((c) => ({
    id: c.cat,
    label: catLabel(c.cat),
    value: c.count,
    color: catColor(c.cat),
    children: c.stars.slice(0, 5).map((star) => ({
      id: star.m.id,
      label: star.m.content.slice(0, 18) || '记忆原件',
      value: Math.max(1, star.m.importance || 1),
      detail: star.m.content,
    })),
  })), [layout]);

  // 二二九批·候选A"成长脉络"：演变记忆的 source_id 本来就是 evolve:<证据id组>——把每条演变记忆
  // 画成连向它证据星的金色细线，星图从"散点夜空"长出"看得见TA怎么变的脉络"。纯读现有数据零token。
  const evolveEdges = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    for (const c of layout) for (const s of c.stars) pos.set(String(s.m.id), { x: s.x, y: s.y });
    const edges: Array<{ k: string; x1: number; y1: number; x2: number; y2: number }> = [];
    for (const c of layout) for (const s of c.stars) {
      const sid = String((s.m as any).source_id || '');
      if (!sid.startsWith('evolve:')) continue;
      for (const tid of [...new Set(sid.slice(7).split(',').map((t) => t.trim()).filter(Boolean))]) { // Set去重防模型输出重复编号造成同key双线
        const p = pos.get(tid);
        if (p) edges.push({ k: `${s.m.id}-${tid}`, x1: s.x, y1: s.y, x2: p.x, y2: p.y });
      }
    }
    return edges.slice(0, 120); // 理智上限，防未来演变记忆极多时把图画成毛线团
  }, [layout]);

  // —— 平移 / 缩放（pointer events：单指拖动平移，双指捏合缩放；另配 +/- 按钮与复位）——
  const [view, setView] = useState({ tx: 0, ty: 0, k: 1 });
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ tx: number; ty: number; k: number; cx: number; cy: number; dist: number; moved: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const dist = pts.length >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    gesture.current = { ...view, cx, cy, dist, moved: 0 };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const g = gesture.current;
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    g.moved = Math.max(g.moved, Math.hypot(cx - g.cx, cy - g.cy));
    // 屏幕像素 → viewBox 单位（svg 宽映射 800）
    const rect = svgRef.current?.getBoundingClientRect();
    const unit = rect ? W / rect.width : 1;
    let k = g.k;
    if (pts.length >= 2) {
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      // 两指只缩放、不平移时质心可能不动；把捏合幅度也记入 moved，避免抬指误触绒籽。
      g.moved = Math.max(g.moved, Math.abs(d - g.dist));
      if (g.dist > 0) k = Math.min(4, Math.max(0.5, g.k * (d / g.dist)));
    }
    setView({ k, tx: g.tx + (cx - g.cx) * unit, ty: g.ty + (cy - g.cy) * unit });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      // 拖动超过阈值就吞掉随后的点按(防拖完误开记忆卡)
      if ((gesture.current?.moved || 0) > 8) { suppressTap.current = true; setTimeout(() => { suppressTap.current = false; }, 120); }
      gesture.current = null;
    } else {
      // 剩一指：重开一段手势，防跳变
      const pts = [...pointers.current.values()];
      gesture.current = { ...view, cx: pts[0].x, cy: pts[0].y, dist: 0, moved: gesture.current?.moved || 0 };
    }
  };
  const suppressTap = useRef(false);
  const zoomBy = (f: number) => setView((v) => ({ ...v, k: Math.min(4, Math.max(0.5, v.k * f)) }));

  const role = roles.find((r) => r.id === aiId);
  const fmtDate = (iso: string) => bjDayKey(Date.parse(iso));
  const selectedRelated = useMemo(() => selected ? mems.filter((m) => m.id !== selected.id && m.category === selected.category).slice(0, 3) : [], [selected, mems]);
  // 五六七〇批：空夜空可点。带着星图正在看的角色跳转，零 fetch 零模型。
  // 加载遮罩仍不给入口。
  const goEmptySky = (page: 'memory' | 'chat') => {
    const st = useAppStore.getState();
    if (aiId) st.setCurrentAiId(aiId);
    st.setPage(page);
  };

  return (
    <div className="h-full overflow-y-auto px-5 pt-3 pb-5 space-y-4 geo-pattern">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头（金焦点=天上的星数） */}
      <EditorialHeader
        kicker="Starmap"
        title="记忆星图"
        subtitle={`${role?.name || '当前角色'}的记忆，一条一颗会发光的Fall绒籽`}
        focusValue={mems.length}
        focusLabel="stars"
        controls={
          <button onClick={load} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all" title="重新拉取该角色的记忆">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        }
      />

      {/* 角色选择（星图按角色分，一次看一个人的星空） */}
      <button onClick={() => setShowPick(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-cream-dark/20 dark:border-accent/10 text-[13px] text-brown">
        <RoleAvatar name={role?.name} color={role?.color} avatar={role?.avatar} size={24} />
        {role?.name || '当前角色'}的记忆Fall
        <ChevronDown size={15} className="ml-auto text-brown-light/30" />
      </button>
      <RolePickerModal open={showPick} onClose={() => setShowPick(false)} title="看谁的记忆星图"
        options={roles.map((r) => ({ id: r.id, name: r.name, color: r.color, avatar: r.avatar }))}
        value={aiId} onSelect={(id) => setAiId(id)} />

      <StarlightConstellation
        items={sphereItems}
        center={mems.length}
        centerSub="当前加载 · 最多300条"
        ariaLabel="当前角色的3DFall记忆星球"
        caption="先看宇宙层级，再下探真实证据与原话"
        loading={loading}
        onSelect={(item) => {
          const record = mems.find((memory) => String(memory.id) === String(item.id));
          if (record) setSelected(record);
        }}
      />

      {/* —— Fall夜空：仍保留拖拽、缩放、点开原记忆的完整交互 —— */}
      <div className="hidden relative overflow-hidden rounded-3xl border border-cream-dark/25 dark:border-accent/12 shadow-[0_10px_34px_-14px_rgba(40,36,60,0.5)]"
        aria-hidden="true"
        data-memory-overview="starlight-constellation"
        style={{ background: 'radial-gradient(ellipse at 50% 28%, #2b3041 0%, #18252c 54%, #101820 100%)' }}>
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none" style={{ aspectRatio: '1/1' }} role="group" aria-label="可拖动、缩放并点开绒籽的Fall记忆星图"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <g transform={`translate(${CX + view.tx}, ${CY + view.ty}) scale(${view.k}) translate(${-CX}, ${-CY})`}>
            {/* 背景碎星尘(纯装饰，确定性摆放) */}
            {Array.from({ length: 70 }).map((_, i) => (
              <circle key={`d${i}`} cx={hash01(i + 1, 31) * W} cy={hash01(i + 1, 47) * H} r={hash01(i + 1, 53) * 0.9 + 0.25} fill="#ffffff" opacity={0.06 + hash01(i + 1, 61) * 0.1} />
            ))}
            {/* 全局星系骨架：极淡双轨道与双核只建立空间层级，不伪造记忆关系。 */}
            <ellipse cx={CX} cy={CY} rx="294" ry="154" fill="none" stroke="#e8d9b8" strokeWidth="1.1" strokeDasharray="2 12" opacity=".13" transform={`rotate(-18 ${CX} ${CY})`} />
            <ellipse cx={CX} cy={CY} rx="226" ry="318" fill="none" stroke="#9db8ce" strokeWidth=".8" strokeDasharray="1 15" opacity=".1" transform={`rotate(24 ${CX} ${CY})`} />
            <circle cx={CX} cy={CY} r="34" fill="#e8d9b8" opacity=".035" />
            <circle cx={CX} cy={CY} r="14" fill="none" stroke="#f2dfb6" strokeWidth="1" opacity=".18" />
            {/* 双核只表示“我 ↔ 当前角色”的观测中心，不增加任何记忆记录或关系边。 */}
            <line x1={CX - 6} y1={CY} x2={CX + 6} y2={CY} stroke="#e8d9b8" strokeWidth=".8" opacity=".3" />
            <circle cx={CX - 6} cy={CY} r="3.2" fill="#f5d28f" opacity=".72" />
            <circle cx={CX + 6} cy={CY} r="3.2" fill="#9db8ce" opacity=".72" />
            {/* 只画真实的“分类→该分类记忆”归属绒丝；不把相邻簇硬连成虚构关系。 */}
            {layout.map((c) => (
              <path key={`fibers-${c.cat}`} d={c.stars.map(({ x, y }) => `M${c.cx} ${c.cy}L${x} ${y}`).join('')} fill="none" stroke={catColor(c.cat)} strokeWidth={0.55} opacity={0.12} strokeLinecap="round" />
            ))}
            {/* 二二九批·成长脉络：演变记忆→它的证据星（金色细线，垫在星星下面） */}
            {evolveEdges.map((e) => (
              <line key={e.k} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="#e8c98a" strokeWidth={0.8} opacity={0.3} strokeDasharray="1 3" />
            ))}
            {/* 每朵分类Fall：花心 + 有真实记录对应的绒籽 + 分类小标 */}
            {layout.map((c) => (
              <g key={c.cat} role="button" tabIndex={0} aria-label={`${catLabel(c.cat)}星座，共${c.count}条记忆`} onClick={() => { if (!suppressTap.current && c.stars[0]) setSelected(c.stars[0].m); }} onKeyDown={(e) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (c.stars[0]) setSelected(c.stars[0].m); } }} style={{ cursor: c.stars.length ? 'pointer' : 'default' }}>
                <circle cx={c.cx} cy={c.cy} r={c.cr + 10} fill={catColor(c.cat)} opacity={0.05} />
                <circle cx={c.cx} cy={c.cy} r={c.cr + 6} fill="none" stroke={catColor(c.cat)} strokeWidth=".8" strokeDasharray="2 7" opacity=".18" />
                <circle cx={c.cx} cy={c.cy} r={5.5} fill={catColor(c.cat)} opacity={0.14} />
                {/* 分类簇心也保留星图的“主星”层次，只是换成一颗更大的Fall花冠。 */}
                <FallSeedGlyph x={c.cx} y={c.cy} size={7.4} color={catColor(c.cat)} opacity={0.76} emphasis />
                {c.stars.map(({ m, x, y }) => {
                  // 低重要度也要看得见完整伞毛；重要度改由亮度、光晕和强调层级表达。
                  const size = 2.6 + Math.min(5, m.importance) * 0.65;
                  const glow = 0.4 + Math.min(5, m.importance) * 0.12;
                  return (
                    <g key={m.id} role="button" tabIndex={0} aria-label={`${catLabel(m.category)}记忆：${m.content.slice(0, 48)}`}
                      onClick={() => { if (!suppressTap.current) setSelected(m); }}
                  onKeyDown={(e) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSelected(m); } }}
                      style={{ cursor: 'pointer' }}>
                      <circle cx={x} cy={y} r={size * 2.8} fill={starColor(m.valence)} opacity={glow * 0.13} />
                      {/* 每条真实记忆都是一颗完整的Fall绒籽；不再用简化四芒星代替。 */}
                      <FallSeedGlyph x={x} y={y} size={size} color={starColor(m.valence)} opacity={glow} emphasis={m.importance >= 4} />
                      {/* 扩大点按热区(手机上小星星不好点) */}
                      <circle cx={x} cy={y} r={Math.max(42, size * 5.5)} fill="transparent" />
                    </g>
                  );
                })}
                <text x={c.cx} y={c.cy + c.cr + 20} textAnchor="middle" fontSize={18} fill={catColor(c.cat)} opacity={0.82} style={{ fontFamily: 'inherit', paintOrder: 'stroke', stroke: '#101820', strokeWidth: 3, strokeOpacity: 0.72 }}>
                  {catLabel(c.cat)} · {c.count}
                </text>
              </g>
            ))}
          </g>
        </svg>
        {/* 缩放控件(双指捏合不便时的兜底) */}
        <div className="absolute right-2.5 bottom-2.5 flex flex-col gap-1.5">
          <button onClick={() => zoomBy(1.3)} aria-label="放大记忆星图" title="放大" className="p-2 rounded-xl bg-white/10 text-white/70 hover:bg-white/20 active:opacity-75 backdrop-blur-sm transition-all"><ZoomIn size={14} /></button>
          <button onClick={() => zoomBy(1 / 1.3)} aria-label="缩小记忆星图" title="缩小" className="p-2 rounded-xl bg-white/10 text-white/70 hover:bg-white/20 active:opacity-75 backdrop-blur-sm transition-all"><ZoomOut size={14} /></button>
          <button onClick={() => setView({ tx: 0, ty: 0, k: 1 })} aria-label="让记忆星图回正" className="p-2 rounded-xl bg-white/10 text-white/70 hover:bg-white/20 active:opacity-75 backdrop-blur-sm transition-all" title="回正"><Locate size={14} /></button>
        </div>
        {loading && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-white/50 pgy-overlay">正在采集星光…</div>}
        {!loading && mems.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white/40 gap-1.5 pointer-events-none">
              <FallMark className="w-16 h-16 text-white/50" color="currentColor" />
            <div className="text-[12px]">这片夜空还没有星星</div>
            <p className="text-[11px] text-white/50 mt-1 pointer-events-auto">
              去
              <button type="button" onClick={() => goEmptySky('memory')} className="text-white/80 underline-offset-2 hover:underline hover:text-white mx-0.5">记忆中枢</button>
              记下一条，或先
              <button type="button" onClick={() => goEmptySky('chat')} className="text-white/80 underline-offset-2 hover:underline hover:text-white mx-0.5">聊几句</button>
            </p>
          </div>
        )}
      </div>

      {/* 常驻小图例：不用先展开说明，用户在星图旁就能读懂绒籽的大小、亮度与色温。 */}
      <div className="hidden flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[10px] text-brown-light/48" data-memory-legend="starlight" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5"><FallMark className="w-4 h-4" color="#c8a470" />绒籽 = 一条记忆</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#f5d28f] shadow-[0_0_6px_#f5d28f]" />越亮越重要</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#a9c3de]" />色温 = 当时心情</span>
        <span className="inline-flex items-center gap-1"><span className="w-5 border-t border-dashed border-[#e8c98a]/70" />金虚线 = 已有证据</span>
      </div>

      {/* 七八〇批：图例说明收进可折叠，文案未改 */}
      <Expl className="px-1" summary="星星怎么读" text="一颗Fall绒籽 = 一条记忆：越重要越亮越毛茸茸；颜色是那一刻的心情色温——暖金偏开心、冷蓝偏低落、米白是平静或没记录情绪。同一花心伸出的绒丝只表示它们属于同一分类；金色虚线才是已有证据串起的成长脉络。拖动可平移，双指捏合或右下按钮缩放，点绒籽看原记忆。" />

      {/* 记忆内容卡（细线边框半透明模糊卡） */}
      {selected && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setSelected(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-5 space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setSelected(null)} label="关闭记忆详情" />
            <div className="flex items-center justify-between">
              <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ background: `${catColor(selected.category)}22`, color: catColor(selected.category) }}>
                {catLabel(selected.category)}
              </span>
              <span className="text-[10px] text-brown-light/35">{fmtDate(selected.created_at)}</span>
            </div>
            <p className="text-[13px] text-brown leading-relaxed max-h-[46vh] overflow-y-auto whitespace-pre-wrap">{selected.content}</p>
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-cream-dark/12 dark:border-accent/10 bg-cream/35 dark:bg-white/[.035] px-3 py-2 text-[10px] text-brown-light/52">
              <span>来源 · {selected.source_id ? String(selected.source_id).slice(0, 30) : '记忆账'}</span>
              <span className="text-right">同一星座 · {mems.filter((m) => m.category === selected.category).length} 条</span>
              <span>情绪色温 · {selected.valence == null ? '未记录' : selected.valence >= .6 ? '暖金' : selected.valence < .36 ? '冷蓝' : '中性'}</span>
              <span className="text-right">重要度 · {selected.importance || 0}/5</span>
            </div>
            {selectedRelated.length > 0 && <div className="border-t border-cream-dark/12 dark:border-accent/10 pt-2 space-y-1.5">
              <div className="text-[10px] text-brown-light/38">同一星座的邻近记忆</div>
              {selectedRelated.map((m) => <button key={m.id} type="button" onClick={() => setSelected(m)} className="w-full text-left text-[10.5px] text-brown-light/62 leading-relaxed truncate hover:text-accent">· {m.content}</button>)}
            </div>}
            {selected.importance > 0 && (
              <div className="flex items-center gap-[3px]">
                {Array.from({ length: 5 }).map((_, i) => <FallMark key={i} className={`w-4 h-4 ${i < selected.importance ? 'opacity-90' : 'opacity-20'}`} color={i < selected.importance ? '#c8a470' : 'currentColor'} />)}
              </div>
            )}
            <button onClick={() => setSelected(null)} className="w-full py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px] active:scale-[0.98] transition-transform">合上</button>
          </div>
        </div>
      )}
    </div>
  );
}
