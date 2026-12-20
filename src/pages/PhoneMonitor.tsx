import { useState, useEffect, useRef } from 'react';
import { bjShift, bjDayIndex } from '../utils/bjTime.ts';
import { RefreshCw, Camera, Copy } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { getCache, setCache } from '../utils/dataCache';
import { EditorialHeader } from '../components/EditorialHeader';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { ModuleSummary } from '../components/ModuleSummary';
import { SectionLabel } from '../components/SectionLabel';
import { EmptyState } from '../components/EmptyState';
import { useAppStore } from '../stores/appStore';
import { getPhonePlayStatus, stopPhonePlay, type PhonePlayStatus } from '../utils/phonePlay';
import { PeekSettings } from '../components/PeekSettings';
import { ScreenLockSettings } from '../components/ScreenLockSettings';
import { getAppAccessKey } from '../utils/appKey';
import { copyText } from '../utils/clipboard';

const APP_ICONS: Record<string, string> = {
  微信: '💬', QQ: '🐧', 抖音: 'Ⓓ', 小红书: '📕', 哔哩哔哩: '📺',
  淘宝: '🛍', 知乎: '💡', 微博: '📰', 网易云音乐: '🎵', Safari: '🌐',
  Chrome: '🌐', Instagram: 'IG', Twitter: '𝕏', YouTube: '▶',
  Telegram: '✈️', Discord: '🎮', 相机: '📷', 备忘录: '📝',
  设置: '⚙️', 电话: '📞', 短信: '💌', 地图: '🗺',
};

interface AppRecord {
  id: number;
  app_name: string;
  event_type: string;
  created_at: string;
  page_title?: string | null;
  activity_title?: string | null;
  screen_title?: string | null;
  screen_text?: string | null;
  url?: string | null;
}

// 五五八〇批：GenerateOnce「让TA看一眼」早已写入 companion_phone，本页此前只拿它喂摘要卡、不陈列。
// 只读已有行，零新调用零新表；空就不占版面。N16 点名的「TA不在场」体感差这一块。
interface PhoneGlance {
  id?: string;
  content: string;
  created_at: string;
}

export function PhoneMonitor() {
  const [records, setRecords] = useState<AppRecord[]>(() => getCache<AppRecord[]>('phone-records') ?? []);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [phonePlayStatus, setPhonePlayStatus] = useState<PhonePlayStatus | null>(null);
  const [stoppingSessionId, setStoppingSessionId] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const [glances, setGlances] = useState<PhoneGlance[]>([]);
  const initialCacheChecked = useRef(false);
  const { viewAiId } = useRoleView('phone');
  const { currentAiId, roles } = useAppStore();
  const effAiId = viewAiId && viewAiId !== '__all__' ? viewAiId : currentAiId;
  const roleName = roles.find((r) => r.id === effAiId)?.name || 'TA';
  const appAccessKey = getAppAccessKey();
  const uploadEndpoint = appAccessKey
    ? `${window.location.origin}/api/phone-usage/upload?key=${encodeURIComponent(appAccessKey)}`
    : '';

  const copyUploadEndpoint = async () => {
    if (!uploadEndpoint) return;
    const ok = await copyText(uploadEndpoint);
    setCopyNotice(ok ? '已复制完整地址' : '复制失败，请稍后再试');
    window.setTimeout(() => setCopyNotice(''), 1800);
  };

  const load = async () => {
    setLoading(true);
    // 保留最近~2000条：超过3000才修剪，删掉第2000条更早的旧记录，防止设备遥测几天就堆到几万条。
    // app_usage 是设备级自动采集(非用户手写内容)，删旧无损；"最常用"看的就是近期。
    try {
      const { count } = await supabase.from('app_usage').select('id', { count: 'exact', head: true });
      if ((count || 0) > 3000) {
        const { data: cutoff } = await supabase.from('app_usage').select('created_at').order('created_at', { ascending: false }).range(2000, 2000);
        if (cutoff?.[0]) await supabase.from('app_usage').delete().lt('created_at', (cutoff[0] as any).created_at);
      }
    } catch { /* 修剪失败不影响查看 */ }
    const { data } = await supabase
      .from('app_usage')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30);
    if (data) {
      setRecords(data);
      setCache('phone-records', data);
    }
    setLoading(false);
  };

  // 只读 companion_phone：失败当没有，绝不挡 usage 时间线；键带 aiId，切角色不串台。
  const loadGlances = async (aiId: string) => {
    if (!aiId) { setGlances([]); return; }
    const cached = getCache<PhoneGlance[]>(`phone-glances-${aiId}`);
    if (cached?.length) setGlances(cached);
    try {
      const { data } = await supabase
        .from('companion_memory')
        .select('id,content,created_at')
        .eq('ai_id', aiId)
        .eq('archived', false)
        .eq('category', 'companion_phone')
        .order('created_at', { ascending: false })
        .limit(3);
      const rows = ((data || []) as PhoneGlance[]).filter((g) => String(g.content || '').trim());
      setGlances(rows);
      setCache(`phone-glances-${aiId}`, rows);
    } catch { /* 读失败保留缓存或空列表 */ }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    const [, play] = await Promise.all([load(), getPhonePlayStatus(true)]);
    setPhonePlayStatus(play);
    await loadGlances(effAiId);
    setRefreshing(false);
  };

  useEffect(() => {
    void getPhonePlayStatus(true).then(setPhonePlayStatus);
    if (!initialCacheChecked.current) {
      initialCacheChecked.current = true;
      const cached = getCache<AppRecord[]>('phone-records');
      if (cached) return;
    }
    load();
  }, []);

  useEffect(() => {
    void loadGlances(effAiId);
  }, [effAiId]);

  const formatTime = (iso: string) => {
    const d = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin}分钟前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}小时前`;
    const b = bjShift(d.getTime()); // 二九三〇批：绝对时刻落北京钟
    return `${b.getUTCMonth() + 1}/${b.getUTCDate()} ${String(b.getUTCHours()).padStart(2, '0')}:${String(b.getUTCMinutes()).padStart(2, '0')}`;
  };

  // 时间线用：一天内只标 HH:MM，日期交给分组眉标（纯展示派生）
  const clockTime = (iso: string) => {
    const d = bjShift(Date.parse(iso)); // 二九三〇批：北京钟
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };
  const dayLabel = (iso: string) => {
    // 二九三〇批：Today/Yesterday 的日界=北京午夜
    const di = bjDayIndex(Date.parse(iso));
    const today = bjDayIndex();
    if (di >= today) return 'Today';
    if (di === today - 1) return 'Yesterday';
    const d = bjShift(Date.parse(iso));
    return `${d.getUTCMonth() + 1} / ${d.getUTCDate()}`;
  };
  const pageDetail = (r: AppRecord) => {
    const raw = r.page_title || r.activity_title || r.screen_title || r.screen_text || r.url || '';
    return String(raw).replace(/\s+/g, ' ').trim().slice(0, 80);
  };

  // 免 token 本地统计：最近这些记录里出现最多的 App（纯展示，随记录派生）
  const appCounts = records.reduce((acc, r) => { acc[r.app_name] = (acc[r.app_name] || 0) + 1; return acc; }, {} as Record<string, number>);
  const topApps = Object.entries(appCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const distinctApps = Object.keys(appCounts).length;
  // 目录式排行的占比（占最近记录总数），加上剩余「其他」段一起拼一根细条
  const topPcts = topApps.map(([, cnt]) => Math.round((cnt / Math.max(records.length, 1)) * 100));
  const restPct = Math.max(0, 100 - topPcts.reduce((s, p) => s + p, 0));
  const SEG_COLORS = ['bg-accent/75', 'bg-brown-light/50', 'bg-brown-light/30', 'bg-brown-light/20'];

  const latest = records[0];
  const latestAgeMinutes = latest ? Math.max(0, Math.round((Date.now() - new Date(latest.created_at).getTime()) / 60000)) : null;
  const feedStale = latestAgeMinutes != null && latestAgeMinutes > 30;

  // 五二六〇批：连续游玩会话可见化——status 早就带回 sessions 数组，此页此前一行未渲染，
  // 用户在「看手机」页反而看不到TA是不是正在玩。只列活着的（active/deciding/paused），停掉的不占版面。
  const liveSessions = (phonePlayStatus?.sessions || [])
    .filter((s) => s.status === 'active' || s.status === 'deciding' || s.status === 'paused')
    .slice(0, 6);
  const sessionAge = (createdAt: number) => {
    const min = Math.max(1, Math.round((Date.now() - createdAt) / 60000));
    if (min < 60) return `${min}分钟`;
    return `${Math.floor(min / 60)}小时${min % 60 ? `${min % 60}分` : ''}`;
  };
  // 逐会话停止：复用聊天叫停的同一个 HTTP 幂等口（4600两种正当终止里的"用户叫停"，零新语义）；
  // 没在玩时按钮不出现，重复点无害。停完强刷状态，行随之消失。
  const stopSession = async (s: { id: string; aiId: string }) => {
    setStoppingSessionId(s.id);
    await stopPhonePlay(s.aiId, 'ta按下了手机停止键，我已经立即停下了');
    setPhonePlayStatus(await getPhonePlayStatus(true));
    setStoppingSessionId('');
  };

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Screen Time"
        title="看手机"
        icon={<Camera size={22} className="text-rust shrink-0" strokeWidth={1.8} />}
        subtitle={<>屏幕那端，{roleName}指尖最近停留的地方</>}
        focusValue={distinctApps}
        focusLabel="apps"
        controls={<>
          <RoleViewPicker pageKey="phone" />
          <GenerateOnceButton moduleKey="phone" aiId={effAiId} onDone={handleRefresh} title={`让 ${roleName} 看一眼`} />
          <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all" title="刷新"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
        </>}
      />

      <ModuleSummary
        module="phone"
        moduleName="看手机"
        aiId={effAiId}
        generatePrompt={`[指令-生成摘要]读取 app_usage 最近30条设备记录，以及 companion_memory(ai_id='${effAiId}', category='companion_phone', archived=false) 的手机观察。150字内概括最近手机使用节奏、常见App和${roleName}的观察倾向。stats统计最近14天记录数、常见App、打开/关闭分布。latest_items列出最近5条。UPSERT到module_summaries(ai_id='${effAiId}', module='phone')。`}
      />

      {latest && feedStale && (
        <div className="bar-frost rounded-2xl border border-amber-700/20 px-4 py-3 text-[11.5px] leading-[1.8] text-brown/75 dark:text-cream/75">
          <p>手机记录没有实时更新。最后一次上传是 {formatTime(latest.created_at)}；下面显示的是旧记录，不代表你现在正在使用这些 App。</p>
          <details className="mt-1.5">
            <summary className="cursor-pointer font-medium text-brown/85 dark:text-cream/85">恢复手机记录采集</summary>
            <div className="mt-1.5 space-y-1 text-[11px] leading-[1.75]">
              <p>旧采集在数据库锁库后失去匿名写权限。不要重新打开整库权限；把手机快捷指令/自动化的上传地址改成下面这个安全入口，继续使用“系统体检”里同一把接入密钥。</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 rounded-lg bg-white/30 dark:bg-black/10 px-2 py-1 break-all select-all">
                  {`${window.location.origin}/api/phone-usage/upload?key=${appAccessKey ? '••••••' : '未配置'}`}
                </code>
                <button
                  type="button"
                  disabled={!appAccessKey}
                  onClick={() => void copyUploadEndpoint()}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-white/45 dark:border-white/10 bg-white/25 dark:bg-black/10 px-2.5 py-1.5 text-[10.5px] text-brown/75 dark:text-cream/70 disabled:opacity-40"
                >
                  <Copy size={11} />{copyNotice || '复制完整地址'}
                </button>
              </div>
              {!appAccessKey && <p className="text-rust/75">这台设备还没保存接入密钥。先到“设置 → 系统体检”填好，再回来即可一键复制；不会复制无效占位符。</p>}
              <p>请求方式用 POST；JSON 或表单字段为 <code>app_name</code> 和 <code>event_type</code>（open/close）。收到下一条真记录后，本页与角色查手机会自动恢复。</p>
            </div>
          </details>
        </div>
      )}

      {/* ══ 屏幕最近一次亮起 —— 窥屏叙事的焦点位：最新那条记录做大（派生自 records[0]，纯展示）══ */}
      {latest && (
        /* 三四七〇批：frost-lite=壁纸态下给三段杂志式裸排版（最近亮起/出镜率/指尖时间线）垫磨砂承托卡；无壁纸零样式 */
        <section className="space-y-3 frost-lite">
          {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">屏幕最近一次亮起</span>}>Last Seen</SectionLabel>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-cream-dark/50 dark:bg-accent/10 border border-cream-dark/60 dark:border-accent/12 flex items-center justify-center text-[23px] shrink-0">
              {APP_ICONS[latest.app_name] || '📱'}
            </div>
            <div className="min-w-0">
              <div className="font-display text-[1.6rem] text-brown leading-none truncate">{latest.app_name}</div>
              <p className="font-serif text-[11.5px] text-brown-light/55 leading-[1.8] mt-1.5 truncate">
                {formatTime(latest.created_at)}，{roleName}
                {latest.event_type === 'open' ? '点开了它' : latest.event_type === 'close' ? '把它合上了' : '碰了碰它'}
              </p>
              {pageDetail(latest) && <p className="font-serif text-[10.5px] text-brown-light/40 leading-[1.6] mt-0.5 truncate">{pageDetail(latest)}</p>}
            </div>
          </div>
        </section>
      )}

      {/* ══ TA 看过一眼 —— 五五八〇批：陈列已有 companion_phone，空则整节隐身；Setup/窥屏卡位置一字不动 ══ */}
      {glances.length > 0 && (
        <section className="space-y-3 frost-lite">
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">{roleName}看过一眼</span>}>Glance</SectionLabel>
          <div className="space-y-3.5">
            {glances.map((g, i) => (
              <div key={g.id || `${g.created_at}-${i}`} className="space-y-1">
                <p className="font-serif text-[13.5px] text-brown/85 dark:text-cream/85 leading-[1.85]">{g.content}</p>
                <p className="font-mono text-[10px] text-brown-light/35" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatTime(g.created_at)}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ══ 最近常用 —— 免 token 本地统计，杂志目录式排行：序号+App名+点线引导+占比，右侧对齐次数 ══ */}
      {topApps.length > 0 && (
        <section className="space-y-3 frost-lite">
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">出镜率最高</span>}>Most Used</SectionLabel>
          <div className="space-y-2.5">
            {topApps.map(([name, cnt], i) => (
              <div key={name} className="flex items-center gap-2.5">
                <span className="font-display text-[1.05rem] leading-none text-brown-light/30 w-6 text-right shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{String(i + 1).padStart(2, '0')}</span>
                <span className="text-[15px] w-6 text-center shrink-0">{APP_ICONS[name] || '📱'}</span>
                <span className="font-serif text-[14px] text-brown shrink-0 max-w-[40%] truncate">{name}</span>
                <span className="flex-1 border-b border-dotted border-brown-light/25 dark:border-brown-light/20 mx-1 min-w-4" />
                <span className="font-display text-[13.5px] text-brown/75 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {topPcts[i]}<span className="text-[9px] text-brown-light/40 ml-px">%</span>
                </span>
                <span className="font-mono text-[9px] text-brown-light/35 w-7 text-right shrink-0">×{cnt}</span>
              </div>
            ))}
          </div>
          {/* 占比细条：一根 hairline 拼段，唯一金留给第一名 */}
          <div className="flex h-[3px] rounded-full overflow-hidden">
            {topPcts.map((p, i) => (
              <span key={topApps[i][0]} className={SEG_COLORS[i] || 'bg-brown-light/15'} style={{ width: `${p}%` }} />
            ))}
            {restPct > 0 && <span className="bg-brown-light/10 dark:bg-brown-light/[0.12]" style={{ width: `${restPct}%` }} />}
          </div>
        </section>
      )}

      {/* 动态流 —— User最近的操作 */}
      <section className="space-y-3 frost-lite">
        <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">指尖时间线</span>}>Recent</SectionLabel>

        {records.length === 0 && !loading ? (
          <EmptyState compact en="Screen Off" zh="屏幕还黑着，暂时没有动静" icon={<span className="text-[26px] opacity-70">📱</span>} />
        ) : (
          <div className="relative pl-5">
            {/* 悬挂主线 */}
            <span className="absolute left-[3px] top-2 bottom-2 w-px bg-brown-light/15 dark:bg-brown-light/[0.12]" aria-hidden />
            {records.map((r, idx) => {
              const opened = r.event_type === 'open';
              const closed = r.event_type === 'close';
              const label = dayLabel(r.created_at);
              const showDay = idx === 0 || label !== dayLabel(records[idx - 1].created_at);
              return (
                <div key={r.id}>
                  {showDay && (
                    <div className={`flex items-center gap-2 pb-1 ${idx === 0 ? 'pt-0.5' : 'pt-4'}`}>
                      <span className="text-[9px] tracking-[0.2em] uppercase font-display text-brown-light/50" style={{ fontVariantNumeric: 'tabular-nums' }}>{label}</span>
                      <span className="flex-1 h-px bg-brown-light/10 dark:bg-brown-light/[0.08]" />
                    </div>
                  )}
                  <div className="relative flex items-center gap-2.5 py-2">
                    {/* 挂点：开=薄荷 关=灰 其他=天蓝，压在主线上 */}
                    <span className={`absolute -left-[19.5px] top-1/2 -translate-y-1/2 w-[6px] h-[6px] rounded-full ${opened ? 'bg-mint' : closed ? 'bg-brown-light/30' : 'bg-sky/60'}`} />
                    <span className="text-[15px] w-5 text-center shrink-0">{APP_ICONS[r.app_name] || '📱'}</span>
                    <span className="font-serif text-[14px] text-brown leading-snug truncate">{r.app_name}</span>
                    {pageDetail(r) && <span className="font-serif text-[11px] text-brown-light/40 truncate max-w-[34%]">· {pageDetail(r)}</span>}
                    <span className="text-[8.5px] text-brown-light/40 tracking-[0.16em] uppercase font-display shrink-0">
                      {opened ? 'Open' : closed ? 'Close' : r.event_type}
                    </span>
                    <span className="flex-1" />
                    <span className="font-mono text-[10px] text-brown-light/35 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{clockTime(r.created_at)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ══ 采集与设备 —— 一一四一批：管线卡（窥屏设置/安卓机状态）从页首沉到页尾，
          叙事内容（Last Seen/榜单/时间线）不再被三块磨砂设置卡隔开；卡内文案与逻辑零改动 ══ */}
      <section className="space-y-3 pb-1">
        <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">窥屏采集与设备接入</span>}>Setup</SectionLabel>
        <div className="bar-frost rounded-2xl border border-white/40 dark:border-white/10 px-4 py-3">
          <PeekSettings aiId={effAiId} />
          <ScreenLockSettings key={effAiId} aiId={effAiId} />
        </div>

        {phonePlayStatus && (
          <div className="bar-frost rounded-2xl border border-white/40 dark:border-white/10 px-4 py-3 space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <span className="font-serif text-[12px] text-brown/80 dark:text-cream/80">角色操作独立安卓机</span>
              <span className="font-mono text-[9px] tracking-[0.12em] text-brown-light/55 dark:text-brown-light/45">
                {phonePlayStatus.online ? 'ONLINE' : 'OFFLINE'}
              </span>
            </div>
            {phonePlayStatus.online ? (
              <p className="font-serif text-[11px] leading-[1.75] text-brown-light/70 dark:text-brown-light/55">
                Windows 接收端在线：{phonePlayStatus.workers} 个 worker，设备 {phonePlayStatus.devices.join('、') || '已绑定安卓机'}；待办 {phonePlayStatus.pending}，执行中 {phonePlayStatus.running}。
              </p>
            ) : phonePlayStatus.accessConfigured === false ? (
              <p className="font-serif text-[11px] leading-[1.75] text-brown-light/70 dark:text-brown-light/55">
                当前设备还没有接入密钥，无法读取角色玩手机状态。先在Fall里填写接入密钥。
              </p>
            ) : phonePlayStatus.reachable && phonePlayStatus.receiver ? (
              <p className="font-serif text-[11px] leading-[1.75] text-brown-light/70 dark:text-brown-light/55">
                接收端程序在线，但绑定的“{phonePlayStatus.receiver.deviceName || '安卓机'}”没报到（ADB：{phonePlayStatus.receiver.deviceState}）。
                {phonePlayStatus.receiver.deviceState === 'unauthorized'
                  ? '请解锁那台安卓机，点弹窗里的“允许 USB 调试／始终允许”。'
                  : phonePlayStatus.receiver.deviceState === 'offline'
                    ? '连接失效，接收端正自动重连；不行就重插一次数据线。'
                    : '它不在 USB 设备列表里：检查数据线/接口是否松动、手机是否关机，插回后会自动恢复。'}
                正在聊天的 iPhone 不会被这套 ADB 控制。
              </p>
            ) : phonePlayStatus.reachable ? (
              <p className="font-serif text-[11px] leading-[1.75] text-brown-light/70 dark:text-brown-light/55">
                服务器正常，但 Windows 接收端没有心跳。请确认接收端计划任务在跑（phone-agent 的 phone_poller.py）、独立安卓机已授权 USB 调试。正在聊天的 iPhone 不会被这套 ADB 控制。
              </p>
            ) : (
              <p className="font-serif text-[11px] leading-[1.75] text-brown-light/70 dark:text-brown-light/55">
                暂时无法读取服务器状态；请先确认网络和接入密钥，再点右上角刷新。
              </p>
            )}
            {/* 五二六〇批：正在进行的连续游玩——谁在玩/第几段/玩了多久/哪儿开的，逐会话可停。
                与底栏花瓣全停键并存：花瓣管"一键全停"，这里管"看明白再挑着停"。 */}
            {liveSessions.length > 0 && (
              <div className="space-y-1.5 pt-2 mt-0.5 border-t border-white/35 dark:border-white/[0.07]">
                {liveSessions.map((s) => {
                  const name = s.roleName || roles.find((r) => r.id === s.aiId)?.name || 'TA';
                  const stateWord = s.status === 'deciding' ? '正在想下一步' : s.status === 'paused' ? '暂停着' : '玩着';
                  return (
                    <div key={s.id} className="flex items-center gap-2">
                      <span className={`w-[5px] h-[5px] rounded-full shrink-0 ${s.status === 'paused' ? 'bg-brown-light/35' : 'bg-mint'}`} aria-hidden />
                      <span className="font-serif text-[11px] leading-[1.7] text-brown/80 dark:text-cream/80 truncate">
                        {name}在手机上{stateWord} · 第{s.segment}段 · 已{sessionAge(s.createdAt)}{s.origin === 'roam' ? ' · 漫游中开的' : ''}
                      </span>
                      <span className="flex-1" />
                      <button
                        type="button"
                        onClick={() => void stopSession(s)}
                        disabled={stoppingSessionId === s.id}
                        aria-label={`立即停止${name}的手机游玩`}
                        className="shrink-0 rounded-lg border border-rust/25 bg-rust/[0.06] px-2.5 py-1 text-[10.5px] text-rust/85 hover:bg-rust/10 transition-colors disabled:opacity-45"
                      >
                        {stoppingSessionId === s.id ? '停止中…' : '停止'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
