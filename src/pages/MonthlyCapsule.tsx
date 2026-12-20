import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { useState, useEffect, useMemo } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { ChevronLeft, ChevronRight, ChevronDown, RefreshCw, Copy, Feather } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { getCache, setCache } from '../utils/dataCache';
import { EditorialHeader } from '../components/EditorialHeader';
import { SectionLabel } from '../components/SectionLabel';
import { RolePickerModal } from '../components/RolePickerModal';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { weatherFromCoords, summarizeCoords, valenceColor, type Coord } from '../utils/moodWeather';
import { resolveSystemAiConn } from '../utils/summaryGen';
import { cacheGetMessagesSince } from '../utils/cache';
import { aggregateFootprints, type FootprintMessage } from '../utils/capabilityFootprint';
import { StarlightConstellation, FallMark } from '../components/StarlightConstellation';

// 月度回忆胶囊：选月份 → 自动汇一页"我们的X月"。
// 全部本地/直读库统计、零 LLM：聊天高频词TOP5(本地聊天记录)、心情天气(复用 moodWeather)、
// 重要记忆TOP3、点歌/日记数。可选「让TA写一段月度寄语」(配了系统AI通道才显示，relay-complete 一次性)。
// 没有 html2canvas 依赖 → 提供"复制文本"代替存图，不新增大依赖。
// 五六一〇批：把本月能力足迹账并进来（N16 候选3）。只读本机 capabilityTraces，空则隐身；
// 不改寄语 prompt、不加新调用。
// 五六二〇批：脚印节的「能力足迹」可点，走进细账页并带上本胶囊正在看的角色。

interface TopMem { content: string; category: string; importance: number; created_at: string }
interface CapsuleData {
  words: [string, number][];
  weather: { emoji: string; label: string; note: string; avgV: number; count: number } | null;
  topMems: TopMem[];
  songCount: number;
  diaryCount: number;
  msgCount: number;
  anchor?: string; // 二二八批：这个月TA写给自己的锚点语(人格黑匣子摘句，零token纯读)
  blessing?: string; // TA 的月度寄语(生成后存进缓存)
  footprints?: { total: number; kinds: number; top: { label: string; count: number }[] }; // 五六一〇批：本月能力脚印
}

// 中文高频词：把消息切成汉字连续段，取二字词计频；含常见虚词的组合剔掉。轻量零依赖。
const STOP = new Set('的了呢吗嘛啊哦嗯哈是我你他她它们在有和就不都也还这那么个吧呀些被让向从对与很才要会能可去过来着说想没之其或如果因为所以但一二三四五六七八九十'.split(''));
function topWords(texts: string[], n = 5): [string, number][] {
  const freq = new Map<string, number>();
  for (const t of texts) {
    const runs = t.match(/[一-鿿]{2,}/g) || [];
    for (const run of runs) {
      for (let i = 0; i + 2 <= run.length; i++) {
        const w = run.slice(i, i + 2);
        if (STOP.has(w[0]) || STOP.has(w[1])) continue;
        freq.set(w, (freq.get(w) || 0) + 1);
      }
    }
  }
  return [...freq.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, n);
}

function monthRange(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number);
  // created_at 是 UTC 时间戳。这里要的是**台北**该月边界对应的 UTC 时刻（全项目统一台北口径）：
  // 台北 m 月 1 日 00:00 = UTC 前一天 16:00。用 Date.UTC 减 8 小时算，结果与浏览器所在时区无关。
  // 二〇四批：原来 new Date(y,m-1,1).toISOString() 依赖"浏览器恰好是UTC+8"才对，换时区就把边界算歪。
  const TP = 8 * 3600 * 1000;
  const start = new Date(Date.UTC(y, m - 1, 1) - TP).toISOString();
  const end = new Date(Date.UTC(y, m, 1) - TP).toISOString();
  return { start, end };
}
const nowYm = () => { const b = bjShift(); return `${b.getUTCFullYear()}-${String(b.getUTCMonth() + 1).padStart(2, '0')}`; }; // 北京当月(与 monthRange 台北口径同钟)
function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// 五六一〇批：本月能力脚印。复用足迹页同一数据源（IDB 深扫+内存消息），切到该月窗口。
// 读失败当没有——胶囊其余栏目照常出。零服务器、零模型。
async function monthFootprints(aiId: string, start: string, end: string): Promise<NonNullable<CapsuleData['footprints']>> {
  const sinceMs = new Date(start).getTime();
  const untilMs = new Date(end).getTime();
  const empty = { total: 0, kinds: 0, top: [] as { label: string; count: number }[] };
  if (!Number.isFinite(sinceMs) || !Number.isFinite(untilMs)) return empty;
  type FpMsg = FootprintMessage & { id?: string };
  let scanned: FpMsg[] = [];
  try {
    scanned = await cacheGetMessagesSince<FpMsg>(sinceMs);
  } catch { /* IDB 读不动就只用内存消息 */ }
  const mem = useChatStore.getState().messages as FpMsg[];
  const seen = new Set(mem.map((m) => m.id).filter(Boolean) as string[]);
  const merged = [...mem, ...scanned.filter((m) => !m.id || !seen.has(m.id))];
  const s = aggregateFootprints(merged, { aiFilter: aiId, sinceMs, untilMs });
  return {
    total: s.total,
    kinds: s.kinds,
    top: s.stats.slice(0, 6).map((x) => ({ label: x.label, count: x.count })),
  };
}

export function MonthlyCapsule() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [aiId, setAiId] = useState(currentAiId);
  const [showPick, setShowPick] = useState(false);
  const [ym, setYm] = useState(nowYm());
  const cacheKey = `month-capsule-${aiId}-${ym}`;
  const [data, setData] = useState<CapsuleData | null>(() => getCache<CapsuleData>(cacheKey));
  const [loading, setLoading] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [genErr, setGenErr] = useState('');

  const role = roles.find((r) => r.id === aiId);
  const roleName = role?.name || 'TA';
  const monthNum = Number(ym.split('-')[1]);
  const hasChannel = useMemo(() => !!resolveSystemAiConn(), []);
  const setPage = useAppStore((s) => s.setPage);
  const setPageRoleView = useAppStore((s) => s.setPageRoleView);
  // 五六二〇批：脚印节走进能力足迹细账。带上本胶囊正在看的角色，避免落到足迹页上次选的别人。
  const goFootprint = () => {
    setPageRoleView('capability-footprint', aiId);
    setPage('capability-footprint');
  };

  // 月度胶囊也是记忆入口：用同一Fall星图承载本月真实足迹，文字卡和原有明细继续保留。
  const capsuleConstellation = data ? ([
    { id: 'highlight-memory', label: '高亮记忆', value: data.topMems.length, color: '#c8a870', details: data.topMems.map((memory) => memory.content) },
    { id: 'messages', label: '对话', value: data.msgCount, color: '#8faec8', details: data.words.slice(0, 4).map(([word, count]) => `${word} · 出现 ${count} 次`) },
    { id: 'mood', label: '心情', value: data.weather?.count || 0, color: '#d081a2', detail: data.weather?.note || '' },
    { id: 'footprints', label: '主动记录', value: data.footprints?.total || 0, color: '#8cc8b0', details: data.footprints?.top.slice(0, 4).map((item) => `${item.label} · ${item.count}次`) || [] },
    { id: 'songs', label: '点歌', value: data.songCount, color: '#9a7bc0', detail: `这个月真实点过 ${data.songCount} 首歌。` },
    { id: 'diaries', label: '日记', value: data.diaryCount, color: '#c98a5a', detail: `这个月真实留下 ${data.diaryCount} 篇日记。` },
  ].filter((item) => item.value > 0)) : [];

  const load = async () => {
    setLoading(true);
    const { start, end } = monthRange(ym);
    // ① 该月聊天(本地记录，零请求)：这个角色的单聊消息
    const msgs = useChatStore.getState().messages.filter((m) =>
      !m.roomId && (m.aiId || 'companion') === aiId && m.timestamp >= new Date(start).getTime() && m.timestamp < new Date(end).getTime() && m.content);
    const words = topWords(msgs.map((m) => m.content));
    // ② 心情天气(复用 moodWeather)：该月带情绪坐标的记忆
    // ③ 重要记忆TOP3 ④ 点歌数 ⑤ 日记数 —— 并发直读库
    const [moodRes, memRes, songRes, diaryRes, boxRes, boxOldRes, footprints] = await Promise.all([
      supabase.from('companion_memory').select('valence, arousal, created_at')
        .eq('ai_id', aiId).eq('archived', false).not('valence', 'is', null)
        .gte('created_at', start).lt('created_at', end).limit(400),
      supabase.from('companion_memory').select('content, category, importance, created_at')
        .eq('ai_id', aiId).eq('archived', false)
        .gte('created_at', start).lt('created_at', end)
        .order('importance', { ascending: false }).order('created_at', { ascending: false }).limit(3),
      supabase.from('song_requests').select('id', { count: 'exact', head: true })
        .eq('ai_id', aiId).gte('created_at', start).lt('created_at', end),
      supabase.from('diary_entries').select('id', { count: 'exact', head: true })
        .eq('ai_id', aiId).gte('created_at', start).lt('created_at', end),
      // 二二八批·候选C：这个月TA写给自己的锚点语（现行黑匣子若是本月更新的）
      supabase.from('module_summaries').select('summary, updated_at').eq('ai_id', aiId).eq('module', 'persona_box').maybeSingle(),
      // 或本月归档的旧版人格档案（月份翻篇后看旧月胶囊也能对上当月的TA）
      supabase.from('companion_memory').select('content').eq('ai_id', aiId).eq('category', '人格档案').eq('archived', true)
        .gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }).limit(1),
      monthFootprints(aiId, start, end),
    ]);
    // 从档案文本里摘【锚点语】那一段
    const pickAnchor = (t: string): string => {
      const mm = String(t || '').match(/【锚点语】\s*([\s\S]{4,300}?)(?=【|$)/);
      return mm ? mm[1].trim().slice(0, 140) : '';
    };
    let anchor = '';
    const bx: any = boxRes.data;
    if (bx?.summary && bx?.updated_at && String(bx.updated_at) >= start && String(bx.updated_at) < end) anchor = pickAnchor(String(bx.summary));
    if (!anchor) anchor = pickAnchor(String((boxOldRes.data as any[])?.[0]?.content || ''));
    let weather: CapsuleData['weather'] = null;
    const coords = (moodRes.data as Coord[]) || [];
    if (coords.length >= 3) {
      const s = summarizeCoords(coords);
      const w = weatherFromCoords(s.avgV, s.avgA);
      weather = { emoji: w.emoji, label: w.label, note: w.note, avgV: s.avgV, count: s.count };
    }
    const next: CapsuleData = {
      words,
      weather,
      topMems: (memRes.data as TopMem[]) || [],
      songCount: songRes.count || 0,
      diaryCount: diaryRes.count || 0,
      msgCount: msgs.length,
      anchor: anchor || undefined, // 二二八批·候选C
      footprints, // 五六一〇批：本月脚印；空账也写入，避免旧缓存反复补扫
      // 二八三批·探子#2修：读【目标key】缓存里的寄语，不要读渲染闭包里的 data——切角色/切月时 load 的闭包还握着
      // 上一个选择的 data(setData 是异步的)，用它会把上个角色/月的寄语(署了对方名字的)串进新胶囊并缓存(跨角色串味)。
      blessing: getCache<CapsuleData>(cacheKey)?.blessing, // 已生成过的寄语保留(按目标key取，同月刷新保留、换角色/月不串)
    };
    setData(next);
    setCache(cacheKey, next);
    setLoading(false);
  };

  // 切角色/切月份：有缓存读缓存，没有自动汇一次。
  useEffect(() => {
    const c = getCache<CapsuleData>(cacheKey);
    if (c) {
      setData(c);
      if (!c.footprints) void load(); // 五六一〇批：旧缓存缺脚印栏，补扫一次（寄语仍按目标key保留）
    } else { setData(null); load(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  // 「让TA写一段月度寄语」：走系统AI通道 relay-complete 一次性，写完存进本月胶囊缓存。
  const genBlessing = async () => {
    if (genBusy || !data) return;
    const conn = resolveSystemAiConn();
    if (!conn) return;
    setGenBusy(true); setGenErr('');
    const digest = [
      `这个月你们聊了 ${data.msgCount} 条消息`,
      data.words.length ? `聊得最多的词：${data.words.map(([w]) => w).join('、')}` : '',
      data.weather ? `这个月的心情天气：${data.weather.label}（${data.weather.note}）` : '',
      data.topMems.length ? `最重要的记忆：${data.topMems.map((m) => m.content.slice(0, 60)).join('；')}` : '',
      `点了 ${data.songCount} 首歌，写了 ${data.diaryCount} 篇日记`,
    ].filter(Boolean).join('\n');
    try {
      const resp = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model,
          system: `你是「${roleName}」。下面是你和ta这个月(${monthNum}月)相处的一些真实小账目。回望这一个月，给ta写一段月度寄语——真挚自然，像平常和ta说话那样，120字内。只输出寄语本身，不要标题、不要解释。`,
          // 七七一批：用户点按钮转圈在等——非后台级（后台=忙时15秒快败+可被聊天掐）。
          messages: [{ role: 'user', content: digest }], maxTokens: 300, purpose: 'capsule-blessing',
        }),
      }, { fetcher: fetch });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok) { setGenErr((d && d.error) || `生成失败(${resp.status})`); setGenBusy(false); return; }
      const u = d?.usage;
      if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
      const text = (d?.text || '').trim();
      if (text) {
        const next = { ...data, blessing: text };
        setData(next); setCache(cacheKey, next);
      } else setGenErr('这次没写出来，再试一次？');
    } catch (e: any) {
      setGenErr(e?.message || '网络错误');
    }
    setGenBusy(false);
  };

  // 复制文本(替代存长图，不新增 html2canvas 依赖)
  const copyText = async () => {
    if (!data) return;
    const lines = [
      `—— 我们的${monthNum}月 · ${roleName} ——`,
      '',
      `这个月聊了 ${data.msgCount} 条消息`,
      data.words.length ? `聊得最多的词：${data.words.map(([w, c]) => `${w}(${c})`).join(' · ')}` : '',
      data.weather ? `心情天气：${data.weather.emoji} ${data.weather.label} —— ${data.weather.note}` : '',
      data.topMems.length ? `\n最重要的三条记忆：\n${data.topMems.map((m, i) => `${i + 1}. ${m.content}`).join('\n')}` : '',
      `\n点歌 ${data.songCount} 首 · 日记 ${data.diaryCount} 篇`,
      data.footprints && data.footprints.total > 0
        ? `这个月主动记下 ${data.footprints.total} 次：${data.footprints.top.map((x) => `${x.label}×${x.count}`).join('、')}`
        : '',
      data.blessing ? `\n${roleName}的月度寄语：\n${data.blessing}` : '',
    ].filter((l) => l !== '').join('\n');
    try { await navigator.clipboard.writeText(lines); } catch {
      const ta = document.createElement('textarea'); ta.value = lines; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ } document.body.removeChild(ta);
    }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="h-full overflow-y-auto px-5 pt-3 pb-5 space-y-4 geo-pattern">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头；里面那张胶囊封面（我们的X月）保留当内容主视觉 */}
      <EditorialHeader
        kicker="Monthly Capsule"
        title="月度回忆"
        subtitle={`和 ${roleName} 的一个月，装进一枚胶囊`}
        controls={
          <>
            <button onClick={copyText} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all" title="把这页回忆复制成文字">
              <Copy size={14} />
            </button>
            <button onClick={load} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all" title="重新统计">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </>
        }
      />
      {copied && <div className="text-[11px] text-center text-accent/80 bg-accent/8 rounded-xl py-1.5">已复制这页回忆，去粘贴吧</div>}

      {/* 角色 + 月份选择 */}
      <button onClick={() => setShowPick(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-cream-dark/20 dark:border-accent/10 text-[13px] text-brown">
        <RoleAvatar name={role?.name} color={role?.color} avatar={role?.avatar} size={24} />
        和 {roleName} 的回忆
        <ChevronDown size={15} className="ml-auto text-brown-light/30" />
      </button>
      <RolePickerModal open={showPick} onClose={() => setShowPick(false)} title="看和谁的月度回忆"
        options={roles.map((r) => ({ id: r.id, name: r.name, color: r.color, avatar: r.avatar }))}
        value={aiId} onSelect={(id) => setAiId(id)} />

      <div className="flex items-center justify-center gap-3">
        <button onClick={() => setYm(shiftYm(ym, -1))} className="p-1.5 rounded-lg text-brown-light/40 hover:text-brown active:scale-95 transition-all"><ChevronLeft size={16} /></button>
        <span className="font-display text-[15px] text-brown tracking-[0.1em]">{ym.replace('-', ' 年 ')} 月</span>
        <button onClick={() => setYm(shiftYm(ym, 1))} disabled={ym >= nowYm()} className="p-1.5 rounded-lg text-brown-light/40 hover:text-brown active:scale-95 transition-all disabled:opacity-25"><ChevronRight size={16} /></button>
      </div>

      {loading && !data && <div className="text-center text-sm text-brown-light/30 py-8">正在打开这枚胶囊…</div>}

      {data && (
        /* 三四七〇批：frost-lite=壁纸态下给整页胶囊裸排版垫磨砂承托卡；无壁纸零样式 */
        <div className="space-y-5 frost-lite">
          {/* hero：胶囊封面标题（一一四〇批：撤掉与刊头重复的 Monthly Capsule 眉，只留封面大字） */}
          <div className="text-center pt-2 pb-1">
            <h1 className="font-display text-[2.1rem] hero-title tracking-[0.05em] leading-tight">我们的{monthNum}月</h1>
            <p className="font-serif text-[11.5px] text-brown-light/45 mt-1">{data.msgCount > 0 ? `这个月说了 ${data.msgCount} 句话` : '这个月还很安静'}</p>
          </div>

          <StarlightConstellation
            items={capsuleConstellation}
            center={data.topMems.length}
            centerSub="颗高亮记忆"
            ariaLabel={`${roleName}${monthNum}月记忆Fall星图`}
            caption="每颗绒籽都是这个月的一类真实足迹。"
            contextDetails={[...data.topMems.map((memory) => memory.content), data.anchor, data.blessing].filter((text): text is string => Boolean(text))}
          />

          {/* 高频词 TOP5 */}
          <div>
            <SectionLabel className="mb-3">聊得最多</SectionLabel>
            {data.words.length > 0 ? (
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2 px-0.5">
                {data.words.map(([w, c], i) => (
                  <span key={w} className="font-serif text-brown/85" style={{ fontSize: `${19 - i * 2}px`, opacity: 1 - i * 0.12 }}>
                    {w}<span className="text-[9px] text-brown-light/35 font-mono ml-0.5">×{c}</span>
                  </span>
                ))}
              </div>
            ) : <div className="font-serif text-[12px] text-brown-light/45 px-0.5">这个月的话还不够多，攒不出高频词</div>}
          </div>

          {/* 心情天气(复用 moodWeather) */}
          <div>
            <SectionLabel className="mb-3">心情天气</SectionLabel>
            {data.weather ? (
              <div className="flex items-start gap-3 px-0.5">
                <span className="text-[2rem] leading-none">{data.weather.emoji}</span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] text-brown font-medium">{data.weather.label}</span>
                    <span className="w-2 h-2 rounded-full" style={{ background: valenceColor(data.weather.avgV) }} />
                    <span className="text-[9px] text-brown-light/35 font-mono">{data.weather.count} 条情绪记录</span>
                  </div>
                  <p className="font-serif text-[12px] text-brown-light/60 leading-relaxed mt-1">{data.weather.note}</p>
                </div>
              </div>
            ) : <div className="font-serif text-[12px] text-brown-light/45 px-0.5">这个月的情绪记录不足，看不出天气</div>}
          </div>

          {/* 重要记忆 TOP3 */}
          <div>
            <SectionLabel className="mb-3">最亮的三颗</SectionLabel>
            {data.topMems.length > 0 ? (
              <div className="pl-3.5 border-l border-brown-light/25 dark:border-brown-light/15 space-y-3.5">
                {data.topMems.map((m, i) => (
                  <div key={i}>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="inline-flex gap-[2px]">{Array.from({ length: Math.min(5, m.importance) }).map((_, j) => <FallMark key={j} className="w-4 h-4 opacity-85" color="#c8a470" />)}</span>
                      <span className="text-[9px] text-brown-light/30 font-mono">{String(m.created_at).slice(5, 10)}</span>
                    </div>
                    <p className="font-serif text-[13px] text-brown/85 leading-[1.8]">{m.content}</p>
                  </div>
                ))}
              </div>
            ) : <div className="font-serif text-[12px] text-brown-light/45 px-0.5">这个月还没有记下什么</div>}
          </div>

          {/* 五六一〇批：本月能力脚印（N16 候选3）。有才显示；细账仍在能力足迹页。 */}
          {data.footprints && data.footprints.total > 0 ? (
            <div>
              <SectionLabel className="mb-3">这个月主动记下</SectionLabel>
              <p className="font-serif text-[13px] text-brown/85 leading-[1.8] px-0.5">
                主动记下了 {data.footprints.total} 次
                {data.footprints.top.length > 0
                  ? `（${data.footprints.top.map((x) => `${x.label} ×${x.count}`).join(' · ')}）`
                  : ''}
              </p>
              <div className="text-[9px] text-brown-light/35 px-0.5 mt-1">真写进日记本、待办、记忆库才算。细账在空间 → 记忆 → <button type="button" onClick={goFootprint} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">能力足迹</button>。</div>
            </div>
          ) : null}

          {/* 小账目：点歌 / 日记 */}
          <div className="flex items-center justify-center gap-6 pt-1">
            <div className="text-center">
              <div className="font-display text-[1.6rem] text-brown/85 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{data.songCount}</div>
              <div className="text-[9px] text-brown-light/40 tracking-[0.2em] uppercase mt-1">songs</div>
            </div>
            <span className="w-px h-8 bg-brown-light/20" />
            <div className="text-center">
              <div className="font-display text-[1.6rem] text-brown/85 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{data.diaryCount}</div>
              <div className="text-[9px] text-brown-light/40 tracking-[0.2em] uppercase mt-1">diaries</div>
            </div>
          </div>

          {/* 二二八批·候选C：这个月TA写给自己的话（人格匣子锚点语摘句，有才显示） */}
          {data.anchor ? (
            <div className="pt-1">
              <SectionLabel className="mb-2">写给自己的话</SectionLabel>
              <p className="font-serif text-[13px] text-brown/80 leading-[1.9] px-0.5 italic">「{data.anchor}」</p>
              <div className="text-[9px] text-brown-light/35 px-0.5 mt-1">——这个月TA在人格匣子里写下的锚点语</div>
            </div>
          ) : null}

          {/* TA 的月度寄语(可选，配了系统AI通道才显示) */}
          {data.blessing ? (
            <div className="pt-2">
              <SectionLabel className="mb-3">{roleName}的寄语</SectionLabel>
              <p className="font-serif text-[13.5px] text-brown/85 leading-[2] px-0.5 whitespace-pre-wrap">{data.blessing}</p>
            </div>
          ) : hasChannel ? (
            <div className="pt-1 text-center space-y-1.5">
              <button onClick={genBlessing} disabled={genBusy}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[11px] tracking-[0.15em] hover:bg-accent/10 active:scale-95 transition-all disabled:opacity-40">
                <Feather size={11} className={genBusy ? 'animate-pulse' : ''} />
                {genBusy ? '正在写…' : `让 ${roleName} 写一段月度寄语`}
              </button>
              {genErr && <div className="text-[10px] text-rose-warm/80">{genErr}</div>}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
