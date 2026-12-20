import { useState, useEffect, useMemo } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { FileText, RefreshCw, Brain, Activity, Moon, Smile, BookOpen, Sparkles, Camera, Music, BookOpenCheck, Calendar, Lock, ListTodo, PiggyBank, Puzzle, Compass, Waves, HelpCircle, BarChart3, PenLine } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { useChatStore } from '../stores/chatStore';
import { useAppStore } from '../stores/appStore';
import { generateSummaries } from '../utils/summaryGen';
import { claimDailyRefresh, getCache, markDailyRefresh, releaseDailyRefresh, setCache } from '../utils/dataCache';
import { VizChart, type VizSpec } from './VizChart';
import { FallMark } from './StarlightGlyphs';
import { fetchVizSpec } from '../utils/vizData';
import { withDeadline } from '../utils/asyncDeadline.ts';

interface SummaryData {
  module: string;
  summary: string;
  latest_items: Array<{ content: string; date?: string; category?: string }>;
  token_estimate: number;
  updated_at: string;
}

interface ModuleSummaryProps { module: string; moduleName: string; generatePrompt: string; footer?: React.ReactNode; aiId?: string; bare?: boolean; hideViz?: boolean; overviewOnly?: boolean; }

// 每板块：专属图标 + 主色(白天鲜亮 day / 夜间柔和 night，渲染时按模式选，颜色不进缓存)。图表形式由 vizData 决定。
const M: Record<string, { icon: any; color: string; day: string; night: string; tint: string }> = {
  memory:  { icon: Brain, color: 'text-accent', day: '#e6c684', night: '#b89b6e', tint: 'from-accent/5' },
  persona: { icon: Activity, color: 'text-gold', day: '#f0d488', night: '#c9a95c', tint: 'from-gold/5' },
  dream:   { icon: Moon, color: 'text-sky', day: '#a6cbe8', night: '#7f9bb5', tint: 'from-sky/5' },
  mood:    { icon: Smile, color: 'text-amber', day: '#f0d090', night: '#c2a079', tint: 'from-amber/5' },
  diary:   { icon: BookOpen, color: 'text-rose-warm', day: '#f0aec0', night: '#bd8b93', tint: 'from-rose-warm/5' },
  mumble:  { icon: Sparkles, color: 'text-lavender', day: '#cbb4e6', night: '#9a86b0', tint: 'from-lavender/5' },
  phone:   { icon: Camera, color: 'text-mint', day: '#a8dcc0', night: '#84ac97', tint: 'from-mint/5' },
  music:   { icon: Music, color: 'text-mint', day: '#a8dcc0', night: '#84ac97', tint: 'from-mint/5' },
  reading: { icon: BookOpenCheck, color: 'text-sky', day: '#a6cbe8', night: '#7f9bb5', tint: 'from-sky/5' },
  countdown: { icon: Calendar, color: 'text-peach', day: '#f2c3a0', night: '#c2a079', tint: 'from-peach/5' },
  doi:     { icon: Lock, color: 'text-rose-warm', day: '#f0aec0', night: '#bd8b93', tint: 'from-rose-warm/5' },
  todo:    { icon: ListTodo, color: 'text-mint', day: '#a8dcc0', night: '#84ac97', tint: 'from-mint/5' },
  money:   { icon: PiggyBank, color: 'text-gold', day: '#ecd79a', night: '#c7a86a', tint: 'from-gold/5' },
  games:   { icon: Puzzle, color: 'text-lavender', day: '#cbb4e6', night: '#9a86b0', tint: 'from-lavender/5' },
  poem:    { icon: PenLine, color: 'text-peach', day: '#f2c3a0', night: '#c2a079', tint: 'from-peach/5' },
  roaming: { icon: Compass, color: 'text-lavender', day: '#cbb4e6', night: '#9a86b0', tint: 'from-lavender/5' },
  diary_space: { icon: Lock, color: 'text-rose-warm', day: '#f0aec0', night: '#bd8b93', tint: 'from-rose-warm/5' }, // 八九三批：带锁日记从'diary'正名后的专属主题
  bottle:  { icon: Waves, color: 'text-sky', day: '#a6cbe8', night: '#7f9bb5', tint: 'from-sky/5' },
  qa:      { icon: HelpCircle, color: 'text-sky', day: '#a6cbe8', night: '#7f9bb5', tint: 'from-sky/5' },
};
const DEFAULT_M = { icon: BarChart3, color: 'text-brown-light/40', day: '#bfa268', night: '#a89478', tint: 'from-transparent' };

function emptyVizSpec(module: string, hex: string): VizSpec {
  return module === 'roaming'
    ? { form: 'orbits', items: [], center: '0', centerSub: '次探索', hex }
    : { form: 'bars', series: new Array(14).fill(0), hex };
}


export function ModuleSummary({ module, moduleName, generatePrompt, footer, aiId, bare, hideViz, overviewOnly }: ModuleSummaryProps) {
  const storeAiId = useAppStore((s) => s.currentAiId);
  const currentAiId = aiId || storeAiId; // 传了 aiId 就看那个角色(概览图/摘要随所选角色)，没传=当前角色，行为不变
  const [data, setData] = useState<SummaryData | null>(null);
  const [viz, setViz] = useState<VizSpec | null>(null);
  const [generating, setGenerating] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const theme = M[module] || DEFAULT_M;
  const isDark = useAppStore((s) => s.darkMode === 'dark');
  const hex = isDark ? theme.night : theme.day; // 白天鲜亮/夜间柔和，随主题即时切
  const ThemeIcon = theme.icon;
  // 共享概览只显示一张3DFall信息图；真实文字和明细仍在下方展开区，不再重复摆第二张横条/环图。
  const effectiveOverviewOnly = overviewOnly ?? true;

  const summaryCacheKey = `modsummary-v1-${module}-${currentAiId}`;
  const load = async (force = false) => {
    if (!force) {
      const cached = getCache<SummaryData>(summaryCacheKey);
      if (cached) setData(cached);
      if (!claimDailyRefresh(summaryCacheKey)) return;
    } else {
      markDailyRefresh(summaryCacheKey);
    }
    // 二二六〇批（w8f1留观·2210同款病）：查询失败要退回当日核对名额，否则首载失败钉死一天不再重试；
    // 没有摘要行（真没生成过）不算失败，名额照常消耗——手动生成后走 force 路不受影响。
    const { data: row, error } = await supabase.from('module_summaries').select('*').eq('ai_id', currentAiId).eq('module', module).limit(1);
    if (error) { releaseDailyRefresh(summaryCacheKey); return; }
    if (row && row[0]) { setData(row[0] as any); setCache(summaryCacheKey, row[0] as any); }
  };

  // 可视化统计图数据：本机缓存秒开；24小时内重进页面不再查云，过期后至多静默核对一次。
  const vizCacheKey = `modviz${module === 'memory' ? '16' : '15'}-${module}-${currentAiId}`; // v16记忆图改读V2语义层，不能沿用“核心折叠占比”旧缓存
  const loadViz = async (force = false) => {
    if (!force) {
      const c = getCache<VizSpec>(vizCacheKey);
      if (c) setViz(c);
      // 刷新名额可能已被本页上一实例领取；没有缓存时仍要立即落一个对应板块的空图，
      // 不能让“统计中…”因为另一路请求结束/挂起而永远留在漫游概览。
      if (!claimDailyRefresh(vizCacheKey)) { if (!c) setViz(emptyVizSpec(module, hex)); return; }
    } else {
      markDailyRefresh(vizCacheKey);
    }
    const timeoutFallback = emptyVizSpec(module, hex);
    const spec = await withDeadline(fetchVizSpec(module, currentAiId, hex), 8000, timeoutFallback);
    if (spec === timeoutFallback) { setViz((prev) => prev || timeoutFallback); releaseDailyRefresh(vizCacheKey); return; }
    // 二五九批·空间页探子：fetchVizSpec的失败兜底和"真没数据"都是全0空柱——分不清，所以：
    // 空图一律不落缓存(真空表重查也就几个head查询)；已经显示着非空图时也不被空图覆盖(读取失败≠没数据)。
    const isEmpty = (s: any) => !s || (s.form === 'bars' && Array.isArray(s.series) && s.series.every((v: number) => !v) && !s.items?.length);
    // 二二六〇批：空图（失败兜底和真空表分不清）一并退名额——真空表重查也就几个head查询（上面既有结论），
    // 换来失败后下次进页面就能自愈，而不是钉死到明天。
    if (isEmpty(spec)) { setViz((prev: any) => (isEmpty(prev) ? spec : prev)); releaseDailyRefresh(vizCacheKey); return; }
    setViz(spec); setCache(vizCacheKey, spec);
  };
  useEffect(() => { load(false); loadViz(false); /* eslint-disable-next-line */ }, [module, currentAiId]);
  // 页面右上角(4+1)的刷新会广播 'viz-refresh' → 统计图跟着重算(不再单独放刷新按钮)
  useEffect(() => {
    const h = () => { loadViz(true); load(true); };
    window.addEventListener('viz-refresh', h);
    return () => window.removeEventListener('viz-refresh', h);
    // eslint-disable-next-line
  }, [module, currentAiId]);

  const handleGenerate = async () => {
    setGenerating(true);
    const budget = useAppStore.getState().singleSummaryBudget;
    const res = await generateSummaries([currentAiId], [module], budget, { force: true }); // 手动点"生成摘要"=强制刷新，不走断点跳过
    if (res.channel) { setGenerating(false); await load(true); await loadViz(true); window.dispatchEvent(new CustomEvent('summary-updated')); return; }
    const { sendSilent } = useChatStore.getState();
    if (sendSilent) sendSilent(`${generatePrompt}\n注意：摘要token上限${budget}tokens，请控制在此范围内。`, undefined, currentAiId);
    setTimeout(() => { setGenerating(false); setTimeout(() => { load(true); loadViz(true); window.dispatchEvent(new CustomEvent('summary-updated')); }, 10000); }, 3000);
  };

  const formatDate = (iso: string) => { const d = bjShift(Date.parse(iso)); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; }; // 二九三〇批：北京钟
  const latestItems = Array.isArray(data?.latest_items) ? data!.latest_items : [];
  // 漫游运行时页面每秒更新一次计时。这里必须保持统计图 props 的引用稳定，
  // 否则一次纯文字滴答会被 3D 场景误判为数据变化并销毁／重建 WebGL。
  const themedViz = useMemo(() => (viz ? { ...viz, hex, dark: isDark } : null), [viz, hex, isDark]);
  const vizContextText = data?.summary || latestItems[0]?.content;
  const vizContextDetails = useMemo(
    () => [data?.summary, ...latestItems.map((item) => item.content)].filter((text): text is string => Boolean(text)).slice(0, 5),
    [data?.summary, data?.latest_items],
  );

  return (
    <div className={`space-y-3 relative overflow-hidden ${bare ? 'px-0.5 py-1' : `page-card bg-gradient-to-br ${theme.tint} to-transparent`}`}>
      {/* 记忆板块的角标也沿用Fall花冠，不再混入旧四芒星装饰。 */}
      <FallMark className="absolute -top-2 -right-2 w-12 h-12 pointer-events-none opacity-[.09]" color={hex} />
      <div className="relative flex items-center justify-between">
        <button onClick={() => setExpanded(!expanded)} className="flex items-center gap-2 text-[11px] text-brown-light/45">
          <div className={`w-6 h-6 rounded-lg bg-white/60 dark:bg-[#1c1a17]/50 flex items-center justify-center ${theme.color}`}><ThemeIcon size={13} strokeWidth={1.6} /></div>
          {moduleName}概览
          <span className={`text-brown-light/30 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}>▼</span>
        </button>
        <div className="flex items-center gap-2">
          <button onClick={handleGenerate} disabled={generating} className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/10 text-gold text-[10px] font-medium hover:bg-gold/20 transition-colors disabled:opacity-50">
            {generating ? <><RefreshCw size={10} className="animate-spin" /> 生成中</> : <><FileText size={10} /> 生成摘要</>}
          </button>
        </div>
      </div>

      {/* 可视化统计图：每板块不同形式(免token，随数据统计出来) */}
      {!hideViz && (themedViz ? <VizChart spec={themedViz} overviewOnly={effectiveOverviewOnly} contextText={vizContextText} contextDetails={vizContextDetails} /> : <div className="h-12 flex items-center justify-center text-[10px] text-brown-light/25">统计中…</div>)}

      {/* 附加内容(如日记的作者占比横条)：并进同一张卡，不再单独开卡 */}
      {footer && <div className="relative border-t border-cream-dark/10 pt-2.5">{footer}</div>}

      {expanded && (
        <div className="space-y-2.5 animate-fade-in border-t border-cream-dark/10 pt-2.5">
          <div className="text-[12px] text-brown leading-relaxed bg-cream/50 dark:bg-[#1c1a17]/40 rounded-xl p-3 whitespace-pre-wrap">
            {data?.summary || '还没有文字摘要，点「生成摘要」让 TA 概括一下（这一步才用 token；上面的概览图是免费自动统计的）。'}
          </div>
          {latestItems.length > 0 && (
            <div>
              <div className="text-[10px] text-brown-light/30 mb-1.5">最新内容</div>
              {latestItems.slice(0, 5).map((item, i) => (
                <div key={i} className="text-[11px] text-brown-light/60 leading-relaxed py-1 border-b border-cream-dark/10 last:border-0">
                  {item?.date && <span className="text-[10px] text-brown-light/25 mr-1.5">{item.date}</span>}
                  {String(item?.content || '').slice(0, 80)}{String(item?.content || '').length > 80 ? '…' : ''}
                </div>
              ))}
            </div>
          )}
          {data && <div className="text-[10px] text-brown-light/20 text-right">摘要更新于 {formatDate(data.updated_at)} · ~{data.token_estimate} tokens</div>}
        </div>
      )}
    </div>
  );
}
