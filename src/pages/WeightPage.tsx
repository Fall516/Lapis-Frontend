import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Scale, Sparkles, Loader2, Settings2, Trash2, X, Check, ShieldCheck, ShieldOff, Flame, TrendingDown, TrendingUp, Minus, CalendarCheck2, Plus } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { Expl } from '../components/Expl';
import { SectionLabel } from '../components/SectionLabel';
import { EmptyState } from '../components/EmptyState';
import { useAppStore } from '../stores/appStore';
import { useChatStore, noteAutonomousLanding } from '../stores/chatStore';
import { useSaveFlash } from '../utils/useSaveFlash';
import { resolveRoleCreativeConn } from '../utils/summaryGen';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import {
  EMPTY_WEIGHT_DATA,
  HABIT_DEFS,
  buildWeeklyDataText,
  canRoleReadDailyCheckIn,
  completedDays,
  dayHasContent,
  addLocalDays,
  dueWeeklyWindow,
  loadWeightData,
  normalizeWeightData,
  saveWeightData,
  todayLocal,
  weightJournalContextLine,
  type DueWeeklyWindow,
  type HabitAnswers,
  type CustomCheckInItem,
  type WeightData,
  type WeightEntry,
} from '../utils/weightJournal';

// ── 每日打卡（由原体重手帐无损升级；体重趋势继续保留）──
function shortD(d: string): string { const [, m, dd] = d.split('-'); return `${Number(m)}/${Number(dd)}`; }
// 三九二〇批：三个函数此前经 new Date()/setDate 设备钟迭代——「今天」锚点跟 todayLocal()（已北京化）
// 同钟，日期步进全部换 addLocalDays 纯键算术（正午承载，时区中立），组件里不再碰设备钟。
function daysAgo(n: number): string { return addLocalDays(todayLocal(), -n); }

// 连续打卡：从今天(没记则从昨天)往回数连续有记录的天数
function calcStreak(entries: Array<{ d: string }>): number {
  const have = new Set(entries.map((e) => e.d));
  let day = todayLocal();
  if (!have.has(day)) day = addLocalDays(day, -1);
  let n = 0;
  while (have.has(day)) { n++; day = addLocalDays(day, -1); }
  return n;
}
// 某个日期往前7天(含当天)内已记录值的均值——手帐记录会缺天，按"最近记的几次"平均更诚实
function ma7(entries: WeightEntry[], idx: number): number {
  const end = entries[idx].d;
  const start = addLocalDays(end, -6);
  let sum = 0, n = 0;
  for (let i = idx; i >= 0 && entries[i].d >= start; i--) { sum += entries[i].kg; n++; }
  return sum / Math.max(1, n);
}
function weekAvg(entries: WeightEntry[], fromDaysAgo: number, toDaysAgo: number): number | null {
  const lo = daysAgo(fromDaysAgo), hi = daysAgo(toDaysAgo);
  const xs = entries.filter((e) => e.d >= lo && e.d <= hi);
  if (!xs.length) return null;
  return xs.reduce((s, e) => s + e.kg, 0) / xs.length;
}

export function WeightPage() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const userProfile = useAppStore((s) => s.userProfile);
  const saveFlash = useSaveFlash();
  const [data, setData] = useState<WeightData>(EMPTY_WEIGHT_DATA);
  const [loaded, setLoaded] = useState(false);
  const [inputVal, setInputVal] = useState('');
  const [inputNote, setInputNote] = useState('');
  const [habitInput, setHabitInput] = useState<HabitAnswers>({});
  const [customInput, setCustomInput] = useState<Record<string, string>>({});
  const [newItemLabel, setNewItemLabel] = useState('');
  const [inputDate, setInputDate] = useState(todayLocal()); // 支持补记过去某天
  const [range, setRange] = useState<30 | 90 | 0>(30);    // 0=全部
  const [tip, setTip] = useState<{ x: number; y: number; e: WeightEntry } | null>(null);
  const [delAsk, setDelAsk] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [saying, setSaying] = useState(false);
  const [sayMsg, setSayMsg] = useState('');
  const [reporting, setReporting] = useState(false);
  const [reportMsg, setReportMsg] = useState('');
  const autoReportAttempts = useRef(new Set<string>());

  useEffect(() => {
    void loadWeightData(currentAiId).then((next) => {
      setData(next);
      // 旧 shareWithAi 仍无损迁到逐角色周报名单；v3 的全角色只读范围由独立布尔明确控制。
      void saveWeightData(next).catch(() => {});
    }).finally(() => setLoaded(true));
    // 首次迁移只认打开页面时的角色来承接旧周报授权；切角色不会批量发起模型周报。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const persist = useCallback((next: WeightData) => {
    const normalized = normalizeWeightData(next);
    setData(normalized);
    void saveWeightData(normalized).catch(() => {});
  }, []);

  const unit = data.unit;
  const toDisp = (kg: number) => unit === 'jin' ? kg * 2 : kg;         // 存 kg，显示按单位换算
  const fromDisp = (v: number) => unit === 'jin' ? v / 2 : v;
  const uLabel = unit === 'jin' ? '斤' : 'kg';
  const fmt = (kg: number) => toDisp(kg).toFixed(1);

  useEffect(() => {
    if (!loaded) return;
    const weight = data.entries.find((entry) => entry.d === inputDate);
    const checkIn = data.checkIns.find((entry) => entry.d === inputDate);
    setInputVal(weight ? fmt(weight.kg) : '');
    setInputNote(checkIn?.reflection || weight?.note || '');
    setHabitInput(checkIn?.habits || {});
    setCustomInput(checkIn?.custom || {});
    // 仅在换日期、载入或已保存数据变化时把当天存档带回表单。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, inputDate, data.entries, data.checkIns, data.unit]);

  const entries = data.entries;
  const last = entries[entries.length - 1] || null;
  const first = entries[0] || null;
  const allLoggedDays = useMemo(() => completedDays(data), [data]);
  const streak = useMemo(() => calcStreak(allLoggedDays.map((d) => ({ d }))), [allLoggedDays]);
  const thisWeek = useMemo(() => weekAvg(entries, 6, 0), [entries]);
  const lastWeek = useMemo(() => weekAvg(entries, 13, 7), [entries]);
  const weekDelta = thisWeek != null && lastWeek != null ? thisWeek - lastWeek : null;
  const bmi = last && data.heightCm ? last.kg / Math.pow(data.heightCm / 100, 2) : null;
  const bmiTag = bmi == null ? '' : bmi < 18.5 ? '偏瘦' : bmi < 24 ? '正常' : bmi < 28 ? '偏胖' : '肥胖';

  const saveEntry = () => {
    if (!dayHasContent({ kgText: inputVal, reflection: inputNote, habits: habitInput, custom: customInput })) return;
    const rawWeight = inputVal.trim() ? parseFloat(inputVal) : null;
    if (rawWeight != null && (!isFinite(rawWeight) || rawWeight <= 0)) return;
    const kg = rawWeight == null ? null : Math.round(fromDisp(rawWeight) * 10) / 10;
    if (kg != null && (kg < 20 || kg > 300)) return; // 明显是误触的数字不收
    const reflection = inputNote.trim();
    const habits = Object.fromEntries(Object.entries(habitInput).filter(([, value]) => typeof value === 'boolean')) as HabitAnswers;
    const custom = Object.fromEntries(Object.entries(customInput).map(([id, value]) => [id, value.trim().slice(0, 500)]).filter(([, value]) => value));
    const nextEntries = data.entries.filter((entry) => entry.d !== inputDate);
    if (kg != null) nextEntries.push({ d: inputDate, kg, ...(reflection ? { note: reflection.slice(0, 240) } : {}) });
    nextEntries.sort((a, b) => a.d.localeCompare(b.d));
    const nextCheckIns = data.checkIns.filter((entry) => entry.d !== inputDate);
    if (reflection || Object.keys(habits).length || Object.keys(custom).length) nextCheckIns.push({ d: inputDate, habits, custom, ...(reflection ? { reflection } : {}) });
    nextCheckIns.sort((a, b) => a.d.localeCompare(b.d));
    persist({ ...data, entries: nextEntries, checkIns: nextCheckIns });
    saveFlash.flash();
  };
  const removeEntry = (d: string) => {
    persist({ ...data, entries: entries.filter((e) => e.d !== d) });
    setDelAsk(null); setTip(null);
  };

  const removeDay = (d: string) => {
    persist({
      ...data,
      entries: data.entries.filter((entry) => entry.d !== d),
      checkIns: data.checkIns.filter((entry) => entry.d !== d),
    });
    setDelAsk(null);
  };

  const isShared = canRoleReadDailyCheckIn(data, currentAiId);
  const weeklyEnabled = data.sharedRoleIds.includes(currentAiId);
  const currentRole = roles.find((role) => role.id === currentAiId);

  const addCustomItem = () => {
    const label = newItemLabel.trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!label || data.customItems.some((item) => item.label.toLocaleLowerCase() === label.toLocaleLowerCase()) || data.customItems.length >= 20) return;
    const id = `custom-${Date.now().toString(36)}`;
    persist({ ...data, customItems: [...data.customItems, { id, label, active: true }] });
    setNewItemLabel('');
  };

  const setCustomItemActive = (item: CustomCheckInItem, active: boolean) => {
    persist({ ...data, customItems: data.customItems.map((entry) => entry.id === item.id ? { ...entry, active } : entry) });
  };

  // ── 让TA说两句：走该角色自己的通道；隐私开关决定它能知道什么 ──
  const sayOnce = async () => {
    if (saying || (!entries.length && !data.checkIns.length)) return;
    if (!isShared) { setSayMsg(`先打开“让${currentRole?.name || 'TA'}知道”`); setTimeout(() => setSayMsg(''), 4000); return; }
    const conn = resolveRoleCreativeConn(currentAiId);
    if (!conn) { setSayMsg('先给角色配好自己的通道；TA的回应不由系统AI代写'); setTimeout(() => setSayMsg(''), 4000); return; }
    const roleName = currentRole?.name || 'TA';
    const facts = await weightJournalContextLine(currentAiId, '体重 健康 运动 饮食 刷牙 打卡');
    const identity = currentRole ? buildRoleIdentityForFeature(currentRole, userProfile, 5000) : '';
    setSaying(true); setSayMsg('');
    try {
      const resp = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model,
          system: `你是「${roleName}」。下面是你原本的角色设定与关系资料；继续用你自己的口吻和关系来回应，不要变成通用健康教练。\n${identity}\n\n${facts}\n自然地说两三句就好，可以鼓励、心疼、打趣或提醒；不羞辱、不做医疗诊断，也别机械列数据。只输出说的话本身。`,
          // 七七一批：用户点「让TA说两句」盯着等结果——不得挂后台级（后台=忙时15秒快败+可被聊天掐），也别再错记胶囊账。
          messages: [{ role: 'user', content: '嗯。' }], maxTokens: 300, purpose: 'weight-say',
          conversationKey: `weight-note:${currentAiId}`,
        }),
      }, { fetcher: fetch });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok) { setSayMsg(String(d?.error || `HTTP ${resp.status}`)); setTimeout(() => setSayMsg(''), 5000); return; }
      const u = d?.usage;
      if (u) useAppStore.getState().addRelayTokenUsage(u, currentAiId);
      const text = (d?.text || '').trim();
      if (!text) { setSayMsg('这次没说出话来，再试一次'); setTimeout(() => setSayMsg(''), 5000); return; }
      useChatStore.getState().pushAssistantMessage(currentAiId, text, undefined, false, false, undefined, undefined, undefined, u); // 一〇二六：真实上游用量随消息落库
      // 二三七批·落地回灌(同二二一/二三六批一类)：单发生成的话，续用会话里的TA不知道自己说过
      noteAutonomousLanding(currentAiId, text);
      setSayMsg('说好了，去聊天里看 ✓');
    } catch (e: any) {
      setSayMsg(e?.message || '网络错误');
      setTimeout(() => setSayMsg(''), 5000);
    } finally {
      setSaying(false);
    }
  };

  // 五七三〇批：星星说两句 / 周报已经推进聊天后，提示可点进去看。不自动跳（人可能还在打卡）。
  // 跳转零 fetch 零新消息。purpose / conversationKey / 授权 / 周报闸一字不改。
  const goChatToSee = () => {
    useAppStore.getState().setPage('chat');
  };

  const dueWindow = useMemo(() => dueWeeklyWindow(data, currentAiId), [data, currentAiId]);
  const roleReports = useMemo(
    () => data.weeklyReports.filter((report) => report.roleId === currentAiId).sort((a, b) => b.to.localeCompare(a.to)),
    [data.weeklyReports, currentAiId],
  );

  const generateWeeklyReport = useCallback(async (window: DueWeeklyWindow, automatic = false) => {
    if (reporting || !currentRole || !data.sharedRoleIds.includes(currentAiId)) return;
    const conn = resolveRoleCreativeConn(currentAiId);
    if (!conn) {
      setReportMsg('周报到期了，但这个角色还没有可用通道');
      return;
    }
    const identity = buildRoleIdentityForFeature(currentRole, userProfile, 5600);
    const facts = buildWeeklyDataText(data, window);
    setReporting(true);
    setReportMsg(automatic ? `${currentRole.name}正在整理这7天…` : '正在整理这7天…');
    try {
      const response = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: conn.baseUrl,
          apiKey: conn.apiKey,
          model: conn.modelOverride || conn.model,
          system: `你是「${currentRole.name}」。下面是你原本的角色设定与关系资料，必须保持原来的口吻、关系和性格，不要变成通用健康教练。\n${identity}\n\n现在为ta做一份7日健康打卡周报：先温柔概括做得怎样和体重趋势，再指出一两个真实规律，最后给下周一两个轻量、具体的陪伴建议。空白代表未知，绝不能当成“没有做”；不羞辱、不吓人、不做医疗诊断。写成自然对话，约200到350字，只输出周报正文。`,
          messages: [{ role: 'user', content: facts }],
          maxTokens: 700,
          // 七七〇批：自动到期触发（进页面就跑）≠用户在等结果——必须带 -background 后缀让桥接后台让路，
          // 否则被当主聊天级：真聊天掐不掉它、还误写聊天热窗口时间戳压制漫游/日记（一八八批 vibe 同款病）。
          // 手动点「生成本期周报」＝用户在等，保持原 chat 级优先不变。
          purpose: automatic ? 'weight-weekly-report-background' : 'weight-weekly-report',
          conversationKey: `weight-weekly:${currentAiId}`,
        }),
      }, { fetcher: fetch });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setReportMsg(String(body?.error || `HTTP ${response.status}`)); return; }
      const text = String(body?.text || '').trim();
      if (!text) { setReportMsg('通道这次没有返回周报，可以手动再试'); return; }
      const usage = body?.usage;
      if (usage) useAppStore.getState().addRelayTokenUsage(usage, currentAiId);
      const latest = await loadWeightData();
      const id = `${currentAiId}:${window.from}:${window.to}`;
      if (!latest.weeklyReports.some((report) => report.id === id)) {
        persist({
          ...latest,
          weeklyReports: [...latest.weeklyReports, { id, roleId: currentAiId, from: window.from, to: window.to, createdAt: Date.now(), text }],
        });
      }
      useChatStore.getState().pushAssistantMessage(currentAiId, `【7日健康周报 · ${shortD(window.from)}—${shortD(window.to)}】\n${text}`, undefined, false, false, undefined, undefined, undefined, usage); // 一〇二六：真实上游用量随消息落库
      noteAutonomousLanding(currentAiId, text);
      setReportMsg('周报做好了，已放进聊天 ✓');
    } catch (error: any) {
      setReportMsg(error?.message || '网络错误');
    } finally {
      setReporting(false);
    }
  }, [reporting, currentRole, data, currentAiId, userProfile, persist]);

  useEffect(() => {
    if (!loaded || !dueWindow || reporting || !weeklyEnabled) return;
    const key = `${currentAiId}:${dueWindow.from}:${dueWindow.to}`;
    if (autoReportAttempts.current.size > 0 || autoReportAttempts.current.has(key)) return;
    autoReportAttempts.current.add(key);
    void generateWeeklyReport(dueWindow, true);
  }, [loaded, dueWindow, reporting, weeklyEnabled, currentAiId, generateWeeklyReport]);

  // ── 趋势图数据（SVG viewBox 360×180，HTML tooltip 用百分比定位跟随缩放）──
  const chart = useMemo(() => {
    const lo = range === 0 ? '' : daysAgo(range - 1);
    const xs = entries.filter((e) => e.d >= lo);
    if (xs.length < 2) return null;
    const W = 360, H = 180, padL = 34, padR = 14, padT = 16, padB = 22;
    const t0 = new Date(xs[0].d).getTime(), t1 = new Date(xs[xs.length - 1].d).getTime();
    const span = Math.max(1, t1 - t0);
    let lo2 = Math.min(...xs.map((e) => e.kg)), hi2 = Math.max(...xs.map((e) => e.kg));
    // 目标线离数据太远会把曲线压扁：5kg 以内才纳入取值域
    const goalIn = data.goalKg != null && data.goalKg > lo2 - 5 && data.goalKg < hi2 + 5;
    if (goalIn) { lo2 = Math.min(lo2, data.goalKg!); hi2 = Math.max(hi2, data.goalKg!); }
    const padV = Math.max(0.5, (hi2 - lo2) * 0.15);
    lo2 -= padV; hi2 += padV;
    const px = (d: string) => padL + ((new Date(d).getTime() - t0) / span) * (W - padL - padR);
    const py = (kg: number) => padT + (1 - (kg - lo2) / (hi2 - lo2)) * (H - padT - padB);
    const idxOf = new Map(entries.map((e, i) => [e.d, i]));
    const pts = xs.map((e) => ({ e, x: px(e.d), y: py(e.kg) }));
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const maPts = xs.length >= 3 ? pts.map((p) => ({ x: p.x, y: py(ma7(entries, idxOf.get(p.e.d)!)) })) : [];
    const maLine = maPts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const midKg = (lo2 + hi2) / 2;
    const ticks = [lo2 + padV * 0.4, midKg, hi2 - padV * 0.4].map((v) => ({ v, y: py(v) }));
    const midD = xs[Math.floor(xs.length / 2)].d;
    return { W, H, pts, line, maPts, maLine, ticks, goalY: goalIn ? py(data.goalKg!) : null, xLabels: [{ d: xs[0].d, x: px(xs[0].d) }, { d: midD, x: px(midD) }, { d: xs[xs.length - 1].d, x: px(xs[xs.length - 1].d) }] };
  }, [entries, range, data.goalKg]);

  const histAll = [...entries].reverse();
  const dailyHistory = [...allLoggedDays].reverse().slice(0, showAll ? allLoggedDays.length : 14);
  const todayDone = allLoggedDays.includes(todayLocal());
  const goalDiff = last && data.goalKg != null ? last.kg - data.goalKg : null;
  const startKg = first?.kg ?? null;
  const goalProgress = startKg != null && data.goalKg != null && last && startKg > data.goalKg
    ? Math.min(100, Math.max(0, ((startKg - last.kg) / (startKg - data.goalKg)) * 100)) : null;

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5" onClick={() => setTip(null)}>
      <EditorialHeader
        kicker="Daily Check-in"
        title="每日打卡"
        icon={<Scale size={22} className="text-gold shrink-0" strokeWidth={1.8} />}
        subtitle={data.allRolesVisible ? '只存本机 · 所有角色可见' : isShared ? `只存本机 · ${currentRole?.name || 'TA'}已获授权` : `只存本机 · 不告诉${currentRole?.name || 'TA'}`}
        focusValue={last ? <>{fmt(last.kg)}<span className="text-[0.85rem] ml-0.5">{uLabel}</span></> : '—'}
        focusLabel="current"
        controls={<div className="flex items-center gap-2 relative">
          <button onClick={(ev) => { ev.stopPropagation(); void sayOnce(); }} disabled={saying || (!entries.length && !data.checkIns.length)} title="让当前角色按原设定说两句" className="p-2 rounded-xl text-brown-light/40 hover:text-peach hover:bg-peach/5 transition-all disabled:opacity-40">
            {saying ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          </button>
          <button onClick={() => setShowSettings(true)} className="p-2 rounded-xl text-brown-light/40 hover:text-accent hover:bg-accent/5 transition-all"><Settings2 size={15} /></button>
          {sayMsg && (sayMsg.includes('去聊天')
            ? <button type="button" onClick={goChatToSee} className="absolute right-0 top-full mt-1 z-20 whitespace-nowrap text-[10px] text-accent-dim dark:text-accent underline-offset-2 hover:underline bg-cream/95 dark:bg-[#15120f]/95 px-2 py-1 rounded-lg shadow-md border border-accent/15">{sayMsg}</button>
            : <div className="absolute right-0 top-full mt-1 z-20 whitespace-nowrap text-[10px] text-brown-light/70 bg-cream/95 dark:bg-[#15120f]/95 px-2 py-1 rounded-lg shadow-md border border-accent/15">{sayMsg}</div>)}
        </div>}
      />

      {/* ══ 每日打卡：体重、心得、习惯都可独立选填 ══ */}
      <section className="space-y-3">
        {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
        <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">{todayDone ? '今天已打卡 · 可继续修改' : '今天还没打卡'}</span>}>Daily Check-in</SectionLabel>
        <div className="flex items-center gap-2">
          <input type="date" value={inputDate} max={todayLocal()} onChange={(e) => setInputDate(e.target.value || todayLocal())}
            className="shrink-0 w-[7.2rem] bg-white/55 dark:bg-white/10 border border-cream-dark/40 dark:border-accent/15 rounded-xl px-2 py-2 text-[11px] text-brown dark:text-[#f2ead9] outline-none focus:border-accent/50" />
          <div className="flex-1 flex items-center bg-white/55 dark:bg-white/10 border border-cream-dark/40 dark:border-accent/15 rounded-xl px-3 focus-within:border-accent/50">
            <input inputMode="decimal" value={inputVal} onChange={(e) => setInputVal(e.target.value.replace(/[^\d.]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveEntry(); }}
              placeholder={last ? fmt(last.kg) : (unit === 'jin' ? '110.0' : '55.0')}
              className="w-full bg-transparent py-2 text-[15px] font-display text-brown dark:text-[#f2ead9] outline-none placeholder:text-brown-light/25" style={{ fontVariantNumeric: 'tabular-nums' }} />
            <span className="text-[11px] text-brown-light/40 font-serif shrink-0">{uLabel}</span>
          </div>
          <button onClick={saveEntry} disabled={!dayHasContent({ kgText: inputVal, reflection: inputNote, habits: habitInput, custom: customInput })}
            className={`shrink-0 px-4 py-2 rounded-xl text-[12px] font-medium transition-all active:scale-95 disabled:opacity-35 ${saveFlash.saved ? 'bg-mint text-white' : 'bg-accent/15 text-accent border border-accent/30'}`}>
            {saveFlash.saved ? <Check size={14} /> : '打卡'}
          </button>
        </div>
        <p className="text-[10px] text-brown-light/42 font-serif">每项都可不填；“不填”是未知，不会被当成“没有”。</p>
        {/* 九九一批：平铺两行小字收进 Expl（文案未改），同页其余说明早已是折叠款 */}
        <Expl summary={`保存后${currentRole?.name || 'TA'}什么时候能看到`}>
          {isShared
            ? `保存后不用等周报：${currentRole?.name || 'TA'}在你下一次正常私聊时就会看到最新内容；改了任意一项，下一条消息会立即刷新。想让TA现在回应，可以点右上角星星。`
            : `现在只存本机；给${currentRole?.name || 'TA'}单独授权后，下一次正常私聊就会同步，不必等满7天。`}
        </Expl>
        <div className="grid grid-cols-1 min-[390px]:grid-cols-2 gap-2" onClick={(event) => event.stopPropagation()}>
          {HABIT_DEFS.map((habit) => {
            const value = habitInput[habit.key];
            return (
              <div key={habit.key} className="flex items-center gap-1.5 rounded-xl border border-brown-light/10 bg-white/28 dark:bg-white/[0.04] px-2.5 py-2">
                <span className="min-w-0 flex-1 truncate text-[11px] text-brown/80 dark:text-[#f2ead9]/78">{habit.label}</span>
                <button type="button" onClick={() => setHabitInput((prev) => ({ ...prev, [habit.key]: true }))}
                  className={`min-w-8 rounded-lg px-1.5 py-1 text-[10px] transition-colors ${value === true ? 'bg-mint/20 text-mint border border-mint/35' : 'text-brown-light/40 border border-transparent'}`}>有</button>
                <button type="button" onClick={() => setHabitInput((prev) => ({ ...prev, [habit.key]: false }))}
                  className={`min-w-8 rounded-lg px-1.5 py-1 text-[10px] transition-colors ${value === false ? 'bg-rose-warm/12 text-rose-warm border border-rose-warm/25' : 'text-brown-light/40 border border-transparent'}`}>没有</button>
                <button type="button" aria-label={`${habit.label}不填`} onClick={() => setHabitInput((prev) => { const next = { ...prev }; delete next[habit.key]; return next; })}
                  className={`min-w-6 rounded-lg px-1 py-1 text-[10px] transition-colors ${value === undefined ? 'bg-brown-light/10 text-brown-light/60' : 'text-brown-light/30'}`}>—</button>
              </div>
            );
          })}
        </div>
        <div className="space-y-2 rounded-2xl border border-accent/10 bg-white/22 p-3 dark:bg-white/[0.025]" onClick={(event) => event.stopPropagation()}>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[10px] tracking-[0.12em] text-brown-light/50">我的自定义项目</span>
            <span className="text-[9px] text-brown-light/35">文字、时长、数字都能写</span>
          </div>
          {data.customItems.filter((item) => item.active).map((item) => (
            <label key={item.id} className="flex items-center gap-2">
              <span className="w-14 shrink-0 truncate text-[11px] text-brown/75 dark:text-cream/75">{item.label}</span>
              <input value={customInput[item.id] || ''} onChange={(event) => setCustomInput((current) => ({ ...current, [item.id]: event.target.value }))}
                maxLength={500} placeholder={item.placeholder || `记录今天的${item.label}…`}
                className="min-w-0 flex-1 rounded-xl border border-brown-light/10 bg-white/45 px-3 py-2 text-[11px] text-brown outline-none focus:border-accent/35 dark:bg-white/[0.04] dark:text-cream" />
              <button type="button" onClick={() => setCustomItemActive(item, false)} aria-label={`收起${item.label}项目`} title="收起项目（历史不会删除）"
                className="p-1.5 text-brown-light/25 transition-colors hover:text-rose-warm"><X size={12} /></button>
            </label>
          ))}
          <div className="flex items-center gap-2 border-t border-brown-light/8 pt-2">
            <input value={newItemLabel} onChange={(event) => setNewItemLabel(event.target.value)} maxLength={24} placeholder="再加一项，比如阅读、背单词…"
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) addCustomItem(); }}
              className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-[10.5px] text-brown outline-none placeholder:text-brown-light/30 dark:text-cream" />
            <button type="button" onClick={addCustomItem} disabled={!newItemLabel.trim() || data.customItems.length >= 20}
              className="inline-flex items-center gap-1 rounded-full border border-accent/25 px-2.5 py-1 text-[9.5px] text-accent disabled:opacity-35"><Plus size={11} />添加项目</button>
          </div>
        </div>
        <textarea value={inputNote} onChange={(e) => setInputNote(e.target.value)} maxLength={500} rows={3} placeholder="今天的心得（可不写）：心情、饮食、运动感受，或者任何想留给自己和TA的话…"
          className="w-full resize-none rounded-xl border border-brown-light/12 bg-white/28 dark:bg-white/[0.04] px-3 py-2 text-[11px] leading-5 font-serif text-brown/80 dark:text-[#f2ead9]/70 outline-none focus:border-accent/40 placeholder:text-brown-light/25" />
      </section>

      {/* ══ 趋势 · 曲线 + 7日均线 + 目标线 ══ */}
      <section className="space-y-2.5">
        <SectionLabel right={
          <div className="flex items-center gap-1 shrink-0">
            {([30, 90, 0] as const).map((r) => (
              <button key={r} onClick={() => { setRange(r); setTip(null); }}
                className={`px-2.5 py-1 rounded-full text-[10px] transition-all ${range === r ? 'bg-accent/15 text-accent border border-accent/30' : 'text-brown-light/45 hover:text-brown'}`}>
                {r === 0 ? '全部' : `${r}天`}
              </button>
            ))}
          </div>
        }>Trend</SectionLabel>
        {chart ? (
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="w-full h-auto block">
              {chart.ticks.map((t, i) => (
                <g key={i}>
                  <line x1={34} x2={chart.W - 14} y1={t.y} y2={t.y} stroke="var(--color-brown-light)" strokeOpacity={0.14} strokeWidth={1} />
                  <text x={30} y={t.y + 3} textAnchor="end" fontSize={8.5} fill="var(--color-brown-light)" fillOpacity={0.55} style={{ fontVariantNumeric: 'tabular-nums' }}>{toDisp(t.v).toFixed(1)}</text>
                </g>
              ))}
              {chart.goalY != null && (
                <g>
                  <line x1={34} x2={chart.W - 14} y1={chart.goalY} y2={chart.goalY} stroke="var(--color-mint)" strokeOpacity={0.75} strokeWidth={1.2} strokeDasharray="4 4" />
                  <text x={chart.W - 14} y={chart.goalY - 4} textAnchor="end" fontSize={8.5} fill="var(--color-mint)">目标 {toDisp(data.goalKg!).toFixed(1)}</text>
                </g>
              )}
              {chart.maPts.length > 0 && (
                <g>
                  <path d={chart.maLine} fill="none" stroke="var(--color-brown-light)" strokeOpacity={0.6} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
                  <text x={chart.maPts[chart.maPts.length - 1].x - 4} y={chart.maPts[chart.maPts.length - 1].y - 6} textAnchor="end" fontSize={8.5} fill="var(--color-brown-light)" fillOpacity={0.7}>7日均</text>
                </g>
              )}
              <path d={chart.line} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {chart.pts.map((p) => (
                <g key={p.e.d}>
                  <circle cx={p.x} cy={p.y} r={chart.pts.length > 45 ? 2 : 3.2} fill="var(--color-accent)" stroke="var(--color-card-bg, #fff)" strokeWidth={1.5} />
                  <circle cx={p.x} cy={p.y} r={12} fill="transparent" onClick={() => setTip(tip?.e.d === p.e.d ? null : { x: p.x, y: p.y, e: p.e })} style={{ cursor: 'pointer' }} />
                </g>
              ))}
              {chart.xLabels.map((l, i) => (
                <text key={i} x={l.x} y={chart.H - 8} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} fontSize={8.5} fill="var(--color-brown-light)" fillOpacity={0.55}>{shortD(l.d)}</text>
              ))}
            </svg>
            {tip && (
              <div className="absolute z-10 -translate-x-1/2 -translate-y-full pointer-events-none"
                style={{ left: `${(tip.x / chart.W) * 100}%`, top: `${(tip.y / chart.H) * 100}%`, marginTop: '-8px' }}>
                <div className="bg-cream/95 dark:bg-[#15120f]/95 border border-accent/20 rounded-lg px-2.5 py-1.5 shadow-md whitespace-nowrap">
                  <div className="text-[10px] text-brown-light/60 font-serif">{shortD(tip.e.d)}</div>
                  <div className="text-[13px] font-display text-brown dark:text-[#f2ead9]" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(tip.e.kg)} {uLabel}</div>
                  {tip.e.note && <div className="text-[10px] text-brown-light/55 font-serif max-w-[10rem] whitespace-normal">{tip.e.note}</div>}
                </div>
              </div>
            )}
          </div>
        ) : (
          <EmptyState compact en="No Curve Yet" zh={entries.length === 1 ? '再记一天，曲线就出来了' : '记下第一笔，从今天开始'} />
        )}
      </section>

      {/* ══ 目标进度 ══ */}
      {data.goalKg != null && last && (
        <section className="space-y-2.5">
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">目标 {fmt(data.goalKg)} {uLabel}</span>}>Goal</SectionLabel>
          {goalProgress != null ? (
            <>
              <div className="h-2 bg-cream-dark/20 dark:bg-accent/12 rounded-full overflow-hidden">
                <div className="h-full bg-mint rounded-full transition-all" style={{ width: `${goalProgress}%` }} />
              </div>
              <p className="text-[11px] text-brown-light/50 font-serif">
                {goalDiff != null && goalDiff <= 0
                  ? '已经到目标了，很了不起——现在是保持的阶段。'
                  : <>从 {fmt(startKg!)} 出发，已完成 {goalProgress.toFixed(0)}%，还差 <span className="text-brown dark:text-[#f2ead9]">{fmt(Math.abs(goalDiff!))}</span> {uLabel}。</>}
              </p>
            </>
          ) : (
            <p className="text-[11px] text-brown-light/45 font-serif">目标比起点高或数据还少，先安心记录，进度条稍后自然出现。</p>
          )}
        </section>
      )}

      {/* ══ 三格小数据：打卡 / 周对比 / BMI ══ */}
      <section className="flex items-stretch text-center">
        <div className="flex-1 flex flex-col items-center gap-0.5">
          <span className="text-[9px] text-brown-light/40 tracking-[0.18em] uppercase font-display">Streak</span>
          <span className="font-display text-[1.35rem] text-amber leading-none flex items-center gap-1" style={{ fontVariantNumeric: 'tabular-nums' }}><Flame size={15} className="opacity-70" />{streak}</span>
          <span className="text-[10px] text-brown-light/40 font-serif">连续记录（天）</span>
        </div>
        <div className="w-px bg-brown-light/12" />
        <div className="flex-1 flex flex-col items-center gap-0.5">
          <span className="text-[9px] text-brown-light/40 tracking-[0.18em] uppercase font-display">vs Last Week</span>
          <span className={`font-display text-[1.35rem] leading-none flex items-center gap-1 ${weekDelta == null ? 'text-brown-light/40' : weekDelta < -0.05 ? 'text-mint' : weekDelta > 0.05 ? 'text-rose-warm' : 'text-brown-light/70'}`} style={{ fontVariantNumeric: 'tabular-nums' }}>
            {weekDelta == null ? '—' : <>{weekDelta < -0.05 ? <TrendingDown size={15} /> : weekDelta > 0.05 ? <TrendingUp size={15} /> : <Minus size={15} />}{Math.abs(toDisp(weekDelta)).toFixed(1)}</>}
          </span>
          <span className="text-[10px] text-brown-light/40 font-serif">周均变化（{uLabel}）</span>
        </div>
        <div className="w-px bg-brown-light/12" />
        <div className="flex-1 flex flex-col items-center gap-0.5">
          <span className="text-[9px] text-brown-light/40 tracking-[0.18em] uppercase font-display">BMI</span>
          <span className="font-display text-[1.35rem] text-brown dark:text-[#f2ead9] leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{bmi ? bmi.toFixed(1) : '—'}</span>
          <span className="text-[10px] text-brown-light/40 font-serif">{bmi ? bmiTag : '设置里填身高'}</span>
        </div>
      </section>

      {/* ══ 可见范围：用户本批要求默认给所有角色；关闭后仍保留旧的逐角色授权 ══ */}
      <section className="space-y-2.5 py-1" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          {data.allRolesVisible ? <ShieldOff size={16} className="text-accent shrink-0" /> : <ShieldCheck size={16} className="text-mint shrink-0" />}
          <div className="flex-1 min-w-0">
            <div className="text-[12px] text-brown dark:text-[#f2ead9]/90">让所有角色看见每日打卡</div>
            <Expl text="打开后，每日心得、学习和其他自定义项目会在各角色下一次正常私聊的动态尾里带上；仍只读同一份本机原数据，不复制记忆、不新开角色窗口。关闭后回到下面的逐角色授权。" />
          </div>
          <button onClick={() => persist({ ...data, allRolesVisible: !data.allRolesVisible })}
            className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${data.allRolesVisible ? 'bg-accent' : 'bg-brown-light/25'}`} aria-label={data.allRolesVisible ? '关闭所有角色可见' : '打开所有角色可见'}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${data.allRolesVisible ? 'left-[18px]' : 'left-0.5'}`} />
          </button>
        </div>
        <div className="ml-7 flex items-center gap-3 rounded-xl border border-brown-light/8 px-2.5 py-2">
            <span className="min-w-0 flex-1 text-[10.5px] text-brown-light/55">{data.allRolesVisible ? `让「${currentRole?.name || '当前角色'}」另外生成七日周报` : `只让「${currentRole?.name || '当前角色'}」知道并生成周报`}</span>
            <button onClick={() => {
              const ids = new Set(data.sharedRoleIds);
              const starts = { ...data.weeklyStartedOnByRole };
              if (ids.has(currentAiId)) ids.delete(currentAiId);
              else {
                ids.add(currentAiId);
                if (!starts[currentAiId]) starts[currentAiId] = todayLocal();
              }
              persist({ ...data, sharedRoleIds: [...ids], weeklyStartedOnByRole: starts });
            }} className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${weeklyEnabled ? 'bg-accent' : 'bg-brown-light/25'}`}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${weeklyEnabled ? 'left-[18px]' : 'left-0.5'}`} />
            </button>
        </div>
        <p className="ml-7 text-[9px] leading-4 text-brown-light/38">最新打卡不用等七天；七日周报只是额外汇总，不是等待周期。</p>
      </section>

      {/* ══ 七日周报：到期时在打开本页后自动走当前角色原通道一次 ══ */}
      <section className="space-y-2.5 rounded-2xl border border-accent/12 bg-white/22 dark:bg-white/[0.035] backdrop-blur-sm p-3.5" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-2.5">
          <CalendarCheck2 size={15} className="text-accent/70" />
          <div className="flex-1 min-w-0">
            <div className="text-[12px] text-brown dark:text-[#f2ead9]/90">{currentRole?.name || 'TA'}的七日周报</div>
            <p className="mt-0.5 text-[10px] leading-4 text-brown-light/48 font-serif">
              {!weeklyEnabled
                ? '打开上面的当前角色周报开关后才会生成；Claude、GPT或API都复用这个角色当前自己的通道。'
                : dueWindow
                  ? `${shortD(dueWindow.from)}—${shortD(dueWindow.to)} 已到期，打开本页会自动整理一次。`
                  : roleReports[0]
                    ? `上一份：${shortD(roleReports[0].from)}—${shortD(roleReports[0].to)}；下一周期满7个自然日再生成。`
                    : '从第一次有效打卡起满7个自然日生成；缺天会如实写“未知”。'}
            </p>
          </div>
          {dueWindow && weeklyEnabled && (
            <button onClick={() => void generateWeeklyReport(dueWindow)} disabled={reporting}
              className="shrink-0 rounded-xl border border-accent/25 bg-accent/10 px-2.5 py-1.5 text-[10px] text-accent disabled:opacity-40">
              {reporting ? <Loader2 size={13} className="animate-spin" /> : '现在生成'}
            </button>
          )}
        </div>
        {reportMsg && (reportMsg.includes('已放进聊天')
          ? <button type="button" onClick={goChatToSee} className="text-[10px] text-accent-dim dark:text-accent underline-offset-2 hover:underline font-serif">{reportMsg}</button>
          : <p className="text-[10px] text-brown-light/60 font-serif">{reportMsg}</p>)}
        {roleReports[0] && (
          <details className="text-[10px] text-brown-light/60 font-serif">
            <summary className="cursor-pointer select-none">查看最近一份周报</summary>
            <p className="mt-2 whitespace-pre-wrap leading-5 text-brown/72 dark:text-[#f2ead9]/65">{roleReports[0].text}</p>
          </details>
        )}
      </section>

      {/* ══ 手帐流水 —— 一一四一批：原「每日打卡历史(Check-ins)」与「体重历史(History)」两段
          同一天出现两遍、信息重叠，并成一本按天的流水账：体重（含前后差值）、习惯回答、心得、
          体重备注全在一行里；两种旧删除能力原样保留（删当天=打卡+体重都删；两样都有时可只删体重）══ */}
      {dailyHistory.length > 0 && (
        <section className="space-y-1 pb-4" onClick={(event) => event.stopPropagation()}>
          <SectionLabel className="pb-1.5" right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">{allLoggedDays.length} 天 · 体重 {entries.length} 条</span>}>Journal</SectionLabel>
          {dailyHistory.map((day, index) => {
            const weight = data.entries.find((entry) => entry.d === day);
            const checkIn = data.checkIns.find((entry) => entry.d === day);
            const prevWeight = weight ? histAll[histAll.indexOf(weight) + 1] : undefined;
            const delta = weight && prevWeight ? weight.kg - prevWeight.kg : null;
            const answers = HABIT_DEFS.flatMap((habit) => typeof checkIn?.habits?.[habit.key] === 'boolean'
              ? [`${habit.label}${checkIn!.habits[habit.key] ? '✓' : '×'}`]
              : []);
            const customAnswers = Object.entries(checkIn?.custom || {}).flatMap(([id, value]) => value
              ? [`${data.customItems.find((item) => item.id === id)?.label || '自定义项目'}：${value.slice(0, 60)}${value.length > 60 ? '…' : ''}`]
              : []);
            const notes = [checkIn?.reflection, weight?.note].filter(Boolean) as string[];
            return (
              <div key={day} className={`flex items-start gap-2.5 py-2 ${index ? 'border-t border-brown-light/8' : ''}`}>
                <button onClick={() => setInputDate(day)} className="w-11 shrink-0 pt-0.5 text-left text-[11px] text-brown-light/55 font-serif">{shortD(day)}</button>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] leading-4 text-brown/75 dark:text-[#f2ead9]/68">
                    {weight && (
                      <span className="mr-1.5 align-baseline">
                        <span className="font-display text-[13px] text-brown dark:text-[#f2ead9]" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(weight.kg)}</span>
                        <span className="text-brown-light/45">{uLabel}</span>
                        {delta != null && Math.abs(delta) >= 0.05 && (
                          <span className={`ml-1 ${delta < 0 ? 'text-mint' : 'text-rose-warm/80'}`} style={{ fontVariantNumeric: 'tabular-nums' }}>{delta < 0 ? '−' : '+'}{Math.abs(toDisp(delta)).toFixed(1)}</span>
                        )}
                      </span>
                    )}
                    {[...answers, ...customAnswers].join(' · ') || (!weight ? '只写了心得' : '')}
                  </p>
                  {notes.map((line) => <p key={line} className="mt-0.5 truncate text-[10px] text-brown-light/45 font-serif">{line}</p>)}
                </div>
                {delAsk === `day:${day}` ? (
                  <span className="flex items-center gap-1 shrink-0">
                    {weight && checkIn && (
                      <button onClick={() => removeEntry(day)} className="rounded-full border border-rose-warm/25 px-2 py-1 text-[10px] text-rose-warm/85 active:scale-95 transition-all">只删体重</button>
                    )}
                    <button onClick={() => removeDay(day)} className="rounded-full border border-rose-warm/30 bg-rose-warm/15 px-2 py-1 text-[10px] text-rose-warm active:scale-95 transition-all">删当天</button>
                    <button onClick={() => setDelAsk(null)} className="p-2 -m-1 text-brown-light/40 active:scale-95 transition-all"><X size={12} /></button>
                  </span>
                ) : (
                  <button onClick={() => setDelAsk(`day:${day}`)} className="p-2.5 -m-1.5 text-brown-light/25 hover:text-rose-warm active:scale-95 transition-all"><Trash2 size={12} /></button>
                )}
              </div>
            );
          })}
          {allLoggedDays.length > 14 && <button onClick={() => setShowAll(!showAll)} className="w-full py-1.5 text-center text-[10px] text-brown-light/45">{showAll ? '收起' : `展开全部 ${allLoggedDays.length} 天`}</button>}
        </section>
      )}

      {loaded && !entries.length && !data.checkIns.length && (
        <div className="flex justify-center px-6 pt-2"><Expl label="查看隐私说明">这里的打卡只属于你：存在这台设备里（导出备份时会带上），不上传、不自动写长期记忆。你可以只填学习、心得或任意自定义项目；默认让所有角色在正常私聊里看见，也可以随时关闭。</Expl></div>
      )}

      {/* ══ 设置弹窗（身高/目标/单位）══ */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-8 pgy-overlay" onClick={() => setShowSettings(false)}>
          <div className="relative w-full max-w-xs modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-4 space-y-3.5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-brown dark:text-[#f2ead9] font-medium">每日打卡设置</span>
              <button onClick={() => setShowSettings(false)} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70" aria-label="关闭每日打卡设置"><X size={18} /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-[10px] text-brown-light/50 font-serif">目标体重（{uLabel}，清空=不设目标）</span>
              <input inputMode="decimal" value={data.goalKg != null ? String(toDisp(data.goalKg)) : ''}
                onChange={(e) => { const v = parseFloat(e.target.value); persist({ ...data, goalKg: isFinite(v) && v > 0 ? Math.round(fromDisp(v) * 10) / 10 : null }); }}
                className="w-full bg-white/55 dark:bg-white/10 border border-cream-dark/40 dark:border-accent/15 rounded-xl px-3 py-2 text-[13px] text-brown dark:text-[#f2ead9] outline-none focus:border-accent/50" />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-brown-light/50 font-serif">身高（cm，用来算 BMI；只给已授权角色）</span>
              <input inputMode="numeric" value={data.heightCm != null ? String(data.heightCm) : ''}
                onChange={(e) => { const v = parseFloat(e.target.value); persist({ ...data, heightCm: isFinite(v) && v >= 80 && v <= 250 ? v : null }); }}
                className="w-full bg-white/55 dark:bg-white/10 border border-cream-dark/40 dark:border-accent/15 rounded-xl px-3 py-2 text-[13px] text-brown dark:text-[#f2ead9] outline-none focus:border-accent/50" />
            </label>
            <div className="space-y-1">
              <span className="text-[10px] text-brown-light/50 font-serif">显示单位（存储始终是公斤，切换只改显示）</span>
              <div className="flex gap-1.5">
                {(['kg', 'jin'] as const).map((u2) => (
                  <button key={u2} onClick={() => persist({ ...data, unit: u2 })}
                    className={`flex-1 py-1.5 rounded-xl text-[12px] transition-all ${unit === u2 ? 'bg-accent/15 text-accent border border-accent/30' : 'text-brown-light/45 border border-brown-light/15'}`}>
                    {u2 === 'kg' ? '公斤 kg' : '斤'}
                  </button>
                ))}
              </div>
            </div>
            {data.customItems.some((item) => !item.active) && (
              <div className="space-y-1.5">
                <span className="text-[10px] text-brown-light/50 font-serif">已收起项目（历史仍保留）</span>
                <div className="flex flex-wrap gap-1.5">
                  {data.customItems.filter((item) => !item.active).map((item) => (
                    <button key={item.id} type="button" onClick={() => setCustomItemActive(item, true)} className="rounded-full border border-accent/20 px-2.5 py-1 text-[9.5px] text-accent">恢复 {item.label}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="pt-0.5"><Expl text="所有数据只存本机（含备份导出）。全角色可见只把已填内容放进原有动态尾，不复制长期记忆、不改变模型通道；关掉后立即停止向所有角色提供。" /></div>
          </div>
        </div>
      )}
    </div>
  );
}
