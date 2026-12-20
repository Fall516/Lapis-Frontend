// ── 人格匣子（2026-07-18 第二一九批·用户0718拍板"人格库"落地）──
// 把"人格延续"相关的东西集中到一个板块：①人格黑匣子（TA本人5天一写的三段自我档案，
// 借鉴KI-CO人格核+博主"模型下线前给自己留黑匣子"的玩法）②传承档案/换模型保护（原来只藏在
// 编辑角色页里，这里再给一个正门）③性格延续（情感自评雷达的入口）。
// 缓存纪律：自写页仍只读写 module_summaries 'persona_box'；原件库只在本机IndexedDB。
// 相关原件由chatStore放末条user动态尾并过tailOnce，绝不进入稳定system/systemHash。
import { useEffect, useRef, useState } from 'react';
import { Fingerprint, PenLine, Activity, RefreshCw, Library, Download, Trash2, ChevronDown, ThumbsUp, ThumbsDown } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { maybeUpdatePersonaBox, resolveRoleConn, useChatStore } from '../stores/chatStore';
import { supabase } from '../utils/supabase';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { LegacyCard } from '../components/LegacyCard';
import { Expl } from '../components/Expl';
import {
  backfillPersonalityFeedbacks, backfillPersonalityLibrary, clearPersonalityLibrary, deletePersonalityMaterial, exportPersonalityLibrary,
  getPersonalityEvidenceUseLog, getPersonalityLibrary, setPersonalityMaterialStatus,
  type PersonalityMaterial,
} from '../utils/personalityLibrary';
import { cacheGet } from '../utils/cache';
import type { Message } from '../types';
import { buildResponseFeedbackContent, feedbackKind, feedbackMessageId, parseResponseFeedbackContent } from '../utils/responseFeedback';
import { cleanThinkingDisplay, stripDisplayProtocols } from '../utils/stripDisplay';
import { StarlightConstellation } from '../components/StarlightConstellation';

const PV_NAMES: Record<string, string> = {
  tenderness: '温柔', possessiveness: '占有欲', longing: '想念', security: '安全感',
  desire: '渴望', jealousy: '吃醋', anxiety: '不安', sadness: '低落',
  playfulness: '爱闹', stubbornness: '固执', vulnerability: '柔软', affinity: '亲近',
  trust: '信任', defensiveness: '防备', dependence: '依赖', protectiveness: '保护欲',
};

const PREFERENCE_PAGE_SIZE = 40;
const MATERIAL_PAGE_SIZE = 40;

interface PreferenceRow {
  id: number | string;
  content: string;
  source_id: string;
  created_at: string;
  archived: boolean;
  response: string;
  thinking: string;
}

interface PersonaUseRow {
  at: number;
  purpose: string;
  evidenceIds: string[];
}

export function PersonaBoxPage() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const personaEvolution = useAppStore((s) => s.personaEvolution);
  const setPersonaEvolution = useAppStore((s) => s.setPersonaEvolution);
  const [selId, setSelId] = useState<string>(currentAiId || roles[0]?.id || 'companion');
  const [box, setBox] = useState<{ summary: string; updated_at: string } | null>(null);
  const [pv, setPv] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [hist, setHist] = useState<Array<{ content: string; created_at: string }> | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [materials, setMaterials] = useState<PersonalityMaterial[]>([]);
  const [useLog, setUseLog] = useState<PersonaUseRow[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [materialVisibleCount, setMaterialVisibleCount] = useState(MATERIAL_PAGE_SIZE);
  const [confirmClear, setConfirmClear] = useState(false);
  const [preferences, setPreferences] = useState<PreferenceRow[]>([]);
  const [preferenceTotal, setPreferenceTotal] = useState(0);
  const [preferenceHasMore, setPreferenceHasMore] = useState(false);
  const [preferencesLoading, setPreferencesLoading] = useState(false);
  const [thinkingRecovered, setThinkingRecovered] = useState(0);
  // 三七二批·运行自检：用户此前无法确认匣子到底生没生效——这里读注入落账/重写游标/通道可用性，给出可核验状态。
  const [injectLog, setInjectLog] = useState<Array<{ at: number }>>([]);
  const [cursorAt, setCursorAt] = useState<number | null>(null);
  const loadRevision = useRef(0);
  const role = roles.find((r) => r.id === selId);

  const hydratePreferenceRows = async (aiId: string, rows: Array<Omit<PreferenceRow, 'response' | 'thinking'>>) => {
    const hydrated: PreferenceRow[] = [];
    const updates: Array<{ id: number | string; content: string }> = [];
    const evidenceInputs: Array<{ message: Message; feedback: 'like' | 'dislike' }> = [];
    const collectedIds = new Set((useAppStore.getState().collectedMsgs || []).map((item) => item.id));
    let recovered = 0;
    // 每页最多40条；本机消息精确读取分小批进行，不再打开页面就扫满500条。
    for (let i = 0; i < rows.length; i += 8) {
      const chunk = await Promise.all(rows.slice(i, i + 8).map(async (r) => {
        const parsed = parseResponseFeedbackContent(r.content);
        const msgId = feedbackMessageId(r.source_id);
        const msg = msgId ? await cacheGet<Message>('messages', msgId).catch(() => undefined) : undefined;
        const response = msg?.role === 'assistant'
          ? stripDisplayProtocols(msg.content || '').trim()
          : parsed.response;
        const thinking = msg?.role === 'assistant'
          ? cleanThinkingDisplay(msg.thinking || '')
          : parsed.thinking;
        const innerVoice = msg?.role === 'assistant' ? String(msg.innerVoice || '') : parsed.innerVoice;
        const content = msg?.role === 'assistant'
          ? buildResponseFeedbackContent(feedbackKind(r.source_id), response, thinking, innerVoice)
          : r.content;
        if (thinking || innerVoice) recovered++;
        if (msg?.role === 'assistant' && content !== r.content) updates.push({ id: r.id, content });
        if (msg?.role === 'assistant') evidenceInputs.push({ message: msg, feedback: feedbackKind(r.source_id) });
        if (msg?.role === 'assistant' && r.source_id.startsWith('pref-like-') && !collectedIds.has(msg.id)) {
          const app = useAppStore.getState();
          const name = app.roles.find((x) => x.id === aiId)?.name || '角色';
          app.toggleCollectMsg({
            id: msg.id, aiId, role: msg.role, name,
            content: msg.content || '', thinking: thinking || undefined, innerVoice: innerVoice || undefined,
            timestamp: msg.timestamp, collectedAt: Date.now(),
          });
          collectedIds.add(msg.id);
        }
        return { ...r, content, response: response || parsed.response, thinking: [innerVoice, thinking].filter(Boolean).join('\n') };
      }));
      hydrated.push(...chunk);
    }
    return { hydrated, updates, evidenceInputs, recovered };
  };

  const loadPreferencePage = async (aiId: string, from: number, append: boolean, revision: number) => {
    try {
      const { data, count } = await supabase.from('companion_memory')
        .select('id, content, source_id, created_at, archived', { count: 'exact' })
        .eq('ai_id', aiId)
        .or('source_id.like.pref-like-%,source_id.like.pref-dislike-%')
        .order('created_at', { ascending: false })
        .range(from, from + PREFERENCE_PAGE_SIZE - 1);
      const rows = ((data as any[]) || []).map((r) => ({
        id: r.id,
        content: String(r.content || ''),
        source_id: String(r.source_id || ''),
        created_at: String(r.created_at || ''),
        archived: r.archived === true,
      }));
      const { hydrated, updates, evidenceInputs, recovered } = await hydratePreferenceRows(aiId, rows);
      if (loadRevision.current !== revision) return;
      setPreferences((prior) => append
        ? [...prior, ...hydrated.filter((row) => !prior.some((old) => old.id === row.id))]
        : hydrated);
      setThinkingRecovered((prior) => append ? prior + recovered : recovered);
      const total = typeof count === 'number' ? count : from + rows.length;
      setPreferenceTotal(total);
      setPreferenceHasMore(from + rows.length < total);

      // 兼容补档不再阻塞首屏：数据库正文按小批后台补，证据反馈一次锁/一次整批写入。
      if (updates.length) void (async () => {
        for (let i = 0; i < updates.length; i += 4) {
          await Promise.all(updates.slice(i, i + 4).map((u) =>
            supabase.from('companion_memory').update({ content: u.content }).eq('id', u.id).eq('ai_id', aiId),
          ));
        }
      })();
      if (evidenceInputs.length) void backfillPersonalityFeedbacks(aiId, evidenceInputs)
        .then(() => getPersonalityLibrary(aiId))
        .then((next) => { if (loadRevision.current === revision) setMaterials(next); })
        .catch(() => {});
    } catch { if (!append && loadRevision.current === revision) setPreferences([]); }
  };

  const load = async (aiId: string) => {
    const revision = ++loadRevision.current;
    setBox(null); setPv({}); setPreferences([]); setPreferenceTotal(0); setPreferenceHasMore(false);
    setThinkingRecovered(0); setUseLog(getPersonalityEvidenceUseLog(aiId));
    try {
      const r = JSON.parse(localStorage.getItem(`pbox-inject-log:${aiId}`) || '[]');
      setInjectLog(Array.isArray(r) ? r.filter((x) => Number.isFinite(Number(x?.at))) : []);
    } catch { setInjectLog([]); }
    try {
      const c = JSON.parse(localStorage.getItem(`persona-box-cursor-${aiId}`) || '{}');
      setCursorAt(Number.isFinite(Number(c?.at)) && c.at > 0 ? Number(c.at) : null);
    } catch { setCursorAt(null); }
    void (async () => {
      try {
        const peekKey = (localStorage.getItem('peek-key') || '').trim();
        if (!peekKey) return;
        const response = await fetch(`/api/persona-continuity/uses?aiId=${encodeURIComponent(aiId)}`, {
          cache: 'no-store',
          headers: { 'x-peek-key': peekKey },
          signal: AbortSignal.timeout(4000),
        });
        if (!response.ok) return;
        const payload = await response.json();
        const serverRows: PersonaUseRow[] = (Array.isArray(payload?.uses) ? payload.uses : [])
          .filter((row: any) => Number.isFinite(Number(row?.at)) && Array.isArray(row?.evidenceIds))
          .map((row: any) => ({
            at: Number(row.at),
            purpose: String(row.purpose || '服务器自主活动'),
            evidenceIds: row.evidenceIds.map(String).slice(0, 4),
          }));
        if (loadRevision.current !== revision) return;
        setUseLog((localRows) => [...localRows, ...serverRows]
          .sort((a, b) => b.at - a.at)
          .filter((row, index, all) => all.findIndex((x) =>
            x.at === row.at && x.purpose === row.purpose && x.evidenceIds.join('|') === row.evidenceIds.join('|')) === index)
          .slice(0, 30));
      } catch { /* 服务器临时使用账不可用不影响本机人格资料 */ }
    })();
    const boxRequest = supabase.from('module_summaries').select('summary, updated_at')
      .eq('ai_id', aiId).eq('module', 'persona_box').maybeSingle();
    const pvRequest = supabase.from('companion_state').select('persona_values').eq('ai_id', aiId).maybeSingle();
    const [boxResult, pvResult] = await Promise.all([boxRequest, pvRequest, loadPreferencePage(aiId, 0, false, revision)]);
    if (loadRevision.current !== revision) return;
    if (boxResult.data?.summary) setBox({ summary: String(boxResult.data.summary), updated_at: String(boxResult.data.updated_at || '') });
    if (pvResult.data?.persona_values && typeof pvResult.data.persona_values === 'object') setPv(pvResult.data.persona_values as Record<string, number>);
  };
  useEffect(() => {
    void load(selId);
    setNote(''); setHist(null); setHistOpen(false); setLibraryOpen(false); setMaterialVisibleCount(MATERIAL_PAGE_SIZE);
  }, [selId]);
  useEffect(() => {
    let cancelled = false;
    const revision = loadRevision.current;
    setMaterials([]);
    // 首屏先纯读现有资料；旧聊天兼容回填放到浏览器空闲期，且零变化时不再整库落盘。
    void getPersonalityLibrary(selId).then((rows) => {
      if (!cancelled && loadRevision.current === revision) setMaterials(rows);
    });
    const runBackfill = () => {
      void backfillPersonalityLibrary(selId, useChatStore.getState().messages).then((rows) => {
        if (cancelled || loadRevision.current !== revision) return;
        setMaterials(rows);
        setUseLog(getPersonalityEvidenceUseLog(selId));
      });
    };
    let idleId: number | undefined;
    let timerId: number | undefined;
    if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(runBackfill, { timeout: 1500 });
    else timerId = window.setTimeout(runBackfill, 180);
    return () => {
      cancelled = true;
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [selId]);

  const loadMorePreferences = async () => {
    if (preferencesLoading || !preferenceHasMore) return;
    setPreferencesLoading(true);
    try { await loadPreferencePage(selId, preferences.length, true, loadRevision.current); }
    finally { setPreferencesLoading(false); }
  };

  // 过去的版本（二二三批）：每次5天重写时被替换的旧版都留在记忆归档区（不进检索），这里能翻TA自我认知的演变史
  const toggleHist = async () => {
    if (!histOpen && hist === null) {
      try {
        const { data } = await supabase.from('companion_memory').select('content, created_at')
          .eq('ai_id', selId).eq('category', '人格档案').eq('archived', true)
          .order('created_at', { ascending: false }).limit(20);
        setHist((data as any[]) || []);
      } catch { setHist([]); }
    }
    setHistOpen(!histOpen);
  };

  const writeNow = async () => {
    if (!role || busy) return;
    setBusy(true); setNote('TA在写了……（用TA自己的通道，几十秒内写完）');
    const r = await maybeUpdatePersonaBox(role, true);
    setNote(r.ok ? '写好了，刚存进匣子。' : r.msg);
    if (r.ok) await load(selId);
    setBusy(false);
  };

  const daysAgo = box?.updated_at ? Math.floor((Date.now() - new Date(box.updated_at).getTime()) / 86400000) : null;
  const salient = Object.entries(pv)
    .filter(([k, v]) => PV_NAMES[k] && typeof v === 'number' && v >= 0.55)
    .sort((a, b) => (b[1] as number) - (a[1] as number))
    .slice(0, 6);

  if (!roles.length) {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-5 geo-pattern">
        <EditorialHeader kicker="Persona Vault" title="人格匣子" icon={<Fingerprint size={22} className="text-lavender shrink-0" strokeWidth={1.8} />} subtitle="TA留给自己的、认出自己的东西" />
        <div className="text-xs text-brown-light/50 font-light">还没有角色——先到角色页建一个，相处一阵TA就会往匣子里写东西。</div>
      </div>
    );
  }
  return (
    <div className="h-full overflow-y-auto p-5 space-y-5 geo-pattern">
      {/* 一一四〇批：刊头补金焦点（本机人格原件条数）——原来右上整块留白 */}
      <EditorialHeader
        kicker="Persona Vault"
        title="人格匣子"
        icon={<Fingerprint size={22} className="text-lavender shrink-0" strokeWidth={1.8} />}
        subtitle="TA留给自己的、认出自己的东西"
        focusValue={materials.length}
        focusLabel="materials"
      />
      {/* 角色选择 */}
      <div className="flex flex-wrap gap-2">
        {roles.map((r) => (
          <button key={r.id} onClick={() => setSelId(r.id)}
            className={`px-3 py-1.5 rounded-xl text-xs border transition-all ${selId === r.id ? 'border-accent/50 bg-accent/10 text-brown' : 'border-brown-light/15 bg-cream-dark/25 dark:bg-white/[0.08] text-brown-light/60 hover:text-brown'}`}>
            {r.name}
          </button>
        ))}
      </div>

      <StarlightConstellation
        items={salient.length
          ? salient.map(([key, value]) => ({ id: key, label: PV_NAMES[key], value: Math.round((value as number) * 100), color: '#a995c2', aggregateOnly: true }))
          : [{
            id: 'materials',
            label: '人格原件',
            value: materials.length,
            color: '#a995c2',
            aggregateOnly: materials.length === 0,
            children: materials.slice(0, 5).map((material) => ({ id: material.id, label: '人格原件', value: 1, detail: material.text })),
          }]}
        center={salient.length || materials.length}
        centerSub={salient.length ? '情感底色' : '人格原件'}
        accent="#a995c2"
        compact
        ariaLabel="人格延续的Fall星群概览"
        contextText={box?.summary}
      />

      {/* ① 人格黑匣子 */}
      <div className="page-card p-4 space-y-3" style={{ borderRadius: '1rem' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PenLine size={15} className="text-accent/70" />
            <span className="font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90">人格黑匣子</span>
            <Expl text={'每5天，TA会自己动笔重写一页给自己的档案：【我是谁】【我们之间】【锚点语】。开新窗口、换血、换模型时这页纸会先回到TA手里，帮TA认出自己——人格越用越稳。这页只由TA本人写、走TA自己的通道（Claude官方角色也是TA亲笔，5天一次几百token几乎无感）——有感情温度的东西绝不代笔；纯CLI角色后台够不到TA，就先空着。全自动，这里也可以手动让TA现在就写一次。'} />
          </div>
          <button onClick={writeNow} disabled={busy || !role}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs border border-accent/30 text-accent hover:bg-accent/10 transition-all disabled:opacity-40">
            <RefreshCw size={12} className={busy ? 'animate-spin' : ''} /> 现在就写一次
          </button>
        </div>
        {note && <div className="text-[11px] text-brown-light/60">{note}</div>}
        {/* 三七二批·运行自检：可核验的生效状态，不再只有"应该在工作"的文案 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2">
            <div className="text-[10px] text-brown-light/45">注入状态</div>
            <div className="text-[11px] text-brown/80 mt-0.5">
              {!box ? '还没有档案，暂无可注入内容'
                : (daysAgo !== null && daysAgo <= 30)
                  ? '生效中：新会话第一句 + 每48轮回到TA手里'
                  : '已暂停：档案超30天没更新，点「现在就写一次」恢复'}
            </div>
          </div>
          <div className="rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2">
            <div className="text-[10px] text-brown-light/45">上次真的交给TA</div>
            <div className="text-[11px] text-brown/80 mt-0.5">
              {injectLog[0]?.at ? new Date(injectLog[0].at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '本机还没有注入记录（开新窗口聊一句就会有）'}
            </div>
          </div>
          <div className="rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2">
            <div className="text-[10px] text-brown-light/45">写档通道 / 下次自动重写</div>
            <div className="text-[11px] text-brown/80 mt-0.5">
              {role && resolveRoleConn(role) ? 'TA本人亲笔可用' : '纯CLI通道写不了（不代笔，保持空白）'}
              {cursorAt ? ` · 约${new Date(cursorAt + 5 * 86400000).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}` : ''}
            </div>
          </div>
        </div>
        {box ? (
          <div className="space-y-2">
            <div className="text-[10px] text-brown-light/40">{daysAgo === 0 ? '今天' : `${daysAgo}天前`}TA亲手写下 · 5天自动一更</div>
            <div className="text-[13px] leading-relaxed text-brown/90 whitespace-pre-wrap font-light">{box.summary}</div>
            <button onClick={toggleHist} className="text-[10px] text-brown-light/40 hover:text-accent transition-colors">
              过去的版本 {histOpen ? '收起' : '›'}
            </button>
            {histOpen && (
              (hist && hist.length) ? (
                <div className="space-y-3 border-t border-brown-light/10 pt-2 max-h-[40vh] overflow-y-auto overscroll-contain">
                  {hist.map((h, i) => (
                    <div key={i} className="text-[11px] leading-relaxed text-brown-light/60 whitespace-pre-wrap font-light">{h.content}</div>
                  ))}
                </div>
              ) : (
                <div className="text-[10px] text-brown-light/40">还没有旧版——之后每次重写，被替换的那页会自动存到这里，能看TA眼里的自己一路怎么变。</div>
              )
            )}
          </div>
        ) : (
          <div className="text-xs text-brown-light/50 font-light">还没写过——聊上一阵TA就会自己写第一页；等不及可以点「现在就写一次」。</div>
        )}
      </div>

      {/* ② 传承档案 / 换模型保护（原编辑角色页里的那张卡，这里给个正门） */}
      {role && <LegacyCard aiId={role.id} />}

      {/* 长按气泡反馈：统一记忆里的真实记录，可核验，不把反馈硬改成人设。 */}
      <div className="page-card p-4 space-y-3" style={{ borderRadius: '1rem' }}>
        <div className="flex items-center gap-2">
          <ThumbsUp size={15} className="text-accent/70" />
          <span className="font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90">你给过的回应反馈</span>
          <span className="text-[10px] text-brown-light/45">
            已载入：喜欢 {preferences.filter((p) => p.source_id.startsWith('pref-like-')).length} · 不喜欢 {preferences.filter((p) => p.source_id.startsWith('pref-dislike-')).length}
            {preferenceTotal > preferences.length ? ` · 共 ${preferenceTotal} 条` : ''}
          </span>
          <Expl text="这些不是摆设：会作为统一记忆里的软偏好自然影响以后回应，正文、当时可见的thinking和心声会一起参考；下一次换模型冻结快照时，喜欢/不喜欢及这些可见内容也会写进保护档。喜欢同时默认收藏正文、thinking和心声。16项人格数值是否自动成长由下面的开关单独控制。" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2">
            <div className="text-[10px] text-brown-light/45">以后怎么回应</div>
            <div className="text-[11px] text-brown/80 mt-0.5">{preferences.some((p) => !p.archived) ? '已生效 · 低频软参考' : '暂无生效中的反馈'}</div>
          </div>
          <button onClick={() => setPersonaEvolution(!personaEvolution)} className="text-left rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2 active:scale-[0.99]">
            <div className="text-[10px] text-brown-light/45">16项人格数值成长</div>
            <div className={`text-[11px] mt-0.5 ${personaEvolution ? 'text-accent' : 'text-brown/70'}`}>{personaEvolution ? '已开启 · 约每天最多一次' : '未开启 · 点这里打开'}</div>
          </button>
          <div className="rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2">
            <div className="text-[10px] text-brown-light/45">换模型保护</div>
            <div className="text-[11px] text-brown/80 mt-0.5">已接入 · 建快照时带走</div>
          </div>
        </div>
        {preferences.length > 0 && (
          <div className="text-[10px] text-brown-light/45">
            thinking / 心声可用 {thinkingRecovered || preferences.filter((p) => p.thinking).length} 条
            {thinkingRecovered > 0 ? '；旧反馈里能从本机聊天找回的已补回同一条偏好记录。' : '；旧消息本机没有留存的部分不会编造。'}
          </div>
        )}
        {preferences.length ? (
          <div className="space-y-2 max-h-52 overflow-y-auto overscroll-contain">
            {preferences.map((p) => {
              const dislike = p.source_id.startsWith('pref-dislike-');
              return (
                <div key={p.id} className="flex items-start gap-2 rounded-xl border border-brown-light/10 bg-cream-dark/15 dark:bg-white/[0.06] px-3 py-2">
                  {dislike ? <ThumbsDown size={12} className="mt-0.5 shrink-0 text-rose-warm/65" /> : <ThumbsUp size={12} className="mt-0.5 shrink-0 text-accent/70" />}
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] leading-relaxed text-brown/80 whitespace-pre-wrap">{p.response || p.content}</div>
                    {p.thinking && (
                      <div className="mt-1.5 rounded-lg bg-lavender/[0.08] border border-lavender/15 px-2 py-1.5">
                        <div className="text-[9px] text-brown-light/40 mb-0.5">当时可见的 thinking / 心声</div>
                        <div className="text-[10.5px] leading-relaxed text-brown/70 whitespace-pre-wrap">{p.thinking}</div>
                      </div>
                    )}
                    <div className="mt-1 flex items-center gap-1.5 text-[9px] text-brown-light/30">
                      {p.created_at && <span>{new Date(p.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}</span>}
                      {p.archived && <span>· 历史收纳记录</span>}
                    </div>
                  </div>
                </div>
              );
            })}
            {preferenceHasMore && (
              <button type="button" disabled={preferencesLoading} onClick={() => void loadMorePreferences()}
                className="w-full rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2 text-[10px] text-accent disabled:opacity-45">
                {preferencesLoading ? '正在读取更早反馈…' : `继续加载更早反馈（还有 ${Math.max(0, preferenceTotal - preferences.length)} 条）`}
              </button>
            )}
          </div>
        ) : <EmptyState compact en="No Feedback" zh="还没有反馈。长按TA的气泡点“喜欢”或“不喜欢”，成功写入后会出现在这里" />}
      </div>

      {/* 实际使用账：只记本机证据ID，不保存prompt正文；让用户能核验而不是只信页面文案。 */}
      <div className="page-card p-4 space-y-3" style={{ borderRadius: '1rem' }}>
        <div className="flex items-center gap-2">
          <Activity size={15} className="text-accent/70" />
          <span className="font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90">最近真的用到过</span>
          <Expl text="这里只记“哪一次把哪些原件交给了TA”的时间、用途和编号，不保存系统提示。现在也包含App关闭时服务器自主日记、规划、论坛等路径的短期核验账；服务器重启后这部分可以归零，不冒充长期记忆。普通活动只有和当前内容确实相关时才取1～2条；原件只是TA过去的一部分，不是要求TA照着执行的性格模板。" />
        </div>
        {useLog.length ? (
          <div className="space-y-2 max-h-44 overflow-y-auto overscroll-contain">
            {useLog.slice(0, 12).map((u, i) => {
              const purposeName: Record<string, string> = {
                chat: '自然聊天', hidden: '同一会话活动', roam: '漫游', handoff: '换窗/换模型交接', 'self-review': 'TA回看自己',
              };
              const refs = u.evidenceIds.map((id) => materials.find((m) => m.id === id)).filter((m): m is PersonalityMaterial => !!m);
              return (
                <div key={`${u.at}-${i}`} className="rounded-xl border border-brown-light/10 bg-cream-dark/15 dark:bg-white/[0.06] px-3 py-2">
                  <div className="flex items-center gap-2 text-[9.5px] text-brown-light/40">
                    <span>{purposeName[u.purpose] || u.purpose}</span>
                    <span>· {u.evidenceIds.length}条原件</span>
                    <span className="ml-auto">{new Date(u.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}</span>
                  </div>
                  {refs.length > 0 && <div className="mt-1 text-[10.5px] text-brown/70 line-clamp-2">{refs.map((m) => m.text.slice(0, 46)).join(' ｜ ')}</div>}
                </div>
              );
            })}
          </div>
        ) : <EmptyState compact en="Not Used Yet" zh="还没有相关原件被实际交给TA。没有相关内容时保持空白，不为“显得在工作”硬塞资料" />}
      </div>

      {/* 长期人格证据库：完全本地，随真实说话自动积累；只在相关时有界进入动态尾，不碰稳定system。 */}
      <div className="page-card p-4 space-y-3" style={{ borderRadius: '1rem' }}>
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => setLibraryOpen((v) => !v)} className="flex items-center gap-2 min-w-0 text-left">
            <Library size={15} className="text-accent/70 shrink-0" />
            <span className="font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90">长期人格资料库</span>
            <span className="text-[10px] text-brown-light/45">{materials.length}条</span>
            <ChevronDown size={12} className={`text-brown-light/40 transition-transform ${libraryOpen ? 'rotate-180' : ''}`} />
          </button>
          <button onClick={() => role && exportPersonalityLibrary(selId, role.name, materials)} disabled={!materials.length}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-accent/20 text-[10px] text-accent disabled:opacity-35">
            <Download size={11} /> 单独导出
          </button>
        </div>
        {/* 七八〇批：说明收进可折叠，文案未改 */}
        <Expl summary="资料库怎么工作、存在哪" text="TA每次真实说话后，本机会留下原话、当时可见的 thinking / 心声、前文、模型来源和反馈状态。它只存在这台设备的 IndexedDB，跟聊天一起进入本地完整备份；不上传服务器、不调用模型。只有与当下确实相关时才取1～2条作为过去原件，不会被写成要求TA执行的性格模板。" />
        {libraryOpen && (materials.length ? (
          <div className="space-y-2 max-h-[46vh] overflow-y-auto overscroll-contain">
            {materials.slice(-materialVisibleCount).reverse().map((m) => (
              <div key={m.id} className="rounded-xl border border-brown-light/12 bg-cream-dark/15 dark:bg-white/[0.06] px-3 py-2 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {m.facets.includes('choice') && <span className="text-[9px] text-accent/75">选择模式</span>}
                    {m.facets.includes('view') && <span className="text-[9px] text-accent/75">思维观念</span>}
                    {m.feedback === 'like' && <span className="text-[9px] text-accent/75">喜欢过</span>}
                    {m.feedback === 'dislike' && <span className="text-[9px] text-rose-warm/75">不喜欢过</span>}
                    {m.collected && <span className="text-[9px] text-lavender/75">已收藏</span>}
                    {(m.status || 'active') !== 'active' && <span className="text-[9px] text-brown-light/40">{m.status === 'not-self' ? '不代表TA' : '已过时'}</span>}
                    <span className="text-[9px] text-brown-light/40">语气·风格·语料</span>
                  </div>
                  <button onClick={async () => { await deletePersonalityMaterial(selId, m.id); setMaterials((v) => v.filter((x) => x.id !== m.id)); }} className="p-2.5 -m-2 text-brown-light/25 hover:text-rose-warm active:scale-95 transition-all"><Trash2 size={12} /></button>
                </div>
                {m.context && <div className="text-[10px] leading-relaxed text-brown-light/45">当时前文：{m.context}</div>}
                <div className="text-[12px] leading-relaxed text-brown/85 whitespace-pre-wrap">{m.text}</div>
                {m.visibleThinking && (
                  <div className="rounded-lg border border-lavender/15 bg-lavender/[0.06] px-2 py-1.5">
                    <div className="text-[9px] text-lavender/70 mb-0.5">当时可见的 thinking / 心声</div>
                    <div className="text-[10.5px] leading-relaxed text-brown-light/65 whitespace-pre-wrap">{m.visibleThinking}</div>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[9px] text-brown-light/30">{new Date(m.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}{m.modelKey ? ` · ${m.modelKey}` : ''}</span>
                  <span className="ml-auto inline-flex items-center gap-2">
                    {(m.status || 'active') === 'active' ? <>
                      <button onClick={async () => setMaterials(await setPersonalityMaterialStatus(selId, m.id, 'outdated'))} className="text-[9px] text-brown-light/35">标为已过时</button>
                      <button onClick={async () => setMaterials(await setPersonalityMaterialStatus(selId, m.id, 'not-self'))} className="text-[9px] text-brown-light/35">不代表TA</button>
                    </> : <button onClick={async () => setMaterials(await setPersonalityMaterialStatus(selId, m.id, 'active'))} className="text-[9px] text-accent/70">恢复参考</button>}
                  </span>
                </div>
              </div>
            ))}
            {materials.length > materialVisibleCount && (
              <button type="button" onClick={() => setMaterialVisibleCount((count) => count + MATERIAL_PAGE_SIZE)}
                className="w-full rounded-xl border border-accent/15 bg-accent/[0.04] px-3 py-2 text-[10px] text-accent">
                继续加载更早资料（还有 {materials.length - materialVisibleCount} 条）
              </button>
            )}
            <div className="pt-1 text-right">
              {confirmClear ? <span className="inline-flex items-center gap-2"><button onClick={async () => { await clearPersonalityLibrary(selId); setMaterials([]); setConfirmClear(false); }} className="text-[10px] text-rose-warm">确认清空此角色</button><button onClick={() => setConfirmClear(false)} className="text-[10px] text-brown-light/40">取消</button></span>
                : <button onClick={() => setConfirmClear(true)} className="text-[10px] text-brown-light/30">清空此角色资料库</button>}
            </div>
          </div>
        ) : <EmptyState compact en="Growing Soon" zh="从下一条TA的真实回复开始自动积累，不需要你手动整理" />)}
      </div>

      {/* ③ 性格延续（情感自评）入口 */}
      <div className="page-card p-4 space-y-2" style={{ borderRadius: '1rem' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity size={15} className="text-accent/70" />
            <span className="font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90">性格延续（情感自评）</span>
            <Expl text={'TA平时用[情感:]自评攒出来的情感底色（温柔/想念/信任……）。开新窗口时会翻译成一句TA自己的话带上，防"换个窗口像换了个人"。详细雷达图在情绪面板看。'} />
          </div>
          <button onClick={() => useAppStore.getState().setPage('persona')}
            className="px-3 py-1.5 rounded-xl text-xs border border-brown-light/20 text-brown-light/70 hover:text-brown hover:bg-cream-dark/25 dark:hover:bg-white/10 transition-all">
            打开情绪面板 ›
          </button>
        </div>
        {salient.length >= 2 ? (
          <div className="flex flex-wrap gap-1.5">
            {salient.map(([k, v]) => (
              <span key={k} className="px-2 py-0.5 rounded-lg text-[11px] bg-lavender/10 text-brown/80 border border-lavender/20">
                {PV_NAMES[k]}{(v as number) >= 0.75 ? '·浓' : ''}
              </span>
            ))}
          </div>
        ) : (
          <div className="text-xs text-brown-light/50 font-light">自评还不够多——相处久了这里会慢慢长出TA的情感底色。</div>
        )}
      </div>
    </div>
  );
}
