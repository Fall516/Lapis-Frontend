import { useState, useEffect, useCallback, useRef } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { Clock, RefreshCw, BookOpen, Brain, Calendar, Smile, Sparkles, Music, Loader2, MessageCircle, Users, Compass, Gamepad2, ListTodo, Briefcase, Smartphone, Star } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { claimDailyRefresh, getCache, markDailyRefresh, releaseDailyRefresh, setCache } from '../utils/dataCache';
import { nextMilestone, fmtMilestoneDate } from '../utils/anniversary';
import { useRoleView, RoleViewPicker, ALL_ROLES_VIEW } from '../components/RoleViewPicker';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { SectionLabel } from '../components/SectionLabel';
import { TimeCapsuleSection } from '../components/TimeCapsule';
import { VoiceMoments } from '../components/VoiceMoments';
import { OnThisDay } from '../components/OnThisDay';
import { StarlightConstellation } from '../components/StarlightConstellation';

// 共读·借鉴开源 Journal 的"对话时间轴可视化"：把日记/重要记忆/纪念日/心情/碎碎念/点歌
// 按时间汇成一条可浏览的共同历史线。纯读现有云端数据、按角色分离、不碰记忆注入/聊天路径。
type Kind = 'diary' | 'memory' | 'countdown' | 'mood' | 'mumble' | 'song' | 'chat' | 'group' | 'roam' | 'game' | 'phone' | 'plan' | 'work';

interface TLEvent { t: number; kind: Kind; text: string; sub?: string; color: string }

const KIND_META: Record<Kind, { label: string; icon: any; color: string }> = {
  diary: { label: '日记', icon: BookOpen, color: '#6fae74' },
  memory: { label: '记忆', icon: Brain, color: '#c8a470' },
  countdown: { label: '纪念日', icon: Calendar, color: '#bf8568' },
  mood: { label: '心情', icon: Smile, color: '#d081a2' },
  mumble: { label: '碎碎念', icon: Sparkles, color: '#9a7bc0' },
  song: { label: '点歌', icon: Music, color: '#5f9dcc' },
  chat: { label: '聊天', icon: MessageCircle, color: '#7a9db8' },
  group: { label: '群聊', icon: Users, color: '#b48a70' },
  roam: { label: '漫游', icon: Compass, color: '#6aa69a' },
  game: { label: '游戏', icon: Gamepad2, color: '#8b83bf' },
  phone: { label: '手机', icon: Smartphone, color: '#638fa8' },
  plan: { label: '规划', icon: ListTodo, color: '#bd9364' },
  work: { label: '工作台', icon: Briefcase, color: '#8b7568' },
};

function ts(v: any): number { const d = new Date(v); const n = d.getTime(); return isNaN(n) ? 0 : n; }
function monthLabel(t: number): string { const d = bjShift(t); return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`; }
function dayLabel(t: number): string { const d = bjShift(t); return `${d.getUTCMonth() + 1}.${String(d.getUTCDate()).padStart(2, '0')}`; }

function TraceGo({ to, onGo, children }: { to: string; onGo: (page: string) => void; children: string }) {
  return (
    <button type="button" onClick={() => onGo(to)} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">
      {children}
    </button>
  );
}

export function TimelinePage() {
  const { aiFilter, viewAiId, roles } = useRoleView('timeline');
  const setPage = useAppStore((s) => s.setPage);
  // 五六六〇批：真·空态里五个来源可点。失败空态仍只说连不上，不给假路。聊天带着时间线正在看的角色。
  const goTraceSource = (page: string) => {
    if (page === 'chat' && viewAiId && viewAiId !== ALL_ROLES_VIEW) {
      useAppStore.getState().setCurrentAiId(viewAiId);
    }
    setPage(page);
  };
  const cacheKey = `timeline-v2-${viewAiId}`;
  const [events, setEvents] = useState<TLEvent[]>(() => getCache<TLEvent[]>(cacheKey) ?? []);
  const [loading, setLoading] = useState(!getCache<TLEvent[]>(cacheKey));
  const [refreshing, setRefreshing] = useState(false);
  // 二二一〇批：空轴要分"真的还没有痕迹"和"这次没连上云端"——后者不许伪装成前者。
  const [failedEmpty, setFailedEmpty] = useState(false);
  // 二三六〇批：「看更早」键集分页——首屏只装最近一片，更早的共同历史按需往回翻。
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderDone, setOlderDone] = useState(false);
  // 二五二〇批：里程碑低语（进页算一次即可；跨夜挂机的换日差一天，下次进页自然对齐）
  const [milestone] = useState(() => nextMilestone());
  const [eventsOwnerKey, setEventsOwnerKey] = useState(cacheKey);
  const activeCacheKeyRef = useRef(cacheKey);
  activeCacheKeyRef.current = cacheKey;
  const visibleEvents = eventsOwnerKey === cacheKey ? events : [];
  const displayLoading = loading || eventsOwnerKey !== cacheKey;
  const eventsRef = useRef<TLEvent[]>(visibleEvents);
  eventsRef.current = visibleEvents;

  const load = useCallback(async (before?: number) => {
    const requestKey = cacheKey;
    const withAi = (q: any) => (aiFilter ? q.eq('ai_id', aiFilter) : q);
    // 键集游标：翻更早时统一用「早于当前最旧痕迹」截断，不用offset（新写入不会把翻页顶乱）。
    const beforeIso = before ? new Date(before).toISOString() : '';
    const cut = (q: any, field: string) => (beforeIso ? q.lt(field, beforeIso) : q);
    const out: TLEvent[] = [];
    let hadError = false;
    const grab = async (fn: () => Promise<void>) => { try { await fn(); } catch { hadError = true; /* 单源失败不阻断整条时间线 */ } };

    await Promise.all([
      grab(async () => {
        // V2共同活动账本是时间线主干：私聊/群聊/漫游/游戏/规划/工作台统一按真实发生时间排列。
        // 表未部署时本源失败，下面六个旧数据源照常工作，零功能回退。
        // 对话单独成“会话段”，不让180条逐句气泡淹没漫游/游戏/日记等共同经历。
        const [talkHit, otherHit] = await Promise.all([
          cut(withAi(supabase.from('memory_events').select('event_type,event_at,summary,source_kind,room_id,actor_role,payload').in('event_type', ['chat', 'group_chat'])), 'event_at').order('event_at', { ascending: false }).limit(160),
          cut(withAi(supabase.from('memory_events').select('event_type,event_at,summary,source_kind,room_id,actor_role,payload').not('event_type', 'in', '(chat,group_chat)')), 'event_at').order('event_at', { ascending: false }).limit(120),
        ]);
        if (talkHit.error || otherHit.error) throw talkHit.error || otherHit.error; // 二二一〇批：报错别静默当空账
        const kindOf = (t: string): Kind => t === 'chat' ? 'chat' : t === 'group_chat' ? 'group' : t === 'roam' || t === 'auto_wake' ? 'roam' : t === 'game' ? 'game' : t === 'phone' ? 'phone' : t === 'plan' ? 'plan' : t === 'workbench' ? 'work' : 'memory';
        (otherHit.data || []).forEach((r: any) => { const kind = kindOf(String(r.event_type || '')); out.push({ t: ts(r.event_at), kind, text: String(r.summary || '').slice(0, 180), color: KIND_META[kind].color }); });
        type TalkSession = { key: string; kind: 'chat' | 'group'; latest: number; oldest: number; parts: string[]; count: number };
        const sessions: TalkSession[] = [];
        for (const r of talkHit.data || []) {
          const t = ts(r.event_at); if (!t) continue;
          // 二三一〇批：⚠️开头的系统横幅是历史污染行（写入侧已改为不入账），展示侧跳过，
          // 免得"聊了一会儿"整段是同一句「自动换血已暂停」（只读红线：存量行不回溯删除）。
          if (String(r.summary || '').trimStart().startsWith('⚠️')) continue;
          const kind: 'chat' | 'group' = r.event_type === 'group_chat' ? 'group' : 'chat';
          const key = kind === 'group' ? `group:${r.room_id || 'unknown'}` : 'chat';
          let s = sessions.find((x) => x.key === key && x.oldest - t <= 30 * 60_000);
          if (!s) { s = { key, kind, latest: t, oldest: t, parts: [], count: 0 }; sessions.push(s); }
          s.oldest = Math.min(s.oldest, t); s.count++;
          if (s.parts.length < 4) {
            const speakerId = String(r.payload?.speaker_ai_id || '');
            const who = r.actor_role === 'user' ? '你' : roles.find((x) => x.id === speakerId)?.name || 'TA';
            s.parts.push(`${who}：${String(r.summary || '').replace(/\s+/g, ' ').slice(0, 70)}`);
          }
        }
        for (const s of sessions) out.push({
          t: s.latest, kind: s.kind, color: KIND_META[s.kind].color,
          text: `${s.kind === 'group' ? '群里聊了一会儿' : '聊了一会儿'}：${s.parts.reverse().join(' / ')}`,
          sub: s.count > 1 ? `这一段共 ${s.count} 条消息` : undefined,
        });
      }),
      grab(async () => {
        const { data, error } = await cut(withAi(supabase.from('diary_entries').select('title, content, created_at')), 'created_at').order('created_at', { ascending: false }).limit(20);
        if (error) throw error;
        (data || []).forEach((r: any) => out.push({ t: ts(r.created_at), kind: 'diary', text: (r.title ? `${r.title} — ` : '') + (r.content || '').slice(0, 80), color: KIND_META.diary.color }));
      }),
      grab(async () => {
        // 时间线只挑真正高重要的有效记忆；普通聊天蒸馏留在记忆中心，不再把历史页刷成另一份聊天列表。
        const v2 = await cut(withAi(supabase.from('memory_items_v2').select('content,importance,event_at').eq('status', 'active').gte('importance', 6)
          .in('derived_kind', ['original', 'manual', 'distilled', 'evolved']).neq('source_kind', 'ombre')), 'event_at').order('event_at', { ascending: false }).limit(30);
        if (!v2.error) {
          (v2.data || []).forEach((r: any) => out.push({ t: ts(r.event_at), kind: 'memory', text: (r.content || '').slice(0, 100), color: KIND_META.memory.color }));
        } else {
          const old = await cut(withAi(supabase.from('companion_memory').select('content,category,created_at').eq('archived', false).gte('importance', 6)), 'created_at').order('created_at', { ascending: false }).limit(40);
          if (old.error) throw old.error; // 两级都失败才算这源真失败
          const hidden = new Set(['折叠摘要', '核心折叠', '老化沉淀', '归拢']);
          (old.data || []).filter((r: any) => !hidden.has(String(r.category || '')) && !String(r.category || '').startsWith('st_') && !String(r.category || '').startsWith('Ombre·'))
            .slice(0, 30).forEach((r: any) => out.push({ t: ts(r.created_at), kind: 'memory', text: (r.content || '').slice(0, 100), color: KIND_META.memory.color }));
        }
      }),
      grab(async () => {
        if (beforeIso) return; // 纪念日是"将来的日子"，翻旧账页不重复装
        const { data, error } = await withAi(supabase.from('countdown_items').select('title, target_date, emoji')).limit(40);
        if (error) throw error;
        (data || []).forEach((r: any) => { const t = ts(r.target_date); if (!t) return; const days = Math.round((t - Date.now()) / 86400000); out.push({ t, kind: 'countdown', text: `${r.emoji || '✨'} ${r.title || ''}`, sub: days > 0 ? `还有 ${days} 天` : days === 0 ? '就是今天' : `${-days} 天前`, color: KIND_META.countdown.color }); });
      }),
      grab(async () => {
        const { data, error } = await cut(withAi(supabase.from('mood_entries').select('mood, note, date, updated_by')), 'date').order('date', { ascending: false }).limit(20);
        if (error) throw error;
        // 🟢体检补漏·二人假设：以前非 companion 一律标"User"，第三角色的心情会被张冠李戴——
        // 先按 roles 列表查角色名，查不到(user=用户/未知)才回落"User"。
        (data || []).forEach((r: any) => { const who = roles.find((x) => x.id === r.updated_by)?.name || 'User'; out.push({ t: ts(r.date), kind: 'mood', text: `${who} · ${r.mood || ''}${r.note ? ' — ' + r.note : ''}`, color: KIND_META.mood.color }); });
      }),
      grab(async () => {
        const { data, error } = await cut(withAi(supabase.from('mumble_entries').select('content, created_at')), 'created_at').order('created_at', { ascending: false }).limit(15);
        if (error) throw error;
        (data || []).forEach((r: any) => out.push({ t: ts(r.created_at), kind: 'mumble', text: (r.content || '').slice(0, 80), color: KIND_META.mumble.color }));
      }),
      grab(async () => {
        const { data, error } = await cut(withAi(supabase.from('song_requests').select('title, artist, created_at')), 'created_at').order('created_at', { ascending: false }).limit(15);
        if (error) throw error;
        (data || []).forEach((r: any) => out.push({ t: ts(r.created_at), kind: 'song', text: `${r.title || ''}${r.artist ? ' · ' + r.artist : ''}`, color: KIND_META.song.color }));
      }),
    ]);

    // 角色已切走时，旧请求只结束自身，不得把上一角色的痕迹写回当前视角。
    if (activeCacheKeyRef.current !== requestKey) return;

    // 同一板块可能同时有旧表记录和V2镜像；按“同一分钟+同正文”折成一条展示，原数据一条不删。
    // 翻更早时把已上屏的痕迹也计入指纹，跨页去重。
    const fp = (e: TLEvent) => `${Math.floor(e.t / 60000)}|${e.text.replace(/\s+/g, '').slice(0, 100)}`;
    const seen = new Set<string>(before ? eventsRef.current.map(fp) : []);
    const sorted = out.filter((e) => e.t > 0 && (!before || e.t < before)).sort((a, b) => b.t - a.t).filter((e) => {
      const k = fp(e);
      if (seen.has(k)) return false; seen.add(k); return true;
    }).slice(0, before ? 150 : 100);
    if (before) {
      // 二三六〇批·翻旧账页：只追加不进缓存（缓存永远是"最近一片"，秒开语义不变）；
      // 一条没翻到=到底了；报错时按钮留着可重试，不动当日核对名额（那是首屏新鲜检查的账）。
      if (!sorted.length && !hadError) setOlderDone(true);
      if (sorted.length) setEvents([...eventsRef.current, ...sorted].sort((a, b) => b.t - a.t));
      setOlderLoading(false);
      return;
    }
    // 二二一〇批·首载失败不钉死全天：任一源报错→当日核对名额退回（下次进页自动重试）；
    // 报错且一无所获→不把[]写进缓存去顶掉旧内容（匿名回退时RLS给的是200空数组，装成功最会骗人）。
    if (sorted.length || !hadError) { setEvents(sorted); setCache(cacheKey, sorted); }
    if (sorted.length || !hadError) setEventsOwnerKey(requestKey);
    if (hadError) releaseDailyRefresh(cacheKey);
    setFailedEmpty(hadError && !sorted.length && !(getCache<TLEvent[]>(cacheKey) ?? []).length);
    setLoading(false);
  }, [aiFilter, cacheKey, roles]);

  const loadOlder = useCallback(async () => {
    const cur = eventsRef.current;
    if (!cur.length || olderLoading) return;
    setOlderLoading(true);
    try { await load(Math.min(...cur.map((e) => e.t))); } finally { setOlderLoading(false); }
  }, [load, olderLoading]);

  // 本机缓存负责秒开；同一天重进/重启App不再查云，过24小时至多静默核对一次。
  useEffect(() => {
    const cached = getCache<TLEvent[]>(cacheKey);
    setEvents(cached ?? []);
    setEventsOwnerKey(cacheKey);
    setLoading(!cached);
    setFailedEmpty(false);
    setOlderLoading(false);
    setOlderDone(false); // 切视角回到"最近一片"，翻页状态重置
    const shouldRefresh = claimDailyRefresh(cacheKey);
    if (!cached || shouldRefresh) void load();
  }, [cacheKey, load]);

  const handleRefresh = async () => { setRefreshing(true); setOlderDone(false); markDailyRefresh(cacheKey); await load(); setTimeout(() => setRefreshing(false), 400); };

  // 按月分组
  const groups: { month: string; items: TLEvent[] }[] = [];
  for (const e of visibleEvents) {
    const m = monthLabel(e.t);
    const g = groups[groups.length - 1];
    if (g && g.month === m) g.items.push(e); else groups.push({ month: m, items: [e] });
  }
  const traceCounts = new Map<Kind, number>();
  for (const event of visibleEvents) traceCounts.set(event.kind, (traceCounts.get(event.kind) || 0) + 1);
  const traceConstellation = [...traceCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, value]) => ({
      id: kind,
      label: KIND_META[kind].label,
      value,
      color: KIND_META[kind].color,
      aggregateOnly: true,
    }));

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Traces of Us"
        title="时间线"
        icon={<Clock size={22} className="text-brown-light/45 shrink-0" strokeWidth={1.8} />}
        subtitle="我们一路走来的痕迹"
        focusValue={visibleEvents.length}
        focusLabel="moments"
        controls={<>
          <RoleViewPicker pageKey="timeline" />
          <button onClick={handleRefresh} title="刷新（只重读，不消耗 token）" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all">
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </>}
      />

      <StarlightConstellation
        items={traceConstellation}
        center={visibleEvents.length}
        centerSub="当前加载的痕迹 · 首屏最多100条"
        accent="#c8a470"
        compact
        loading={displayLoading}
        ariaLabel="共同时间线的Fall星群概览"
      />

      {/* 二五二〇批·里程碑低语：整百天/周年临近(≤13天)轻声预告，当天亮仪式卡。纯计算零LLM，
          起点与空间页同口径(2026-01-01=第1天)；平时一片安静，不做常驻横幅。 */}
      {milestone && (
        <div className={`rounded-2xl border px-4 py-3 flex items-center gap-3 backdrop-blur-md ${milestone.daysLeft === 0
          ? 'border-accent/40 bg-accent/10'
          : 'border-accent/15 bg-accent/[0.04]'}`}>
          <Star size={14} className={milestone.daysLeft === 0 ? 'text-accent' : 'text-accent/55'} strokeWidth={1.6} />
          {milestone.daysLeft === 0 ? (
            <div>
              <p className="font-serif text-[13px] text-brown dark:text-[#f2ead9]/90 leading-relaxed">今天是我们的{milestone.yearly ? milestone.label : `${milestone.label}`}</p>
              <p className="text-[10px] text-brown-light/45 mt-0.5">从 2026.5.16 到今天，每一天都算数</p>
            </div>
          ) : (
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="font-serif text-[12.5px] text-brown/85 dark:text-[#f2ead9]/85">{milestone.label}快到了</span>
              <span className="text-[10.5px] text-accent/75">还有 {milestone.daysLeft} 天 · {fmtMilestoneDate(milestone.date)}</span>
            </div>
          )}
        </div>
      )}

      {/* 那年今日：过去寄回来的信（一四九〇批）——和下面「写给未来」的时光胶囊凑成一对 */}
      <OnThisDay aiFilter={aiFilter || ''} />

      {/* 时光胶囊：写给未来的信（封蜡倒计时/到期开启/TA 陪读），按当前视角角色分离 */}
      <TimeCapsuleSection aiFilter={aiFilter || ''} />

      {/* 声音瞬间：本机录音（IndexedDB，仅本机、零API），设备不支持时自动隐藏 */}
      <VoiceMoments aiId={viewAiId} />

      {displayLoading ? (
        <div className="py-16 flex items-center justify-center"><Loader2 size={22} className="animate-spin text-accent/50" /></div>
      ) : visibleEvents.length === 0 ? (
        failedEmpty
          ? <EmptyState en="Could Not Load" zh={<>这次没连上云端，痕迹还在云上没丢<br />下次打开会自动重试，也可以点右上角刷新再试</>} />
          : <EmptyState en="No Traces Yet" zh={<>还没有可以回顾的痕迹<br /><TraceGo to="chat" onGo={goTraceSource}>聊天</TraceGo>、<TraceGo to="roaming" onGo={goTraceSource}>漫游</TraceGo>、<TraceGo to="games" onGo={goTraceSource}>游戏</TraceGo>、<TraceGo to="dailyplan" onGo={goTraceSource}>规划</TraceGo>和<TraceGo to="diary" onGo={goTraceSource}>日记</TraceGo>都会汇到这里</>} />
      ) : (
        /* 二五〇〇批：frost-lite=空间线壁纸态下给时间流垫磨砂承托卡；无壁纸时零样式 */
        <div className="space-y-6 frost-lite">
          {groups.map((g) => (
            <div key={g.month}>
              {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
              <SectionLabel count={g.items.length} className="mb-3">{g.month}</SectionLabel>
              {/* 竖轴 + 事件（去盒子：色点串在轴上，衬线正文） */}
              <div className="relative pl-5">
                <div className="absolute left-[5px] top-1.5 bottom-1.5 w-px bg-gradient-to-b from-accent/25 via-accent/10 to-transparent" />
                <div className="space-y-4">
                  {g.items.map((e, i) => {
                    const M = KIND_META[e.kind];
                    const Icon = M.icon;
                    return (
                      <div key={i} className="relative">
                        <span className="absolute -left-[17px] top-[5px] w-[9px] h-[9px] rounded-full ring-2 ring-cream dark:ring-[#15120f]" style={{ backgroundColor: e.color }} />
                        <div className="flex items-center gap-1.5 mb-1">
                          <Icon size={11} style={{ color: e.color }} strokeWidth={1.7} />
                          <span className="text-[10px] tracking-wide" style={{ color: e.color }}>{M.label}</span>
                          <span className="ml-auto text-[9px] font-mono text-brown-light/30">{dayLabel(e.t)}</span>
                        </div>
                        <p className="font-serif text-[13px] text-brown/90 dark:text-brown-light/80 leading-[1.8] whitespace-pre-wrap">{e.text || '…'}</p>
                        {e.sub && <p className="font-serif text-[10.5px] text-brown-light/40 mt-0.5">{e.sub}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
          {/* 二三六〇批：首屏只装最近一片，更早的共同历史按需往回翻（键集分页，只读零token） */}
          <div className="text-center pt-2">
            {olderDone ? (
              <p className="text-[10.5px] text-brown-light/30 font-serif tracking-wide py-1.5">已经翻到最早的痕迹了</p>
            ) : (
              <button
                onClick={() => void loadOlder()}
                disabled={olderLoading}
                className="px-4 py-2 rounded-xl text-[11.5px] font-serif tracking-wide text-brown-light/45 hover:text-accent hover:bg-accent/5 transition-all disabled:opacity-50"
              >
                {olderLoading ? <Loader2 size={12} className="animate-spin inline-block mr-1" /> : null}
                {olderLoading ? '正在往回翻…' : '看更早的痕迹'}
              </button>
            )}
          </div>
          <div className="text-center pt-1">
            <button onClick={() => setPage('space')} className="text-[11px] text-brown-light/35 hover:text-accent transition-colors font-serif tracking-wide">回到空间</button>
          </div>
        </div>
      )}
    </div>
  );
}
