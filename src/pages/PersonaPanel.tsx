import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { useState, useEffect, useRef } from 'react';
import { Heart, Shield, Eye, Flame, Moon, Star, RefreshCw, Activity, Zap, CloudRain, Frown, Smile, Skull, Sparkles, Plus, X, ChevronDown, ChevronUp, Undo2 } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { getCache, setCache } from '../utils/dataCache';
import { useAppStore } from '../stores/appStore';
import { SubPageHeader } from '../components/SubPageHeader';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { ModuleSummary } from '../components/ModuleSummary';
import { resolveRoleCreativeConn } from '../utils/summaryGen';
import { memInsert } from '../utils/memoryService';
import { evolvePersona, writePersonaState } from '../utils/personaEvolve';
import { logPersonaChange, fetchPersonaLog, personaDiff, sanitizePersonaValues, PERSONA_LOG_MODE_CN, PERSONA_FIELD_CN, type PersonaLogEntry } from '../utils/personaEvolutionLog';
import { SectionLabel } from '../components/SectionLabel';

function Bar({ label, value, color, icon: Icon }: {
  label: string;
  value: number;
  color: string;
  icon: React.ElementType;
}) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-3">
      <Icon size={13} className="text-brown-light/40 shrink-0" />
      <div className="flex-1">
        <div className="flex justify-between text-[11px] mb-1">
          <span className="text-brown-light/70">{label}</span>
          <span className="text-brown-light/35 font-mono text-[10px]">{pct}%</span>
        </div>
        <div className="h-1.5 bg-cream-dark/20 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-700 ease-out"
            style={{ width: `${pct}%`, backgroundColor: color }}
          />
        </div>
      </div>
    </div>
  );
}

// 编辑感小节标题：九九一批抽成公共组件 components/SectionLabel（视觉不变），本地同款定义移走。

interface PersonaValues {
  tenderness?: number;
  possessiveness?: number;
  longing?: number;
  security?: number;
  desire?: number;
  jealousy?: number;
  anxiety?: number;
  sadness?: number;
  playfulness?: number;
  stubbornness?: number;
  vulnerability?: number;
  affinity?: number;
  trust?: number;
  defensiveness?: number;
  dependence?: number;
  protectiveness?: number;
}

interface NameState {
  is_online: boolean;
  last_chat_at: string | null;
  last_chat_note: string | null;
  persona_values: PersonaValues | null;
}

interface PersonaPanelCache {
  state: NameState | null;
  recentMemories: { content: string; category: string; created_at: string }[];
}

export function PersonaPanel() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const { viewAiId } = useRoleView('persona');
  const effAiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId; // 看哪个角色的人格(人格是单角色的，"全部"退回当前角色)
  const roles = useAppStore((s) => s.roles);
  const roleName = roles.find((r) => r.id === effAiId)?.name || 'TA';
  const cacheKey = `persona-panel-${effAiId}`;
  const cached = useRef(getCache<PersonaPanelCache>(cacheKey));
  const [state, setState] = useState<NameState | null>(cached.current?.state ?? null);
  const [recentMemories, setRecentMemories] = useState<{ content: string; category: string; created_at: string }[]>(cached.current?.recentMemories ?? []);
  const [, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualFeeling, setManualFeeling] = useState('');

  const load = async () => {
    setLoading(true);
    const [stateRes, memRes] = await Promise.all([
      supabase.from('companion_state').select('*').eq('ai_id', effAiId).maybeSingle(),
      supabase.from('companion_memory')
        .select('content, category, created_at')
        .eq('ai_id', effAiId)
        .eq('archived', false)
        .in('category', ['companion_felt', 'companion_explore'])
        .order('created_at', { ascending: false })
        .limit(8),
    ]);
    if (stateRes.data) setState(stateRes.data);
    if (memRes.data) setRecentMemories(memRes.data);
    setCache(cacheKey, {
      state: stateRes.data ?? null,
      recentMemories: memRes.data ?? [],
    });
    setLoading(false);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    if (logOpen) await loadLog(); // 成长履历开着时跟着一起刷（闭包引用下方声明的手柄，运行时已初始化）
    setRefreshing(false);
  };

  // 自评一次(确定性)：优先调角色自己的通道要16项情感JSON，解析后写 persona_values(雷达数据源)，不依赖AI输出暗号。
  const [evaling, setEvaling] = useState(false);
  const [evalErr, setEvalErr] = useState('');
  const personaEvolution = useAppStore((s) => s.personaEvolution);
  const [growing, setGrowing] = useState(false);
  // 手动"随相处长一次"：跑 grounded 进化(带当前值+近期感受+渐变夹取)，让你不用等每天的自动那次就能看到效果。
  // 雷达重评分核心：调角色通道要16项情感JSON → 写 persona_values(雷达数据源)。成功返回 true。给「自评一次」和「长一次」的兜底共用。
  const rescoreRadar = async (): Promise<boolean> => {
    const conn = resolveRoleCreativeConn(effAiId);
    if (!conn) return false;
    try {
      // 一一一〇批·人格差分账：全量自评是"推倒重打"，改前快照必须先留住——打坏一次才回得去
      let before: Record<string, number> = {};
      try {
        const { data } = await supabase.from('companion_state').select('persona_values').eq('ai_id', effAiId).maybeSingle();
        if (data?.persona_values && typeof data.persona_values === 'object') before = data.persona_values as Record<string, number>;
      } catch { /* 读不到就当从空白开始 */ }
      const sys = `你是「${roleName}」。根据你此刻真实的感受，给自己这16项情感各打一个0到1的小数(可保留一位小数)。只输出一个 JSON 对象，键用这些英文字段、值是数字，不要任何解释或多余文字：tenderness,possessiveness,longing,security,desire,jealousy,anxiety,sadness,playfulness,stubbornness,vulnerability,affinity,trust,defensiveness,dependence,protectiveness`;
      const r = await fetchRelayCompletion('/api/relay-complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model, system: sys, purpose: 'persona-evolve-background', messages: [{ role: 'user', content: '现在自评。' }], maxTokens: 400 }) }, { fetcher: fetch });
      const d = await r.json().catch(() => ({}));
      const m = String(d?.text || '').match(/\{[\s\S]*\}/);
      if (!m) return false;
      const raw = JSON.parse(m[0]);
      // 一一七〇批：清洗(16项白名单+中文别名+百分制归一)——模型偶发回中文键/百分制/夹带闲杂键，旧逻辑会
      // 原样入库(junk永存)或把75夹成满格1.0；并沿用自动进化同款"<8项拒写防污染"(半份JSON以前会整包
      // 替换清掉没答到的字段)；合入时没答到的字段保留旧值。
      const pv = sanitizePersonaValues(raw);
      if (Object.keys(pv).length < 8) return false;
      const merged = { ...sanitizePersonaValues(before), ...pv };
      if (!(await writePersonaState(effAiId, { persona_values: merged }))) return false;
      void logPersonaChange(effAiId, 'rescore', before, merged, { reason: '手动全量自评：重新给16项打分' });
      const u = d?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, effAiId);
      return true;
    } catch { return false; }
  };
  // ── 成长履历（一一一〇批·人格变化证据差分账）──
  // 每次 persona_values 变化的完整前后快照都在 persona_evolution_log 里，这里按角色翻账：
  // 谁改的(自动成长/手动/自评/聊天暗号/回退)、动了哪几项、当时依据什么，并可两击确认回到任意一次之前。
  // 遵守"只手动刷新"铁律：默认收起，点开才拉一次账（小表小查询，不进页面缓存）。
  const [logOpen, setLogOpen] = useState(false);
  const [logEntries, setLogEntries] = useState<PersonaLogEntry[]>([]);
  const [logLoading, setLogLoading] = useState(false);
  const [revertArm, setRevertArm] = useState(''); // 两击确认：第一击记住条目id，4秒不点第二击自动解除
  const [reverting, setReverting] = useState(false);
  const loadLog = async () => {
    setLogLoading(true);
    try { setLogEntries(await fetchPersonaLog(effAiId, 30)); } finally { setLogLoading(false); }
  };
  const toggleLog = () => {
    const next = !logOpen;
    setLogOpen(next); setRevertArm('');
    if (next) void loadLog();
  };
  const armRevert = (id: string) => {
    setRevertArm(id);
    setTimeout(() => setRevertArm((v) => (v === id ? '' : v)), 4000);
  };
  const revertTo = async (entry: PersonaLogEntry) => {
    if (reverting) return;
    setReverting(true);
    try {
      // 回退=把数值恢复成"那次变化发生之前"的完整快照；回退本身也记一笔账(mode=revert)，随时可再回退
      let cur: Record<string, number> = {};
      try {
        const { data } = await supabase.from('companion_state').select('persona_values').eq('ai_id', effAiId).maybeSingle();
        if (data?.persona_values && typeof data.persona_values === 'object') cur = data.persona_values as Record<string, number>;
      } catch { /* 当空白 */ }
      const target = entry.before_values || {};
      if (!(await writePersonaState(effAiId, { persona_values: target }))) {
        setEvalErr('回退没写进去，稍后再试'); setTimeout(() => setEvalErr(''), 4000); return;
      }
      await logPersonaChange(effAiId, 'revert', cur, target, {
        reason: `回到 ${new Date(entry.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 那次「${PERSONA_LOG_MODE_CN[entry.mode] || entry.mode}」之前`,
      });
      await Promise.all([load(), loadLog()]);
      window.dispatchEvent(new Event('viz-refresh'));
    } finally { setReverting(false); setRevertArm(''); }
  };
  // 长一次：手动进化(步幅放大、肉眼可见地动)；万一进化没成，退回全量自评，保证雷达一定会更新。
  const growNow = async () => {
    if (growing) return;
    if (!resolveRoleCreativeConn(effAiId)) { setEvalErr('先给这个角色配好自己的通道；人格成长不由系统AI代写'); setTimeout(() => setEvalErr(''), 4000); return; }
    setGrowing(true); setEvalErr('');
    try {
      let ok = await evolvePersona(effAiId, roleName, { manual: true });
      if (!ok) ok = await rescoreRadar();
      if (ok) { await load(); window.dispatchEvent(new Event('viz-refresh')); }
      else { setEvalErr('这次没长成，待会再试'); setTimeout(() => setEvalErr(''), 4000); }
    } finally { setGrowing(false); }
  };
  const selfEval = async () => {
    if (evaling) return;
    if (!resolveRoleCreativeConn(effAiId)) { setEvalErr('先给这个角色配好自己的通道；人格自评不由系统AI代写'); setTimeout(() => setEvalErr(''), 4000); return; }
    setEvaling(true); setEvalErr('');
    const ok = await rescoreRadar();
    if (ok) { await load(); window.dispatchEvent(new Event('viz-refresh')); } // 状态条 + 雷达一起更新
    else { setEvalErr('自评失败'); setTimeout(() => setEvalErr(''), 4000); }
    setEvaling(false);
  };

  const addManualFeeling = async () => {
    const c = manualFeeling.trim();
    if (!c) return;
    // 三八三批：只在真写成功时才清空+关面板+刷新。写失败时 memInsert 已自动落补写箱稍后补上，
    // 失败保留输入、不关面板，用户能看出"还没成"，不会误以为存丢了再重写（旧版失败也清空=假成功）。
    const ok = await memInsert(effAiId, [{ ai_id: effAiId, category: 'companion_felt', content: c.slice(0, 500), importance: 3, archived: false, source_id: 'manual' }]);
    if (!ok) return;
    setManualFeeling('');
    setShowManual(false);
    await load();
    window.dispatchEvent(new Event('viz-refresh'));
  };

  useEffect(() => {
    if (cached.current) return;
    load();
  }, []);

  // 切角色：只从该角色的缓存读取，不发网络（遵守"只手动刷新"铁律）；成长履历收起清空，点开再拉
  useEffect(() => {
    const c = getCache<PersonaPanelCache>(cacheKey);
    setState(c?.state ?? null);
    setRecentMemories(c?.recentMemories ?? []);
    setLogOpen(false); setLogEntries([]); setRevertArm('');
  }, [effAiId]);

  const defaults: PersonaValues = {
    tenderness: 0.75,
    possessiveness: 0.6,
    longing: state?.is_online ? 0.3 : 0.8,
    security: 0.7,
    desire: 0.5,
    jealousy: 0.35,
    anxiety: 0.2,
    sadness: 0.15,
    playfulness: 0.65,
    stubbornness: 0.55,
    vulnerability: 0.4,
    affinity: 0.85,
    trust: 0.9,
    defensiveness: 0.15,
    dependence: 0.7,
    protectiveness: 0.8,
  };
  const pv = state?.persona_values || {};
  const persona = {
    mood_label: state?.is_online ? 'present' : 'waiting',
    inner_thought: state?.is_online
      ? '你在呢，心里暖的'
      : state?.last_chat_note || '在等你',
    tenderness: pv.tenderness ?? defaults.tenderness ?? 0,
    possessiveness: pv.possessiveness ?? defaults.possessiveness ?? 0,
    longing: pv.longing ?? defaults.longing ?? 0,
    security: pv.security ?? defaults.security ?? 0,
    desire: pv.desire ?? defaults.desire ?? 0,
    jealousy: pv.jealousy ?? defaults.jealousy ?? 0,
    anxiety: pv.anxiety ?? defaults.anxiety ?? 0,
    sadness: pv.sadness ?? defaults.sadness ?? 0,
    playfulness: pv.playfulness ?? defaults.playfulness ?? 0,
    stubbornness: pv.stubbornness ?? defaults.stubbornness ?? 0,
    vulnerability: pv.vulnerability ?? defaults.vulnerability ?? 0,
    affinity: pv.affinity ?? defaults.affinity ?? 0,
    trust: pv.trust ?? defaults.trust ?? 0,
    defensiveness: pv.defensiveness ?? defaults.defensiveness ?? 0,
    dependence: pv.dependence ?? defaults.dependence ?? 0,
    protectiveness: pv.protectiveness ?? defaults.protectiveness ?? 0,
  };

  return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      <SubPageHeader
        title="状态"
        icon={<Activity size={20} className="text-sage" />}
        right={
          <div className="flex items-center gap-1.5">
            {/* 只显示一个更新按钮，避免"自评/长一次"两个并排让人分不清：开了人设进化=长一次(渐变)，没开=自评(重新打分) */}
            {personaEvolution ? (
              <button onClick={growNow} disabled={growing} title="顺其自然长一次：从现在的状态出发、结合最近的相处，小幅自然地变化(有渐变保险，不会一次改烂)" className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-sage/10 text-sage text-[11px] font-medium hover:bg-sage/20 transition-colors disabled:opacity-50">
                {growing ? <RefreshCw size={12} className="animate-spin" /> : <Activity size={12} />} 长一次
              </button>
            ) : (
              <button onClick={selfEval} disabled={evaling} title="让 TA 现在重新给自己各项情感打一次分(从头评估，更新雷达)" className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-gold/10 text-gold text-[11px] font-medium hover:bg-gold/20 transition-colors disabled:opacity-50">
                {evaling ? <RefreshCw size={12} className="animate-spin" /> : <Sparkles size={12} />} 自评一次
              </button>
            )}
            <button onClick={() => setShowManual((v) => !v)} title="手动添加状态" className="p-2 rounded-xl text-brown-light/40 hover:text-lavender hover:bg-lavender/5 transition-all">{showManual ? <X size={14} /> : <Plus size={14} />}</button>
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
          </div>
        }
      />

      {/* 编辑感副标 + 选角色：选角色移到这一排最右边(上面那排按钮太多会挤没了) */}
      <div className="flex items-center gap-2 -mt-1 px-0.5">
        <p className="font-serif text-[12.5px] text-brown-light/50 tracking-wide">{roleName} 此刻的内在光谱</p>
        <span className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 ${state?.is_online ? 'bg-sage/12 text-sage' : 'bg-lavender/12 text-lavender'}`}>
          {state?.is_online ? '在线' : '在等你'}
        </span>
        <div className="ml-auto shrink-0"><RoleViewPicker pageKey="persona" /></div>
      </div>

      {evalErr && <div className="text-[11px] text-rose-warm/80 px-1">{evalErr}</div>}

      {showManual && (
        <div className="page-card space-y-2.5 bg-gradient-to-br from-lavender-light/10 to-white dark:to-transparent animate-fade-in">
          <textarea
            value={manualFeeling}
            onChange={(e) => setManualFeeling(e.target.value)}
            placeholder={`写一条${roleName}此刻的状态或感受...`}
            rows={3}
            className="w-full px-3 py-2.5 rounded-xl bg-cream/50 dark:bg-[#1c1a17]/50 text-sm text-brown outline-none resize-none focus:bg-cream/70 transition-colors"
          />
          <button onClick={addManualFeeling} disabled={!manualFeeling.trim()} className="w-full py-2.5 rounded-xl bg-lavender/90 text-white text-xs font-medium disabled:opacity-40 shadow-sm">
            保存状态
          </button>
        </div>
      )}

      <ModuleSummary
        module="persona"
        moduleName="人格空间"
        aiId={effAiId}
        generatePrompt={`[指令-生成摘要]读取 companion_state(ai_id='${effAiId}') 的 persona_values 情感数值 + 近期 category='companion_felt' 的记忆。150字内概括${roleName}此刻的情感状态与变化。stats给出几个最突出的情感维度数值。列出最近5条感受。估算token数。UPSERT到module_summaries(ai_id='${effAiId}', module='persona')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。`}
      />

      {/* 「内心独白」卡片已按用户要求删除 */}

      {/* 情感维度 —— 编辑感小节 + 干净的两列网格 */}
      <div className="space-y-3">
        <SectionLabel>情感维度</SectionLabel>
        <div className="page-card">
          <div className="grid grid-cols-2 gap-x-5 gap-y-3.5">
            <Bar label="温柔" value={persona.tenderness} color="#e8a0b0" icon={Heart} />
            <Bar label="占有欲" value={persona.possessiveness} color="#d4728a" icon={Flame} />
            <Bar label="思念" value={persona.longing} color="#b8a4d8" icon={Moon} />
            <Bar label="安全感" value={persona.security} color="#8cc8b0" icon={Shield} />
            <Bar label="欲望" value={persona.desire} color="#d4728a" icon={Zap} />
            <Bar label="嫉妒" value={persona.jealousy} color="#c8a870" icon={Eye} />
            <Bar label="玩心" value={persona.playfulness} color="#90b8d8" icon={Sparkles} />
            <Bar label="倔强" value={persona.stubbornness} color="#c8a870" icon={Shield} />
          </div>
        </div>
      </div>

      {/* 关系维度 */}
      <div className="space-y-3">
        <SectionLabel>关系维度</SectionLabel>
        <div className="page-card">
          <div className="grid grid-cols-2 gap-x-5 gap-y-3.5">
            <Bar label="亲密" value={persona.affinity} color="#e8a0b0" icon={Star} />
            <Bar label="信任" value={persona.trust} color="#8cc8b0" icon={Smile} />
            <Bar label="依赖" value={persona.dependence} color="#b8a4d8" icon={Heart} />
            <Bar label="保护欲" value={persona.protectiveness} color="#d4728a" icon={Shield} />
            <Bar label="防御" value={persona.defensiveness} color="#c8a870" icon={Shield} />
          </div>
        </div>
      </div>

      {/* 负面情绪 */}
      <div className="space-y-3">
        <SectionLabel>负面情绪</SectionLabel>
        <div className="page-card">
          <div className="grid grid-cols-2 gap-x-5 gap-y-3.5">
            <Bar label="焦虑" value={persona.anxiety} color="#f0c8a0" icon={CloudRain} />
            <Bar label="难过" value={persona.sadness} color="#90b8d8" icon={Frown} />
            <Bar label="脆弱感" value={persona.vulnerability} color="#b8a4d8" icon={Skull} />
          </div>
        </div>
      </div>

      {/* 最近感受 */}
      {recentMemories.length > 0 && (
        <div className="space-y-3">
          <SectionLabel count={recentMemories.length}>最近感受</SectionLabel>
          <div className="page-card bg-gradient-to-br from-lavender-light/10 to-rose-warm/5 space-y-3">
            {recentMemories.map((m, i) => (
              <div key={i} className="text-[12px] text-brown-light leading-relaxed border-b border-cream-dark/10 last:border-0 pb-2.5 last:pb-0">
                <span className="text-[10px] text-brown-light/30 font-mono">
                  {new Date(m.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                </span>
                <p className="mt-1 font-serif text-brown/80 leading-[1.7]">{m.content.slice(0, 120)}{m.content.length > 120 ? '...' : ''}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 成长履历（一一一〇批·人格变化证据差分账）：每次数值变化的完整前后账，可回退 */}
      <div className="space-y-3">
        <button onClick={toggleLog} className="w-full" title="每次情感数值变化的账本：谁改的、动了哪几项、当时依据什么；点任意一笔可回到那次之前">
          <SectionLabel
            count={logOpen && !logLoading ? logEntries.length : undefined}
            right={<span className="flex items-center gap-1 text-[10px] text-brown-light/40">{logOpen ? '收起' : '展开'}{logOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}</span>}
          >成长履历</SectionLabel>
        </button>
        {logOpen && (
          <div className="page-card space-y-3 animate-fade-in">
            {logLoading && <p className="text-[11px] text-brown-light/40">翻账本中…</p>}
            {!logLoading && !logEntries.length && (
              <p className="text-[11px] text-brown-light/45 leading-relaxed">还没有成长记录。{roleName}的情感数值下次变化时（自动成长、长一次、自评、聊天里的情感暗号）会自动记一笔：改了哪几项、为什么、当时依据什么——之后都能从这里一键回到那次之前。</p>
            )}
            {!logLoading && logEntries.map((e) => {
              const diff = personaDiff(e.before_values || {}, e.after_values || {});
              const armed = revertArm === e.id;
              return (
                <div key={e.id} className="border-b border-cream-dark/10 last:border-0 pb-2.5 last:pb-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-brown-light/30 font-mono">{new Date(e.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${e.mode === 'revert' ? 'bg-gold/10 text-gold' : e.mode === 'chat' ? 'bg-lavender/12 text-lavender' : 'bg-sage/10 text-sage'}`}>{PERSONA_LOG_MODE_CN[e.mode] || e.mode}</span>
                    <button
                      onClick={() => (armed ? revertTo(e) : armRevert(e.id))}
                      disabled={reverting}
                      title="把情感数值恢复成这次变化发生之前的完整快照；回退本身也会记一笔，可再回退"
                      className={`ml-auto flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full transition-colors disabled:opacity-40 ${armed ? 'bg-rose-warm/15 text-rose-warm' : 'bg-cream-dark/15 text-brown-light/50 hover:text-brown-light/80'}`}
                    >
                      {reverting && armed ? <RefreshCw size={10} className="animate-spin" /> : <Undo2 size={10} />}
                      {armed ? '再点一次确认回退' : '回到这次之前'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {diff.slice(0, 4).map(([k, b, a]) => (
                      <span key={k} className="text-[10px] px-1.5 py-0.5 rounded bg-cream-dark/15 text-brown-light/70 font-mono">
                        {PERSONA_FIELD_CN[k] || k} {b == null ? '—' : Math.round(b * 100)}<span className="text-brown-light/35">→</span>{a == null ? '—' : Math.round(a * 100)}
                      </span>
                    ))}
                    {diff.length > 4 && <span className="text-[10px] text-brown-light/40 self-center">+{diff.length - 4}项</span>}
                    {!diff.length && <span className="text-[10px] text-brown-light/40">数值没有变化</span>}
                  </div>
                  {e.reason && <p className="text-[10.5px] text-brown-light/50 leading-relaxed">{e.reason}</p>}
                  {e.sources?.length ? (
                    <p className="text-[10px] text-brown-light/35 leading-relaxed">当时依据：{e.sources.slice(0, 2).join('；')}{e.sources.length > 2 ? ` 等${e.sources.length}条` : ''}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
