import { useState, useEffect, useRef } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { Sun, RefreshCw, Plus, X, Compass, Ghost, Puzzle, Users, Music, BookOpenCheck, BookOpen, BookLock, Waves, Sparkles, Smile, Moon, HeartHandshake, Calendar, PiggyBank, ListTodo, Image, Clock, ArrowLeft, Loader2 } from 'lucide-react';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { memInsert } from '../utils/memoryService';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { Expl } from '../components/Expl';
import { DailyMealHabitMatrix } from '../components/DailyMealHabitMatrix';
import { resolveRoleCreativeConn } from '../utils/summaryGen';
import { useAppStore } from '../stores/appStore';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';

// ── 每日规划 · 许愿池（2026-07-12 用户新需求）──
// 角色知道这个小世界里有什么可做的（下面这份清单同时写进了生成提示），自己规划今天想干嘛。
// 数据存 companion_memory category='companion_daily_plan'（不建新表，走 memInsert 单一入口带去重）。
// 用户也可以手动往里投一条愿望（source_id='manual'）。
// 2026-07-12 排版重做：编辑感配方（大字hero+全页唯一焦点卡+日程合并成一条时间线去盒子），
// 功能与旧版完全一致，只动排版——别在改功能时顺手把这版式退回小卡片堆。

const FEATURE_CATALOG: Array<{ icon: any; name: string; desc: string }> = [
  { icon: Compass, name: '漫游', desc: '自己出门逛逛，带回见闻' },
  { icon: Ghost, name: '宠物小屋', desc: '家里的小幽灵，可以带它旅行' },
  { icon: Puzzle, name: '小游戏', desc: '文字冒险、跑团这些' },
  { icon: Users, name: '机器人论坛', desc: '和别的伙伴发帖聊天' },
  { icon: Music, name: '点歌', desc: '想听什么点什么' },
  { icon: BookOpenCheck, name: '共读', desc: '一起读一本书' },
  { icon: BookOpen, name: '日记', desc: '今天的事写下来' },
  { icon: BookLock, name: '带锁日记', desc: '只给自己看的' },
  { icon: Waves, name: '漂流瓶', desc: '写给某个时刻的话' },
  { icon: Sparkles, name: '碎碎念', desc: '随口一句悄悄话' },
  { icon: Smile, name: '心情日历', desc: '今天心情什么颜色' },
  { icon: Moon, name: '梦境记录', desc: '记下刚做的梦' },
  { icon: HeartHandshake, name: '牵挂', desc: '惦记着的事' },
  { icon: Calendar, name: '纪念日', desc: '期待的日子' },
  { icon: PiggyBank, name: '零花钱·心愿单', desc: '攒钱许愿' },
  { icon: ListTodo, name: '待办', desc: '安排要做的事' },
  { icon: Image, name: '画明信片', desc: '把此刻画下来' },
];

interface MemoryRow { id: number; category: string; content: string; created_at: string; source_id?: string | null; }
interface SchedTask { id: string; aiId: string; date: string; time: string; text: string; status: 'pending' | 'running' | 'done' | 'missed'; }

// 从规划正文里解析"带时间的行"：时间写在行首或句中都认（「15:00 去漫游」「想在15点去漫游」都行）。
// 解析只是初筛，最终排不排由你点"同意"决定，所以宁可多认一点。
function parseTimedItems(content: string): Array<{ time: string; text: string }> {
  const out: Array<{ time: string; text: string }> = [];
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/(\d{1,2})\s*[:：]\s*([0-5]\d)/) || line.match(/(\d{1,2})\s*点\s*(半|[0-5]\d分?)?/);
    if (!m) continue;
    const hh = parseInt(m[1]);
    if (hh > 23) continue;
    const mm = m[2] === '半' ? 30 : m[2] ? parseInt(m[2]) : 0;
    if (isNaN(mm) || mm > 59) continue;
    // 文本＝整行去掉行首序号/圆点；时间刚好在行首就把它剥掉不重复显示
    let text = line.replace(/^[-·•～~\s]*(\d+[.、)）]\s*)?/, '').trim();
    if (text.startsWith(m[0])) text = text.slice(m[0].length).replace(/^[，,、.·\s-—~～]+/, '').trim();
    if (!text) continue;
    out.push({ time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, text: text.slice(0, 120) });
    if (out.length >= 8) break;
  }
  return out;
}
const STATUS_LABEL: Record<SchedTask['status'], string> = { pending: '等着到点', running: '正在做', done: '做完了', missed: '错过了' };

export function DailyPlanPage() {
  const [items, setItems] = useState<MemoryRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [addText, setAddText] = useState('');
  const [addErr, setAddErr] = useState('');
  const [adding, setAdding] = useState(false); // 九九三批：异步写库加载态
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const { viewAiId } = useRoleView('dailyplan');
  const effAiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId;
  const role = roles.find((r) => r.id === effAiId);
  const roleName = role?.name || 'TA';
  const hadCache = useRef<string | null>(null);
  const cacheKey = `dailyplan-${effAiId}`;
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const roleScopeRef = useRef(effAiId);
  roleScopeRef.current = effAiId;
  const schedLoadSeq = useRef(0);
  const autoPlanLoadSeq = useRef(0);

  const load = async () => {
    const key = cacheKey;
    const { data } = await supabase
      .from('companion_memory').select('id, category, content, created_at, source_id')
      .eq('ai_id', effAiId).eq('category', 'companion_daily_plan').eq('archived', false)
      .order('created_at', { ascending: false }).limit(30);
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setItems(data);
    }
  };

  useEffect(() => {
    const cached = getCache<MemoryRow[]>(cacheKey);
    if (cached && cached.length > 0 && hadCache.current !== cacheKey) {
      setItems(cached); hadCache.current = cacheKey;
    } else {
      hadCache.current = null;
      setItems([]); // 九三三批·换角色串台修：没缓存先清屏再拉，不挂上一位的规划
      load();
    }
  }, [cacheKey]);

  const handleRefresh = async () => { setRefreshing(true); hadCache.current = null; await load(); setRefreshing(false); };
  const formatDate = (iso: string) => { const d = bjShift(Date.parse(iso)); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; }; // 二九三〇批：北京钟
  // 八三一批：「今天」改台北日历日（服务端 autoDayPlan/dayplan 全是台北口径）。原设备本地日：
  // 手机不在 UTC+8 时，今晨的自动规划会被归进「往日」、timedItems 落空、「同意排上日程」点不了。
  const taipeiDay = (ms = Date.now()) => new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const isToday = (iso: string) => taipeiDay(new Date(iso).getTime()) === taipeiDay();

  const manualAdd = async () => {
    const c = addText.trim(); if (!c || adding) return;
    setAddErr('');
    setAdding(true); // 九九三批：写库期间转圈+防双击
    try {
      // 三八三批：只在真写成功时才清空+关面板+刷新。写失败时 memInsert 已自动把这条落进补写箱稍后补上，
      // 这里保留输入、不关面板，用户能看出"还没成"，不会误以为存丢了再重写（旧版失败也清空=假成功）。
      const ok = await memInsert(effAiId, [{ ai_id: effAiId, category: 'companion_daily_plan', content: c.slice(0, 800), importance: 2, archived: false, source_id: 'manual' }]);
      // 九三三批·失败不再无声：如实说明已进补写箱会自动补，别重发造成重复
      if (!ok) { setAddErr('这次没写上，已放进补写箱稍后自动补——不用重发，你输入的先留在这'); return; }
      setAddText(''); setShowAdd(false); await handleRefresh();
    } finally { setAdding(false); }
  };

  const todayItems = items.filter((i) => isToday(i.created_at));
  const pastItems = items.filter((i) => !isToday(i.created_at));

  // ── 到点自动去做（2026-07-12）：解析今天规划里的带时间行 → 你点"同意"才排上日程（一键部署）──
  const timedItems = todayItems.flatMap((i) => parseTimedItems(i.content));
  const [schedTasks, setSchedTasks] = useState<SchedTask[]>([]);
  const [schedMsg, setSchedMsg] = useState('');
  const loadSched = async () => {
    const roleId = effAiId;
    const seq = ++schedLoadSeq.current;
    try {
      const r = await fetch(`/api/dayplan/tasks?aiId=${encodeURIComponent(roleId)}`);
      const d = await r.json();
      if (seq !== schedLoadSeq.current || roleScopeRef.current !== roleId) return;
      setSchedTasks(Array.isArray(d?.tasks) ? d.tasks : []);
    } catch { /* 服务器没醒就算了 */ }
  };
  useEffect(() => {
    // 六四二〇批：日程不沿用上一位角色的画面，旧请求回来也不得覆盖当前角色。
    setSchedTasks([]); setSchedMsg('');
    void loadSched();
  }, [effAiId]);
  const [manualTime, setManualTime] = useState('');
  const [manualText, setManualText] = useState('');
  const approveSchedule = async (items?: Array<{ time: string; text: string }>) => {
    const list = items || timedItems;
    if (!list.length) return;
    const roleId = effAiId;
    const conn = resolveRoleCreativeConn(roleId);
    if (!conn) { setSchedMsg('先给这个角色配好自己的通道'); setTimeout(() => { if (roleScopeRef.current === roleId) setSchedMsg(''); }, 4000); return; }
    const app = useAppStore.getState();
    const r = app.roles.find((x) => x.id === roleId);
    const isUrl = (s?: string) => !!s && /^https?:\/\//.test(s);
    try {
      const resp = await fetch('/api/dayplan/schedule', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiId: roleId, items: list,
          baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model,
          roleName: r?.name || '', systemPrompt: r ? buildRoleIdentityForFeature(r, app.userProfile, 4000) : '',
          barkKey: (app as any).barkKey || '', iconUrl: [r?.avatarUrl, r?.avatar, app.avatar?.assistant].find(isUrl) || '',
        }),
      });
      const d = await resp.json();
      if (roleScopeRef.current !== roleId) return;
      if (d?.ok) { setSchedMsg(`已排上 ${d.scheduled} 件，到点TA自己去做`); void loadSched(); }
      else setSchedMsg(d?.error || '没排上');
    } catch {
      if (roleScopeRef.current === roleId) setSchedMsg('服务器没接到，稍后再试');
    }
    setTimeout(() => { if (roleScopeRef.current === roleId) setSchedMsg(''); }, 5000);
  };
  const cancelTask = async (id: string) => {
    const roleId = effAiId;
    try {
      await fetch(`/api/dayplan/task/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (roleScopeRef.current === roleId) void loadSched();
    } catch { /* 下次 */ }
  };

  // ── 自动档（一七八批·用户点名）：开=每天早上(8点后)TA自动生成今日规划，带时间的行免点头直接排上日程，
  // 到点TA真去做（服务端 autoDayPlan.ts，App关着也照跑）。配置走既有 /api/app-kv（与主题方案云副本
  // 同一把钥匙 localStorage 'peek-key'），凭据=该角色自己的通道。──
  const peekQ = () => { const k = (localStorage.getItem('peek-key') || '').trim(); return k ? `key=${encodeURIComponent(k)}` : ''; };
  const [autoPlan, setAutoPlan] = useState<{ enabled: boolean; hour?: number } | null>(null);
  const [autoMsg, setAutoMsg] = useState('');
  useEffect(() => {
    const roleId = effAiId;
    const seq = ++autoPlanLoadSeq.current;
    const apply = (value: { enabled: boolean; hour?: number }) => {
      if (seq === autoPlanLoadSeq.current && roleScopeRef.current === roleId) setAutoPlan(value);
    };
    setAutoPlan(null); setAutoMsg('');
    const q = peekQ();
    if (!q) { apply({ enabled: false, hour: 8 }); return; } // 没配密钥也显示行，点开关时给提示
    fetch(`/api/app-kv?${q}&k=auto-dayplan`)
      .then((r) => r.json())
      .then((d) => apply((d?.value?.[roleId] && { enabled: !!d.value[roleId].enabled, hour: d.value[roleId].hour ?? 8 }) || { enabled: false, hour: 8 }))
      .catch(() => apply({ enabled: false, hour: 8 }));
  }, [effAiId]);
  const toggleAutoPlan = async () => {
    if (!autoPlan) return;
    const roleId = effAiId;
    const q = peekQ();
    if (!q) { setAutoMsg('要先配好云端密钥（设置→查岗/备份那把 peek 密钥），服务器才认'); setTimeout(() => { if (roleScopeRef.current === roleId) setAutoMsg(''); }, 5000); return; }
    const next = !autoPlan.enabled;
    let cfg: any = { enabled: next, hour: autoPlan.hour ?? 8 };
    if (next) {
      const conn = resolveRoleCreativeConn(roleId);
      if (!conn) { setAutoMsg('先给这个角色配好自己的通道'); setTimeout(() => { if (roleScopeRef.current === roleId) setAutoMsg(''); }, 4000); return; }
      const app = useAppStore.getState();
      const r = app.roles.find((x) => x.id === roleId);
      const isUrl = (s?: string) => !!s && /^https?:\/\//.test(s);
      cfg = {
        ...cfg, baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model,
        roleName: r?.name || '', systemPrompt: r ? buildRoleIdentityForFeature(r, app.userProfile, 4000) : '',
        barkKey: (app as any).barkKey || '', iconUrl: [r?.avatarUrl, r?.avatar, app.avatar?.assistant].find(isUrl) || '',
      };
    }
    try {
      const cur = await (await fetch(`/api/app-kv?${q}&k=auto-dayplan`)).json();
      const all = (cur?.value && typeof cur.value === 'object') ? cur.value : {};
      all[roleId] = { ...(all[roleId] || {}), ...cfg };
      const d = await (await fetch(`/api/app-kv?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: 'auto-dayplan', value: all }) })).json();
      if (roleScopeRef.current !== roleId) return;
      if (d?.ok) setAutoPlan({ enabled: next, hour: cfg.hour });
      else { setAutoMsg(d?.error || '没成功'); setTimeout(() => { if (roleScopeRef.current === roleId) setAutoMsg(''); }, 4000); }
    } catch {
      if (roleScopeRef.current === roleId) {
        setAutoMsg('服务器没接到，稍后再试');
        setTimeout(() => { if (roleScopeRef.current === roleId) setAutoMsg(''); }, 4000);
      }
    }
  };

  const bnow = bjShift();
  const dateLabel = `${bnow.getUTCMonth() + 1}月${bnow.getUTCDate()}日 · ${['周日', '周一', '周二', '周三', '周四', '周五', '周六'][bnow.getUTCDay()]}`;
  const statusDot: Record<SchedTask['status'], string> = { pending: 'bg-brown-light/35', running: 'bg-accent', done: 'bg-sage', missed: 'bg-rose-warm/60' };

  return (
    <div className="h-full overflow-y-auto geo-pattern v4-page-bg">
      <div className="px-5 pt-2 pb-28 space-y-5 relative z-[1]">

        {/* ── Hero：眉标(日期) + 大字标题 + 手写副标（无盒子），动作按钮收右上 ── */}
        <div className="relative pt-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 mb-1">
              {/* 九九〇批：补返回键（机社交同款位置——眉标行左端），本页原来只能靠底栏逃生 */}
              <button onClick={() => useAppStore.getState().goBack()} className="p-1.5 -ml-2 -my-1 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all shrink-0" title="返回">
                <ArrowLeft size={18} />
              </button>
              <span className="h-[0.5px] w-5 bg-gradient-to-r from-transparent to-brown-light/30 shrink-0" />
              {/* 一一四〇批：中英对调——英文眉在上、中文大标题在下（全站刊头规范），日期并进眉行 */}
              <span className="text-[10px] text-brown-light/50 tracking-[0.24em] uppercase font-display whitespace-nowrap">Day Plan · {dateLabel}</span>
            </div>
            <h1 className="font-display text-[2.4rem] font-normal hero-title tracking-[0.04em] leading-none flex items-center gap-2.5">
              <Sun size={20} className="text-brown-light/45" strokeWidth={1.3} />
              每日规划
            </h1>
            <p className="font-serif text-[12px] text-brown-light/45 mt-1.5 tracking-wide">{roleName} 给自己的一天，随TA的心意排</p>
          </div>
          <div className="flex items-center gap-1 shrink-0 mt-1 flex-wrap justify-end max-w-[52%]">
            <RoleViewPicker pageKey="dailyplan" />
            <GenerateOnceButton moduleKey="dailyplan" aiId={effAiId} onDone={handleRefresh} title={`让 ${roleName} 规划今天`} />
            <button onClick={handleRefresh} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button onClick={() => setShowAdd((v) => !v)} className="p-2 rounded-xl shadow-sm transition-all bg-accent text-cream hover:brightness-105 dark:bg-[#1c1a17]/65 dark:text-brown-light/40 dark:hover:text-accent" title="投一条愿望">
              {showAdd ? <X size={16} /> : <Plus size={16} />}
            </button>
          </div>
        </div>

        {/* 投愿望：手记式下划线输入（去盒子） */}
        {showAdd && (
          <div className="space-y-2.5 px-0.5">
            <textarea value={addText} onChange={(e) => setAddText(e.target.value)} placeholder="往许愿池里投一条愿望，或替TA记一件今天想做的事…" rows={3}
              className="w-full bg-transparent dark:bg-transparent rounded-none border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-2 font-serif text-[13.5px] leading-relaxed text-brown focus:outline-none focus:border-accent/50 resize-none" />
            {addErr && <div className="text-[11px] text-rose-warm/85 font-serif">{addErr}</div>}
            <div className="flex justify-end">
              <button onClick={manualAdd} disabled={adding} className="px-4 py-1.5 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[11px] tracking-[0.15em] hover:bg-accent/10 active:scale-95 transition-all disabled:opacity-40 flex items-center gap-1.5">{adding && <Loader2 size={11} className="animate-spin" />} 投进去</button>
            </div>
          </div>
        )}

        {/* 自动档（一七八批）：脚注式一行开关，同自动日记的样式 */}
        {autoPlan && (
          <button onClick={toggleAutoPlan} className="w-full flex items-center gap-2.5 text-left active:scale-[0.995] transition-transform px-0.5">
            <Sun size={12} className="text-accent/55 shrink-0" strokeWidth={1.6} />
            <span className="font-serif text-[11.5px] text-brown-light/50 truncate">
              {autoPlan.enabled
                ? `自动档：开着——每天早上${autoPlan.hour ?? 8}点后TA自己规划今天，带时间的事直接排上日程、到点去做`
                : '自动档：关着——点这里开启，每天早上TA自动规划今天并到点去做'}
            </span>
            <span className="flex-1 h-px bg-gradient-to-r from-brown-light/15 to-transparent" />
            <span className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${autoPlan.enabled ? 'bg-accent/70' : 'bg-brown-light/25'}`}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${autoPlan.enabled ? 'left-[18px]' : 'left-0.5'}`} />
            </span>
          </button>
        )}
        {autoMsg && <div className="text-[11px] text-rose-warm/80 px-1">{autoMsg}</div>}

        {/* ── 我的每日打卡与早中晚餐记录矩阵表（打没打卡角色都实时知晓） ── */}
        <DailyMealHabitMatrix aiId={effAiId} roleName={roleName} />

        {/* ── 全页唯一的焦点卡：今天的规划 ── */}
        {todayItems.length === 0 ? (
          <div className="relative overflow-hidden bg-gradient-to-br from-cream/85 via-white/70 to-cream/55 dark:from-[#221e18]/85 dark:via-[#1c1917]/70 dark:to-[#221e18]/55 backdrop-blur-md border border-cream-dark/30 dark:border-accent/12 shadow-[0_10px_34px_-14px_rgba(120,90,60,0.32)] px-5 py-10 text-center">
            <Sun size={22} className="mx-auto text-accent/45 mb-3" strokeWidth={1.3} />
            <p className="font-serif text-[13px] text-brown-light/50">今天还没有规划，点 ✦ 让 {roleName} 想想今天想干嘛</p>
          </div>
        ) : (
          todayItems.map((item) => (
            <div key={item.id} className="relative overflow-hidden bg-gradient-to-br from-cream/85 via-white/70 to-cream/55 dark:from-[#221e18]/85 dark:via-[#1c1917]/70 dark:to-[#221e18]/55 backdrop-blur-md border border-cream-dark/30 dark:border-accent/12 shadow-[0_10px_34px_-14px_rgba(120,90,60,0.32)] px-5 py-4 pl-6">
              <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-accent/55 via-accent/25 to-transparent" />
              <Sun size={52} className="absolute -bottom-4 -right-4 text-accent/8 pointer-events-none" />
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-[10px] text-accent/70 tracking-[0.24em] uppercase font-display">today{item.source_id === 'manual' && ' · 你投的'}</span>
                <span className="text-[10px] text-brown-light/35 font-display" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatDate(item.created_at)}</span>
              </div>
              <p className="font-serif text-[13.5px] text-brown leading-[1.9] tracking-wide whitespace-pre-wrap relative z-10">{item.content}</p>
            </div>
          ))
        )}

        {/* ── 今日日程：一条时间线（去盒子）——待同意的 + 已排上的 + 手动排一件，全在这一节 ── */}
        {(timedItems.length > 0 || schedTasks.length > 0 || todayItems.length > 0) && (
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <span className="flex items-center gap-1.5 text-[10px] text-brown-light/50 tracking-[0.24em] uppercase font-display shrink-0"><Clock size={11} className="text-accent/50" /> 今日日程</span>
              <span className="flex-1 h-px bg-gradient-to-r from-brown-light/20 to-transparent" />
            </div>
            <div className="relative pl-1 space-y-0">
              {/* 竖向细轨：所有日程行共用 */}
              {(timedItems.length > 0 || schedTasks.length > 0) && (
                <span className="absolute left-[3.55rem] top-1 bottom-1 w-px bg-gradient-to-b from-brown-light/20 via-brown-light/12 to-transparent pointer-events-none" />
              )}

              {/* 已排上的（实心点，颜色=状态） */}
              {schedTasks.map((t) => (
                <div key={t.id} className="relative flex items-center gap-3 py-[7px]">
                  <span className="w-[2.9rem] text-right font-display text-[12px] text-brown/75 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{t.time}</span>
                  <span className={`w-[7px] h-[7px] rounded-full shrink-0 relative z-[1] ${statusDot[t.status]} ${t.status === 'running' ? 'animate-pulse' : ''}`} />
                  <span className={`flex-1 font-serif text-[13px] truncate ${t.status === 'done' ? 'text-brown-light/45' : 'text-brown/90'}`}>{t.text}</span>
                  <span className={`text-[10px] font-serif shrink-0 ${t.status === 'done' ? 'text-sage' : t.status === 'missed' ? 'text-rose-warm/70' : t.status === 'running' ? 'text-accent' : 'text-brown-light/40'}`}>{STATUS_LABEL[t.status]}{t.date !== taipeiDay() ? ` · ${t.date.slice(5)}` : ''}</span>
                  {t.status === 'pending' && (
                    <button onClick={() => cancelTask(t.id)} className="p-2.5 -m-2 text-brown-light/30 hover:text-rose-warm active:scale-95 transition-all shrink-0" title="取消这件"><X size={12} /></button>
                  )}
                </div>
              ))}

              {/* TA想安排还没点头的（空心点） */}
              {timedItems.map((t, i) => (
                <div key={`p${i}`} className="relative flex items-center gap-3 py-[7px]">
                  <span className="w-[2.9rem] text-right font-display text-[12px] text-brown-light/55 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{t.time}</span>
                  <span className="w-[7px] h-[7px] rounded-full border border-accent/55 bg-transparent shrink-0 relative z-[1]" />
                  <span className="flex-1 font-serif text-[13px] text-brown/80 truncate">{t.text}</span>
                  <span className="text-[10px] font-serif text-accent/60 shrink-0">待你点头</span>
                </div>
              ))}
              {timedItems.length > 0 && (
                <div className="flex justify-end pt-2">
                  <button onClick={() => approveSchedule()} className="px-4 py-1.5 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[11px] tracking-[0.15em] hover:bg-accent/10 active:scale-95 transition-all">
                    同意 · 排上日程
                  </button>
                </div>
              )}

              {/* 手动排一件：内联下划线输入，不再是一整张卡 */}
              <div className="flex items-center gap-2.5 pt-3">
                <input type="time" value={manualTime} onChange={(e) => setManualTime(e.target.value)}
                  className="bg-transparent border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-1.5 font-display text-[12.5px] text-brown focus:outline-none focus:border-accent/50 shrink-0 w-[5.2rem]" style={{ fontVariantNumeric: 'tabular-nums' }} />
                <input value={manualText} onChange={(e) => setManualText(e.target.value)} placeholder="到点让TA做件什么…"
                  className="flex-1 min-w-0 bg-transparent border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-1.5 font-serif text-[13px] text-brown focus:outline-none focus:border-accent/50" />
                <button
                  onClick={() => { if (manualTime && manualText.trim()) { approveSchedule([{ time: manualTime, text: manualText.trim() }]); setManualText(''); } }}
                  disabled={!manualTime || !manualText.trim()}
                  className="px-3.5 py-1.5 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[11px] tracking-[0.12em] hover:bg-accent/10 active:scale-95 transition-all disabled:opacity-35 shrink-0"
                >排</button>
              </div>
              {schedMsg && <div className="text-[11px] font-serif text-accent/80 text-center pt-2">{schedMsg}</div>}
              <div className="pt-2"><Expl text="TA的规划里写了「15:00 去漫游」这种带时间的行会自动出现在上面等你点头；到点TA自由发挥，也可能改主意。" /></div>
            </div>
          </div>
        )}

        {/* TA知道自己能做什么：脚注式一行，点开才铺清单（同一份清单写进了生成提示） */}
        <div>
          <button onClick={() => setShowCatalog((v) => !v)} className="w-full flex items-center gap-2.5 text-left active:scale-[0.995] transition-transform">
            <Compass size={12} className="text-accent/45 shrink-0" strokeWidth={1.6} />
            <span className="font-serif text-[11.5px] text-brown-light/50">{roleName} 知道这个小世界里有 {FEATURE_CATALOG.length} 件可做的事，都在TA的规划视野里</span>
            <span className="flex-1 h-px bg-gradient-to-r from-brown-light/15 to-transparent" />
            <span className="text-brown-light/35 text-[10px] shrink-0 font-display tracking-[0.15em]">{showCatalog ? '收起' : '展开'}</span>
          </button>
          {showCatalog && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 mt-3 pl-1">
              {FEATURE_CATALOG.map((f) => (
                <div key={f.name} className="flex items-center gap-2 min-w-0">
                  <f.icon size={13} className="text-accent/45 shrink-0" strokeWidth={1.6} />
                  <span className="text-[11.5px] text-brown shrink-0">{f.name}</span>
                  <span className="text-[9.5px] text-brown-light/35 truncate">{f.desc}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── 往日的规划与愿望：分节线 + 无盒子条目 ── */}
        {pastItems.length > 0 && (
          <div>
            <div className="flex items-center gap-2.5 mb-3 pt-1">
              <span className="text-[9px] text-brown-light/40 tracking-[0.3em] uppercase font-display shrink-0">wishing well · 往日</span>
              <span className="flex-1 h-px bg-gradient-to-r from-brown-light/20 to-transparent" />
            </div>
            <div className="space-y-4">
              {pastItems.map((item) => (
                <div key={item.id} className="relative pl-4">
                  <span className="absolute left-0 top-[5px] bottom-[3px] w-px bg-gradient-to-b from-brown-light/30 to-transparent" />
                  <div className="text-[10px] text-brown-light/40 font-display mb-1" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatDate(item.created_at)}{item.source_id === 'manual' && ' · 你投的'}</div>
                  <p className="font-serif text-[12.5px] text-brown/80 leading-[1.85] tracking-wide whitespace-pre-wrap">{item.content}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
