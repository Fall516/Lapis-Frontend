import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { bjShift, bjDayIndex } from '../utils/bjTime.ts';
import { Activity, BarChart3, Battery, BellRing, Bluetooth, HeartPulse, History, KeyRound, Moon, RefreshCw, Send, ShieldCheck, Smartphone, Watch } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { useAppStore } from '../stores/appStore';
import { bucketDailySteps, trendDaysWithData } from '../utils/healthTrend';
import {
  describeWearableOutcome,
  getWearableStatus,
  hasWearableAccessKey,
  wearableAccessKey,
  getIphonePushClientState,
  enableIphoneWearablePush,
  disableIphoneWearablePush,
  waitWearableDelivery,
  saveWearableSettings,
  sendWearableTouch,
  wearableSourceLabel,
  type IphonePushClientState,
  type WearableRoleSettings,
  type WearableStatus,
} from '../utils/wearable';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { Expl } from '../components/Expl';
import { formatLocalWindow, localHourToUtcHour, rotateBucketsToLocal, utcHourInWindow, type RhythmSnapshotView } from '../utils/rhythmDisplay';

function SettingRow({ title, hint, hintSummary, value, onChange, disabled }: {
  title: string; hint: string; hintSummary?: string; value: boolean; onChange: (next: boolean) => void; disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-brown-light/10 last:border-0">
      <div className="min-w-0">
        <div className="font-serif text-[13px] text-brown dark:text-[#f2ead9]/90">{title}</div>
        {/* 一一五〇批：开关提示改可折叠（与设置页 MiniExpl 同规矩）；免打扰用 hintSummary 把当前时段常显 */}
        <Expl className="mt-1" summary={hintSummary} text={hint} />
      </div>
      <ToggleSwitch checked={value} onCheckedChange={onChange} disabled={disabled} label={title} />
    </div>
  );
}

function ageLabel(timestamp?: number): string {
  if (!timestamp) return '还没有同步';
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 2) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}小时前` : `${Math.round(hours / 24)}天前`;
}

// 一八九〇批：勿扰押后件的「预计送达」时刻，按本机钟显示；跨天补「明天/几月几日」。
function deferredTimeLabel(at: number): string {
  // 二九三〇批：本机钟→北京钟（时刻与跨天日界都按北京）
  const target = bjShift(at);
  const hm = `${String(target.getUTCHours()).padStart(2, '0')}:${String(target.getUTCMinutes()).padStart(2, '0')}`;
  const dayDelta = bjDayIndex(at) - bjDayIndex();
  if (dayDelta <= 0) return hm;
  if (dayDelta === 1) return `明天 ${hm}`;
  return `${target.getUTCMonth() + 1}月${target.getUTCDate()}日 ${hm}`;
}

function ConnectionRow({ icon, title, value, online = false }: {
  icon: ReactNode; title: string; value: string; online?: boolean;
}) {
  // 一一四〇批：撤 emerald 光晕点（与 brown/cream 色板游离），改全站柔和色点；行底也从灰盒换成发丝线分行
  return (
    <div className="flex items-start gap-3 py-2.5 border-b border-brown-light/10 dark:border-brown-light/[0.08] last:border-0">
      <span className="mt-0.5 text-brown-light/45">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="font-serif text-[12.5px] text-brown dark:text-[#f2ead9]/90">{title}</div>
        <div className="mt-0.5 text-[10px] leading-5 text-brown-light/55 dark:text-[#f2ead9]/40">{value}</div>
      </div>
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${online ? 'bg-[#88ac90]' : 'bg-brown-light/20'}`} />
    </div>
  );
}

export function WearablePage() {
  const currentAiId = useAppStore((state) => state.currentAiId);
  const roles = useAppStore((state) => state.roles);
  const setPage = useAppStore((state) => state.setPage);
  const role = roles.find((item) => item.id === currentAiId);
  const [status, setStatus] = useState<WearableStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [iphoneNotice, setIphoneNotice] = useState('');
  const [testNotice, setTestNotice] = useState('');
  const [iphoneClient, setIphoneClient] = useState<IphonePushClientState | null>(null);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    const [nextStatus, nextIphone] = await Promise.all([
      getWearableStatus(currentAiId, force),
      getIphonePushClientState(force),
    ]);
    setStatus(nextStatus);
    setIphoneClient(nextIphone);
    setLoading(false);
  }, [currentAiId]);

  useEffect(() => { void load(true); }, [load]);

  const patch = async (next: Partial<WearableRoleSettings>) => {
    if (!status || saving) return;
    setSaving(true);
    setStatus({ ...status, settings: { ...status.settings, ...next }, enabled: next.enabled ?? status.enabled });
    // 勿扰时区跟随本机：以前永远停在默认东八区，人在别的时区时勿扰会整段错位（该静的时段在震）。
    const result = await saveWearableSettings(currentAiId, {
      roleName: role?.name || 'TA',
      timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
      ...next,
    });
    if (!result.ok) setTestNotice(result.error || '保存失败');
    await load(true);
    setSaving(false);
  };

  const test = async () => {
    if (!status || testing) return;
    if (!status.settings.enabled) {
      setTestNotice('这个角色的手表入口还没开启；先打开上方“给 TA 开启手表入口”，再测试。');
      return;
    }
    if (!status.touch) {
      setTestNotice('现在没有可送达通道。点上方按钮接通（http 页面走 Bark 备用路，或接通 iPhone 系统通知），或接回 Android 增强桥。');
      return;
    }
    setTesting(true);
    setTestNotice('正在创建一次真实系统通知，并等待苹果推送服务回执…');
    const result = await sendWearableTouch(currentAiId, `${role?.name || 'Lapis'}在这里，手表连接测试成功`, 'test');
    if (!result.ok || result.skipped || !result.commandId) {
      setTestNotice(result.error || '这次没有进入投递队列；请先打开本角色的手表入口。');
    } else {
      const delivery = await waitWearableDelivery(result.commandId);
      if (delivery?.state === 'delivered') {
        setTestNotice(status.iphone.active
          ? '苹果推送服务已接收这条通知。若 iPhone 有通知但 Fit 3 没震动，请在华为运动健康的 Watch Fit 3 通知列表里允许 Lapis／Lapis，并检查手表勿扰。'
          : '这条通知已由 Bark 备用路送达。若 iPhone 收到了 Bark 通知但 Fit 3 没震动，请在华为运动健康的 Watch Fit 3 通知列表里允许 Bark，并检查手表勿扰。');
      } else if (delivery?.state === 'failed' || delivery?.state === 'expired') {
        setTestNotice(delivery.error || '系统推送没有送达，已停止重试；请重新接通这台 iPhone 通知。');
      } else if (delivery?.state === 'running') {
        setTestNotice('通知仍在发送中；稍后点刷新可查看结果，不会重复创建第二条。');
      } else {
        setTestNotice(delivery?.error || '通知已进入待送队列，但苹果推送暂未确认；请保持网络畅通后点刷新。');
      }
    }
    await load(true);
    setTesting(false);
  };

  const connectIphone = async () => {
    if (saving) return;
    // 一四八〇批·用户直令「不要https，就要用我原来的http」：http 页面不再去撞注定失败的
    // Web Push 订阅（那条路只会回一句错误）。服务器有 Bark 钥匙就一键把角色接到 Bark 备用路；
    // 没有就指路设置页保存钥匙——全程不劝换地址。
    const insecure = iphoneClient?.capabilities.secureContext === false;
    if (insecure) {
      if (status?.iphone.active) {
        setIphoneNotice('你之前接通的 iPhone 系统通知订阅仍在服务器生效，聊天、漫游和碰手腕照常送达；这个 http 页面不用再做任何接入。');
        return;
      }
      if (status?.barkBridge?.configured) {
        setSaving(true);
        const saved = await saveWearableSettings(currentAiId, { enabled: true, iphoneNotifications: true, roleName: role?.name || 'TA' });
        setIphoneNotice(saved.ok
          ? '已把这个角色接到 Bark 备用路：聊天、漫游和碰手腕由服务器直接推到 iPhone 的 Bark 通知，手表照常镜像震动。可以点下方「发到手腕」试一条。'
          : saved.error || 'Bark 备用路开启失败，请稍后重试。');
        await load(true);
        setSaving(false);
      } else {
        setIphoneNotice('服务器还没有 Bark 钥匙：到 设置 里把 Bark App 的推送钥匙保存一次（自动唤醒通知用的那把），手腕通知就能在这个 http 地址直接用，不用换地址。');
      }
      return;
    }
    setSaving(true);
    setIphoneNotice(iphoneClient?.capabilityError || '正在唤起 iPhone 系统授权；如果没有弹窗，这里会直接告诉你卡在哪一步。');
    const connected = await enableIphoneWearablePush();
    if (connected.ok) {
      const saved = await saveWearableSettings(currentAiId, {
        enabled: true,
        iphoneNotifications: true,
        roleName: role?.name || 'TA',
      });
      setIphoneNotice(saved.ok ? '这台 iPhone 已接通。再到华为运动健康里允许这款主屏幕 App（可能显示 Lapis 或你的自定义名称）的通知同步即可。' : saved.error || 'iPhone 已订阅，但角色开关保存失败');
    } else setIphoneNotice(connected.error || 'iPhone 通知接入失败');
    await load(true);
    setSaving(false);
  };

  const disconnectIphone = async () => {
    if (saving) return;
    setSaving(true);
    const result = await disableIphoneWearablePush();
    setIphoneNotice(result.ok ? '已关闭这台 iPhone 的Fall系统通知；Android 备用桥不受影响。' : result.error || '关闭失败');
    await load(true);
    setSaving(false);
  };

  const health = status?.latestHealth;
  const sourceName = health?.source === 'gadgetbridge' ? 'Gadgetbridge'
    : health?.source === 'huawei-health-kit' ? '华为 Health Kit'
      : health?.source === 'health-connect' ? 'Health Connect'
        : health?.source === 'apple-health' ? '苹果健康（快捷指令）' : '手动导入';
  // 四〇五〇批：近7天步数趋势（设备本地日分桶，健康断供日可见）。
  const stepTrend = bucketDailySteps(status?.healthHistory ?? []);
  const stepTrendDays = trendDaysWithData(stepTrend);
  const stepTrendMax = Math.max(...stepTrend.map((day) => day.steps ?? 0), 1);
  const tzMinutes = status?.settings.timezoneOffsetMinutes ?? 480;
  const tzLabel = `UTC${tzMinutes >= 0 ? '+' : '−'}${Math.floor(Math.abs(tzMinutes) / 60)}${Math.abs(tzMinutes) % 60 ? `:${String(Math.abs(tzMinutes) % 60).padStart(2, '0')}` : ''}`;
  const deviceTzMinutes = -new Date().getTimezoneOffset();
  const accessConfigured = hasWearableAccessKey();
  // 三七六〇批：苹果健康快捷指令桥——指引里直接给带钥匙的成品送数地址（仅本机展示，钥匙本就存在本机）。
  const healthPostUrl = accessConfigured ? `${window.location.origin}/api/wearable/health?key=${encodeURIComponent(wearableAccessKey())}` : '';
  const iphoneReady = !!status?.iphone.active && !!iphoneClient?.subscribed;
  // 一三七〇批：http 页面（非安全上下文）开不了 Web Push 属系统硬限制；服务器有 Bark 钥匙时手腕通知自动改走 Bark 备用路。
  const barkReady = !!status?.barkBridge?.configured && !status?.iphone.active;
  // 三六三〇批：Bark 优先开启且钥匙在位时，手腕通知直接走 Bark 原生通道（网页订阅降为后备）。
  const barkPreferredActive = !!status?.settings.barkPreferred && !!status?.barkBridge?.configured;
  const insecurePage = !!iphoneClient && iphoneClient.capabilities.secureContext === false;
  // 一六〇〇批：连接行亮出「最近送达」时刻——两条真实投递路（Web Push/Bark）服务器都有账，
  // 用户一眼可证通道真的在送，而不是只看一句「已接通」。哪条路在跑就报哪条的账。
  const lastDeliveredAt = (barkPreferredActive
    ? status?.barkBridge?.lastDeliveredAt
    : status?.iphone.active ? status.iphone.lastDeliveredAt : status?.barkBridge?.lastDeliveredAt) ?? null;
  const deliveredAgeSuffix = lastDeliveredAt ? `（最近送达 ${ageLabel(lastDeliveredAt)}）` : '';
  // 三〇七〇批：最近通知去向（服务器手腕队列最近8条的结局），旧服务器没有该字段时安静隐藏列表只留排查指引。
  const recentOutcomes = status?.recent ?? [];
  // 一六二一批：打开手腕页即对表勿扰时区。时区错位是最隐蔽的「测试能送到、真消息收不到」根因：
  // 默认东八区会把 UTC+1 的傍晚错判成深夜，chat/roam 镜像整段押后。服务器侧对表时会立即重排押后件。
  // 一七四一批收紧：只在存值仍是出厂默认 480 时初始化对表一次——用户两台设备时钟互相矛盾
  // （iPhone 挂北京钟、PC 是 UTC+1），无条件跟随设备会翻烧饼；初始化后以先到的真话为准，
  // 最终锚点等作息节律观测（userRhythm）积累与用户定钟。漂移≥30分钟才写、一次挂载最多一次。
  const tzAlignedRef = useRef(false);
  useEffect(() => {
    if (!status || saving || tzAlignedRef.current) return;
    if ((status.settings.timezoneOffsetMinutes ?? 480) !== 480) return;
    if (Math.abs(480 - deviceTzMinutes) < 30) return;
    tzAlignedRef.current = true;
    void patch({});
  }, [status, saving, deviceTzMinutes]); // eslint-disable-line react-hooks/exhaustive-deps -- patch 每渲染新建，ref+初始值双闸防重复写

  // 二五九〇批：作息观测透明卡。观测层（1741/2010/2070）学到的活跃/低谷时段此前只有管理端
  // 能看——夜里的记忆整理已经按它排班（2380/2530），用户理应看得见依据。挂载取一次即可
  // （节律以天为尺度）；不带 ?key=（那是巡检探针记号，1950），x-app-key 由全局包装层自动带；
  // 没配钥匙/服务器旧版 404/网络失败一律安静隐藏整卡，不打扰页面其余功能。
  const [rhythm, setRhythm] = useState<RhythmSnapshotView | null>(null);
  useEffect(() => {
    if (!accessConfigured) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/user-rhythm');
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.rhythm && Array.isArray(data.rhythm.buckets)) setRhythm(data.rhythm);
      } catch { /* 观测卡是附加信息面，取不到就不渲染 */ }
    })();
    return () => { cancelled = true; };
  }, [accessConfigured]);

  return (
    <div className="h-full overflow-y-auto px-5 pt-3 pb-24 space-y-5">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头 */}
      <EditorialHeader
        kicker="At Your Wrist"
        title="手腕互动"
        icon={<Watch size={20} className="text-brown-light/45" strokeWidth={1.3} />}
        subtitle={`${role?.name || 'TA'}的动静，直接送到你手腕上`}
        controls={(
          <button onClick={() => void load(true)} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all" title="刷新">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        )}
      />

      {!status ? (
        <section className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4">
          <div className="text-[10px] uppercase tracking-[0.22em] font-display text-brown-light/45">Huawei Watch Fit 3</div>
          <div className="mt-1.5 font-serif text-[15px] text-brown dark:text-[#f2ead9]/90">{accessConfigured ? 'Fall状态暂时没读到' : '手表连接没有被判成离线'}</div>
          <p className="mt-2 text-xs leading-6 text-brown-light/65 dark:text-[#f2ead9]/50">
            华为运动健康里显示“已连接”，就代表 Fit 3 与 iPhone 的蓝牙连接正常；网页没有权限直接读取这个蓝牙状态。下面缺少的是Fall自己的服务器状态，这不代表手表离线。
          </p>
          <div className="mt-3 space-y-2">
            <ConnectionRow icon={<Bluetooth size={14} />} title="Fit 3 ↔ iPhone 蓝牙" value="请以华为运动健康的“已连接”为准；Fall不冒充检测它。" />
            <ConnectionRow icon={<BellRing size={14} />} title="这台 iPhone 的系统通知" value={iphoneClient?.subscribed ? '本机已有通知订阅；补齐服务器鉴权后可核对角色投递。' : '本机还没有确认Fall通知订阅。'} online={!!iphoneClient?.subscribed} />
            <ConnectionRow icon={<KeyRound size={14} />} title="Fall服务器状态" value={accessConfigured ? '接入密钥已有，但服务器这次没有返回；可稍后刷新。' : '这台主屏幕 App 还没有保存接入密钥，因此无法读取通知队列和健康桥。'} />
          </div>
          {!accessConfigured && (
            <button type="button" onClick={() => setPage('settings')} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-brown text-cream px-3 py-2.5 text-xs tracking-[0.06em] active:scale-[0.99] transition">
              <KeyRound size={14} /> 去设置接入密钥
            </button>
          )}
        </section>
      ) : <>
        <section className="rounded-2xl border border-accent/25 bg-accent/7 p-4 dark:border-accent/20 dark:bg-accent/10 backdrop-blur-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90"><Smartphone size={15} className="text-accent" /> iPhone 日常主通道（推荐）</div>
              <div className="mt-2 text-[11px] leading-5 text-brown-light/65 dark:text-[#f2ead9]/50">
                {barkPreferredActive
                  ? '手腕通知现在优先走 Bark 原生通道：聊天、漫游和碰手腕直接推到 iPhone 的 Bark 通知，再由华为运动健康镜像到手表——即使网页通知权限坏掉也照送。想改回网页通知优先，把下面「手表通知优先走 Bark」关掉即可。'
                  : insecurePage && status.iphone.active
                  ? 'http 页面开不了新的 Web Push 订阅（系统硬性要求 https），但你之前接通的 iPhone 系统通知订阅仍在服务器生效，聊天、漫游和碰手腕照常送达；若那份订阅将来失效，手腕通知会自动改走 Bark 备用路，不用换 https。'
                  : insecurePage && barkReady
                  ? '这个页面是 http 地址，苹果 Web Push 开不了（系统硬性要求 https）；手腕通知已自动改走 Bark 备用路——服务器直接推到 iPhone 的 Bark 通知，手表照样镜像震动，不换 https 也能用。'
                  : iphoneClient?.capabilityError
                  ? iphoneClient.capabilityError
                  : iphoneClient?.permission === 'denied'
                    ? '通知权限已被拒绝。iOS 会把被拒的主屏幕 App 从「设置 → 通知」列表里整个移走、无法原地重开：长按主屏幕的Fall图标移除 App，用 Safari 重新「添加到主屏幕」，再回本页接通一次（聊天和记忆都在服务器，不会丢）。'
                    : iphoneClient?.preparationError
                        ? iphoneClient.preparationError
                    : iphoneReady
                      ? '这台随身 iPhone 已接通。聊天和漫游会作为系统通知出现，再由华为运动健康同步到 Watch Fit 3。'
                      : '接通后不需要携带 Android；Fall关闭或在后台时也能收到聊天和漫游通知。'}
              </div>
            </div>
            <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${status.iphone.active || barkReady || barkPreferredActive ? 'bg-[#88ac90]' : 'bg-brown-light/20'}`} />
          </div>
          <button type="button" disabled={saving}
            onClick={() => void (iphoneReady ? disconnectIphone() : connectIphone())}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-brown text-cream px-3 py-2.5 text-xs tracking-[0.06em] disabled:opacity-35 active:scale-[0.99] transition">
            <BellRing size={14} /> {saving
              ? '正在处理通知接入…'
              : iphoneReady
                ? '关闭这台 iPhone 通知'
                : insecurePage && !status.iphone.active
                  ? (status.barkBridge?.configured
                    ? (barkReady && status.settings.enabled && status.settings.iphoneNotifications ? '重新确认 Bark 备用路' : '用 Bark 备用路接通（http 直接可用）')
                    : '查看 Bark 备用路接法')
                : iphoneClient?.ios && !iphoneClient.standalone
                  ? '查看 Chrome 主屏幕开启步骤'
                  : iphoneClient && !iphoneClient.supported
                    ? '查看系统推送能力检查'
                : iphoneClient?.subscribed
                  ? '重新确认这台 iPhone 通知'
                  : '在这台 iPhone 开启通知'}
          </button>
          {iphoneNotice && <div role="status" aria-live="polite" className="mt-2 rounded-xl bg-white/45 backdrop-blur-sm px-3 py-2 text-[11px] leading-5 text-brown-light/75 dark:bg-white/[0.055] dark:text-[#f2ead9]/55">{iphoneNotice}</div>}
          <Expl className="mt-2" text="苹果配对下可以显示和震动；华为系统不允许手表快捷回复。点通知会直接回到原角色聊天。" />
        </section>

        <section className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-[0.22em] font-display text-brown-light/45">Huawei Watch Fit 3</div>
              <div className="mt-1.5 font-serif text-[15px] text-brown dark:text-[#f2ead9]/90">三层连接状态</div>
            </div>
            <div className={`h-2.5 w-2.5 rounded-full ${iphoneReady || status.online ? 'bg-[#88ac90]' : 'bg-brown-light/20'}`} />
          </div>
          <div className="mt-2">
            <ConnectionRow icon={<Bluetooth size={14} />} title="Fit 3 ↔ iPhone 蓝牙" value="以华为运动健康里的“已连接”为准；网页没有 iOS 权限直接读取，绝不把未知显示成离线。" />
            <ConnectionRow icon={<BellRing size={14} />} title="Lapis → 随身 iPhone 通知" value={(barkPreferredActive ? '走 Bark 优先通道：聊天、漫游和碰手腕直接经 Bark 通知送达，网页订阅只作后备。' : iphoneReady ? '已接通；聊天、漫游和碰手腕可经系统通知送达。' : status.iphone.active ? '服务器已有有效的 iPhone 系统通知订阅（来自你此前接通的主屏幕App）；本页面读不到本机订阅细节，聊天、漫游和碰手腕照常送达。' : barkReady ? '经 Bark 备用路接通（http 页面可用）；聊天、漫游和碰手腕经 Bark 通知送达。' : '尚未在这台 iPhone 完成通知订阅，或服务器还没确认。') + deliveredAgeSuffix} online={iphoneReady || barkReady || status.iphone.active || barkPreferredActive} />
            <ConnectionRow icon={<Smartphone size={14} />} title="Android / Gadgetbridge 增强桥" value={status.online ? `在线${status.devices.length ? ` · ${status.devices.join('、')}` : ''}` : '当前未在线；它只负责可选快捷回复、健康导出和近场增强，不影响随身 iPhone 主路线。'} online={status.online} />
          </div>
          {/* 一一四〇批：队列数字上 display 字阶（原 text-base 普通字重埋在灰盒里） */}
          <div className="mt-3 grid grid-cols-3 gap-2 text-center border-t border-brown-light/10 dark:border-brown-light/[0.08] pt-3">
            <div><div className="font-display text-[19px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{status.queue.pending}</div><div className="text-[9px] text-brown-light/45 tracking-[0.18em] uppercase mt-1.5">待送</div></div>
            <div><div className="font-display text-[19px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{status.queue.running}</div><div className="text-[9px] text-brown-light/45 tracking-[0.18em] uppercase mt-1.5">投递中</div></div>
            <div><div className="font-display text-[19px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{status.queue.failed}</div><div className="text-[9px] text-brown-light/45 tracking-[0.18em] uppercase mt-1.5">已停止</div></div>
          </div>
          {/* 一八九〇批：勿扰押后可见。时区事故（1621）里 31 条投递静静等「早晨」，页面只报「待送 31」
              ——用户无从得知在等什么。押后>0 时如实交代条数与预计恢复时刻（改勿扰/时区会立即重排）。 */}
          {(status.queue.deferred ?? 0) > 0 && (
            <div className="mt-2 text-center text-[11px] leading-relaxed text-brown-light/60 dark:text-[#f2ead9]/45">
              待送里有 {status.queue.deferred} 条按勿扰时段押后
              {status.queue.nextDeferredAt ? `，预计 ${deferredTimeLabel(status.queue.nextDeferredAt)} 起恢复送达` : ''}
              ；调整下方勿扰设置会立即重排。
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4">
          <SettingRow title={`给 ${role?.name || 'TA'} 开启手表入口`} hint="按角色独立；手表仍使用这个角色原来的聊天、漫游和共同记忆。手表不在身边时把这里关掉：立即生效，排队中还没送出的通知也一并撤下，手机随即安静。" value={status.settings.enabled} onChange={(value) => void patch({ enabled: value })} disabled={saving} />
          <SettingRow title="这个角色送到随身 iPhone" hint="推荐开启。使用苹果系统通知，不要求 Android 在身边；关闭只影响当前角色。" value={status.settings.iphoneNotifications} onChange={(value) => void patch({ iphoneNotifications: value })} disabled={saving} />
          <SettingRow title="手表通知优先走 Bark" hint="推荐开启（默认开）。华为手表只镜像 iPhone 上真正弹出的通知：Bark 是原生通道，到表最稳最快，网页通知权限坏掉也照送。关掉后只要网页订阅还有效，就优先走Fall自己的系统通知。" value={status.settings.barkPreferred} onChange={(value) => void patch({ barkPreferred: value })} disabled={saving} />
          <SettingRow title="角色主动碰手腕" hint="普通聊天回复不会重复推送。这里只允许角色在聊天里明确碰手腕／从手表发来的主动消息，复用本轮结果、零额外模型调用；关掉后对应主动消息立即停，排队件一并撤下。" value={status.settings.chatNotifications} onChange={(value) => void patch({ chatNotifications: value })} disabled={saving} />
          <SettingRow title="漫游消息同步到手表" hint="漫游真正发出的消息与回程可到手腕，不把失败投递记成已发生；无论Fall在前台、后台还是停在其它页面，都只走一个通知通道，不会双震。关掉后漫游通知和漫游中的主动碰手腕都立即停，排队件一并撤下。" value={status.settings.roamNotifications} onChange={(value) => void patch({ roamNotifications: value })} disabled={saving} />
          <SettingRow title="把健康摘要给聊天和漫游" hint="推荐先关闭。打开后只给最新的短摘要和采样时间，不上传原始高频流水，也不写成长期记忆。" value={status.settings.healthContext} onChange={(value) => void patch({ healthContext: value })} disabled={saving} />
          <SettingRow title="免打扰" hintSummary={`当前 ${status.settings.dndStart}—${status.settings.dndEnd}（${tzLabel}）`} hint={`默认关闭，保证网页没打开时角色消息也由服务器立即推送。只有你主动开启后，${status.settings.dndStart}—${status.settings.dndEnd}（${tzLabel}${tzMinutes === deviceTzMinutes ? '，与本机一致' : '，正在自动对齐本机时区'}）的普通消息才会押后；夜里积压的消息早晨只补最新几条，紧急测试不受影响。`} value={status.settings.dndEnabled} onChange={(value) => void patch({ dndEnabled: value })} disabled={saving} />
        </section>

        <section className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between gap-3">
            <div><div className="font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90">测试系统通知与手腕提醒</div><Expl className="mt-1" text="同一 commandId 只投递一次；先等苹果推送回执，再由 iPhone 与华为运动健康的通知/勿扰设置决定 Fit 3 是否震动。" /></div>
            <button onClick={() => void test()} disabled={testing} className="flex items-center gap-1.5 rounded-xl bg-brown text-cream px-3 py-2 text-xs tracking-[0.06em] disabled:opacity-35 active:scale-[0.98] transition"><Send size={13} /> {testing ? '投递中…' : '发到手腕'}</button>
          </div>
          {testNotice && <div role="status" aria-live="polite" className="mt-3 rounded-xl bg-accent/8 px-3 py-2 text-[11px] leading-5 text-brown-light/70 dark:text-[#f2ead9]/55">{testNotice}</div>}
        </section>

        {/* 三〇七〇批：最近通知去哪了——「为什么手表没震」让页面自己回答。用户实案（0813）：开关全开、
            测试能送达，真消息却「不行」，此前页面只报队列计数，看不出某条是被在场免震跳过、勿扰押后、
            开关拦下还是已交苹果推送；设备侧（iPhone 通知权限/华为运动健康转发）更没人指路。 */}
        <section className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90"><History size={15} className="text-brown-light/45" /> 最近通知去哪了</div>
            {recentOutcomes.length > 0 && <div className="text-[10px] text-brown-light/45" style={{ fontVariantNumeric: 'tabular-nums' }}>最近 {recentOutcomes.length} 条</div>}
          </div>
          {recentOutcomes.length ? (
            <div className="mt-2">
              {recentOutcomes.map((item) => (
                <div key={item.id} className="py-2.5 border-b border-brown-light/10 dark:border-brown-light/[0.08] last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-serif text-[12px] text-brown dark:text-[#f2ead9]/90">{wearableSourceLabel(item.source)} · {ageLabel(item.createdAt)}</span>
                    <span className={`h-2 w-2 shrink-0 rounded-full ${item.state === 'delivered' ? 'bg-[#88ac90]' : item.state === 'failed' ? 'bg-[#c98a7d]' : item.state === 'expired' ? 'bg-brown-light/25' : 'bg-accent/60'}`} />
                  </div>
                  {item.preview && <div className="mt-0.5 text-[10px] leading-4 text-brown-light/50 dark:text-[#f2ead9]/35 truncate">{item.preview}</div>}
                  <div className="mt-0.5 text-[10.5px] leading-5 text-brown-light/70 dark:text-[#f2ead9]/50">{describeWearableOutcome(item)}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs leading-6 text-brown-light/65 dark:text-[#f2ead9]/50">
              最近还没有通知经过服务器。聊天回复、漫游消息、碰手腕和「发到手腕」测试送出后，每一条的下场都会记在这里——被拦下、押后还是已送出，一眼看清。
            </p>
          )}
          <Expl className="mt-3" label="手表没震？逐层排查">
            <p>① 先看上面的去向记录：被开关拦下、按勿扰押后、或「你当时正在看Fall」的在场免震，都会写明原因——那些不是故障，是按你的设置在办事。</p>
            <p className="mt-2">② 写着「已交给苹果推送」而 iPhone 没弹横幅：到 iPhone「设置 → 通知」里找 Lapis（Fall主屏幕 App 的名字），把「允许通知」打开。在浏览器里给网站开的通知权限管不到这件事——Fall通知的身份是主屏幕 App，不是浏览器。</p>
            {/* 三五八〇批：②的死胡同出路——用户实测（0813 05:52）：关掉后 iOS 把 Lapis 从通知列表整个移走，原地找不回。 */}
            <p className="mt-2">②-补 「设置 → 通知」的列表里根本找不到 Lapis？列表按英文名字母排序，先翻到 D 区。真没有＝之前它的「允许通知」被关掉后，iOS 就把这个主屏幕 App 从通知列表里整个移走了，之后没有任何开关能原地打开——这是苹果的行为，不是你漏看。唯一修复：长按主屏幕的Fall图标 → 移除 App → 删除；用 Safari 打开Fall → 分享 → 重新「添加到主屏幕」；从主屏幕打开后回到本页把「iPhone 通知」重新接通，iOS 会重新弹出「允许通知」询问，这次点允许。放心删：聊天记录和记忆全在服务器，一个字不丢，最多重新输一次接入钥匙。重加后始终不弹询问的罕见情况：检查 iPhone「设置 → Safari → 高级 → 功能标志（Feature Flags）」里的 Notifications 是否被关。</p>
            {/* 四〇五〇批：③括注对新——三六三〇批后 Bark 是默认主路，旧文案「走 Bark 备用路时允许 Bark」会把排查者引去只开 Lapis。 */}
            <p className="mt-2">③ iPhone 弹了、Fit 3 不震：打开华为运动健康 → 设备 → 你的 WATCH FIT 3 → 消息通知，把总开关打开，并在应用列表里允许 Bark——现在通知默认优先走 Bark，到表的横幅挂它的名义；若你关掉了「手表通知优先走 Bark」改走网页通知，则改为允许 Lapis／Lapis。再看看手表自己有没有开勿扰。</p>
            <p className="mt-2">④ 正开着Fall时，普通聊天回复已经在页面里出现，所以不会再复制成系统通知；漫游是角色主动来信，无论前台、后台还是停在其它页面，都会只走一个通知通道。「发到手腕」测试也始终不受前台状态限制。</p>
          </Expl>
        </section>

        <section className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90"><Activity size={15} className="text-brown-light/45" /> 最近身体数据</div>
            <div className="text-[10px] text-brown-light/45">{health ? `${sourceName} · ${ageLabel(health.measuredAt)}` : '未同步'}</div>
          </div>
          {health ? <div className="mt-4 grid grid-cols-2 gap-x-2 gap-y-4">
            <div className="border-l border-brown-light/15 dark:border-brown-light/[0.12] pl-3"><HeartPulse size={13} className="text-rose-warm/70" /><div className="mt-1.5 font-display text-[20px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{health.heartRate ?? '—'}</div><div className="text-[9px] text-brown-light/45 tracking-[0.14em] uppercase mt-1.5">最近心率 · 次/分</div></div>
            <div className="border-l border-brown-light/15 dark:border-brown-light/[0.12] pl-3"><Moon size={13} className="text-brown-light/50" /><div className="mt-1.5 font-display text-[20px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{health.sleepMinutes === undefined ? '—' : `${Math.round(health.sleepMinutes / 6) / 10}h`}</div><div className="text-[9px] text-brown-light/45 tracking-[0.14em] uppercase mt-1.5">最近睡眠</div></div>
            <div className="border-l border-brown-light/15 dark:border-brown-light/[0.12] pl-3"><Activity size={13} className="text-[#88ac90]" /><div className="mt-1.5 font-display text-[20px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{health.steps ?? '—'}</div><div className="text-[9px] text-brown-light/45 tracking-[0.14em] uppercase mt-1.5">当天步数</div></div>
            <div className="border-l border-brown-light/15 dark:border-brown-light/[0.12] pl-3"><Battery size={13} className="text-maple/70" /><div className="mt-1.5 font-display text-[20px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{health.battery === undefined ? '—' : `${health.battery}%`}</div><div className="text-[9px] text-brown-light/45 tracking-[0.14em] uppercase mt-1.5">手表电量</div></div>
          </div> : <EmptyState compact en="No Health Data" zh="iPhone 用户按下方指引用「快捷指令」接一次苹果健康；Android 用户运行本地手表桥（Gadgetbridge／华为 Health Kit）。接通后这里出现带采样时间的数据" />}
          {/* 四〇五〇批：近7天步数迷你趋势——每日定时送数后，单条快照没有「变化」；
              ≥2 天有数才画（1天画不成趋势），断供日画底灰占位可见。数值在 title 里，条形纯装饰。 */}
          {stepTrendDays >= 2 && (
            <div className="mt-4">
              <div className="text-[9px] text-brown-light/45 tracking-[0.14em] uppercase">近 7 天步数</div>
              <div className="mt-1.5 flex items-end gap-[3px] h-9" aria-hidden>
                {stepTrend.map((day) => (
                  <div
                    key={day.dayOffset}
                    className={`flex-1 rounded-sm ${day.steps === null ? 'bg-brown-light/10 dark:bg-[#f2ead9]/[0.08]' : 'bg-[#88ac90]/60'}`}
                    style={{ height: day.steps === null ? '6%' : `${Math.max(8, Math.round((day.steps / stepTrendMax) * 100))}%` }}
                    title={day.steps === null ? '无数据' : `${Math.round(day.steps)} 步`}
                  />
                ))}
              </div>
              <div className="mt-1 flex text-[9px] text-brown-light/40" aria-hidden>
                {stepTrend.map((day) => <span key={day.dayOffset} className="flex-1 text-center" style={{ fontVariantNumeric: 'tabular-nums' }}>{day.label}</span>)}
              </div>
            </div>
          )}
          <Expl className="mt-3" text="这些数据是最近一次同步样本，不是医疗级实时监护；数据过旧时不会进入聊天或漫游上下文。" />
          {/* 三七六〇批：iPhone 苹果健康快捷指令桥指引。网页读不了 HealthKit（平台限制），
              但快捷指令能读苹果健康并定时 POST /api/wearable/health；华为运动健康 iOS 版
              官方支持把手表数据写入苹果健康——链路：手表→华为运动健康→苹果健康→快捷指令→Lapis。 */}
          <Expl className="mt-3" label="iPhone：让Fall读到你的运动和身体数据（一次接通，之后全自动）">
            <p>网页 App 没有权限直接读「苹果健康」（苹果的平台限制），但 iPhone 自带的「快捷指令」可以读，还能每天定时把数据送给Fall。整条路：手表 → 华为运动健康 → 苹果健康 → 快捷指令 → Lapis。</p>
            {/* 三九八〇批：①重写——用户实测华为App内找不到「同步至苹果健康」。华为官方文档实证：
                授权正门在 iOS 健康 App 侧（数据源与访问权限/共享-App和服务），华为App内开关是版本差异件。 */}
            <p className="mt-2">① 先验一步（很多人本来就是通的）：打开 iPhone 自带的「健康」App 看今天的步数——数字在涨，说明手表数据已经在进苹果健康，直接跳②。</p>
            <p className="mt-2">①-补 没在流才修，授权的正门在苹果侧、不在华为 App 里：「健康」App → 摘要右上角头像 → 数据源与访问权限（或 共享 → App 和服务）→ 华为运动健康 → 全部打开；再确认 iPhone「设置 → 隐私与安全性 → 健康 → 华为运动健康」全开、「设置 → 隐私与安全性 → 运动与健身 → 健身跟踪」是开的。部分版本的华为运动健康 App 里有「我的 → 设置 → 健康数据共享（同步至苹果健康）」，有就一并打开，没有不用找。两边列表里都见不到「华为运动健康」＝它首次安装时没被授权过：删掉华为运动健康重装（手表绑在华为账号云端，重装登录后重连即可，数据不丢），首次打开弹 HealthKit 授权页时全选允许。另外同步不是实时的：在华为运动健康里下拉刷新一次，等 10～30 分钟再看苹果健康。</p>
            <p className="mt-2">② 建快捷指令（做一次）：打开「快捷指令」App → 新建，依次加三个动作：第一个「查找健康样本」类型选 步数、时间选 今天、统计选 总和（老版本没有统计选项就再加一个「计算统计信息」动作求和）；第二个「查找健康样本」类型选 心率、时间选 今天、排序按最新、限制 1 条；第三个「获取 URL 内容」——URL 填下面的送数地址，方法选 POST，请求体选 JSON，加四个字段：deviceId 填 iphone（英文小写），source 填 apple-health，steps 选第一个动作的统计结果，heartRate 选第二个动作的心率值。首次运行会弹健康权限询问，逐项允许。采样时间不用填，服务器按送达时刻记账。</p>
            {healthPostUrl ? <p className="mt-2 break-all">送数地址（已带你的接入钥匙，长按整段复制）：<code>{healthPostUrl}</code></p> : <p className="mt-2">先在「设置」里保存接入钥匙，这里才会生成带钥匙的送数地址。</p>}
            <p className="mt-2">③ 定时自动跑：「快捷指令」→ 自动化 → 新建个人自动化 → 特定时间·每天（挑你常看手机的点，比如 21:30）→ 运行刚建的快捷指令 → 选「立即运行」，以后每天自动送、不弹确认。</p>
            <p className="mt-2">④ 验收与生效：手动跑一次快捷指令，回本页刷新——上方「最近身体数据」来源显示「苹果健康（快捷指令）」即接通。想让 TA 在聊天和漫游里感知这些数据，把上面「把健康摘要给聊天和漫游」打开；注意「给 TA 开启手表入口」总开关也得开着——健康摘要与手表通道共用这道总闸，总闸关着时数据照收、但不会给 TA 看。</p>
            <p className="mt-2">还能多送：睡眠分钟数 sleepMinutes、血氧 spo2、静息心率 restingHeartRate、消耗 calories、距离（米）distanceM——在 JSON 里照样加字段就行。隐私：数据只存Fall自己的服务器、14 天滚动窗口，只在对话确实相关时给 TA 一行短摘要，不写进长期记忆、不做医疗判断。</p>
          </Expl>
        </section>

        {rhythm && (
          <section className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90"><BarChart3 size={15} className="text-brown-light/45" /> 作息观测</div>
              <div className="text-[10px] text-brown-light/45" style={{ fontVariantNumeric: 'tabular-nums' }}>{rhythm.distinctDays} 天 · {rhythm.totalNoted} 次活动</div>
            </div>
            {(rhythm.inferred || rhythm.quiet) ? (
              <>
                <div className="mt-4 grid grid-cols-2 gap-x-2">
                  {rhythm.inferred && (
                    <div className="border-l border-brown-light/15 dark:border-brown-light/[0.12] pl-3">
                      <div className="font-display text-[17px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatLocalWindow(rhythm.inferred, deviceTzMinutes)}</div>
                      <div className="text-[9px] text-brown-light/45 tracking-[0.14em] uppercase mt-1.5">常活跃 · 本机时间</div>
                    </div>
                  )}
                  {rhythm.quiet && (
                    <div className="border-l border-brown-light/15 dark:border-brown-light/[0.12] pl-3">
                      <div className="font-display text-[17px] text-brown dark:text-[#f2ead9]/90 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatLocalWindow(rhythm.quiet, deviceTzMinutes)}</div>
                      <div className="text-[9px] text-brown-light/45 tracking-[0.14em] uppercase mt-1.5">最安静 · 夜间整理在此</div>
                    </div>
                  )}
                </div>
                <div className="mt-4 flex items-end gap-[2px] h-10" aria-hidden>
                  {rotateBucketsToLocal(rhythm.buckets, deviceTzMinutes).map((mass, localHour) => {
                    const max = Math.max(...rhythm.buckets, 1);
                    const inQuiet = rhythm.quiet ? utcHourInWindow(localHourToUtcHour(localHour, deviceTzMinutes), rhythm.quiet) : false;
                    return (
                      <div
                        key={localHour}
                        className={`flex-1 rounded-sm ${inQuiet ? 'bg-brown-light/20 dark:bg-[#f2ead9]/15' : 'bg-accent/45'}`}
                        style={{ height: `${Math.max(6, Math.round((mass / max) * 100))}%` }}
                        title={`本机 ${String(localHour).padStart(2, '0')}:00`}
                      />
                    );
                  })}
                </div>
                <div className="mt-1 flex justify-between text-[9px] text-brown-light/40" aria-hidden><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
              </>
            ) : (
              <p className="mt-3 text-xs leading-6 text-brown-light/65 dark:text-[#f2ead9]/50">还在观测：攒满约 3 天真实活动后，这里会显示系统学到的你的活跃与安静时段。</p>
            )}
            <Expl className="mt-3" text="只统计你真的在用Fall的信号（打开手腕页、看着页面、亲手发消息），巡检探针与后台任务不计入。夜里的记忆整理（折叠/演变/关系）自动挪到你最安静的时段进行，而且你在线时它们会让路。浅色柱为观测到的安静时段。" />
          </section>
        )}

        <section className="rounded-2xl border border-accent/15 bg-accent/5 p-4 text-[11px] leading-6 text-brown-light/70 dark:text-[#f2ead9]/55">
          <div className="flex items-center gap-2 font-serif text-[13.5px] text-brown dark:text-[#f2ead9]/90"><ShieldCheck size={15} className="text-brown-light/45" /> 推荐接法</div>
          {/* 七八〇批：长说明收进可折叠，文案未改 */}
          <Expl className="mt-2" label="查看接法详情">
            <p>日常推荐保持 Watch Fit 3 配对随身 iPhone：Fall主屏幕 App 收系统通知，华为运动健康负责同步到手表；Android 不用带出门。</p>
            <p className="mt-2">Android/Gadgetbridge 只作为可选调试、快捷回复和开放健康数据的增强路线；只有手表也在 Android 附近并改由 Android 连接时才生效。Android 留在家、手表随你出门时不能隔空接管手表。Gadgetbridge 官方对 Fit 3 标为“多数功能支持”，并支持不经厂商 App 直接配对。iPhone 可以显示通知和震动，但华为官方兼容表明确不支持消息快捷回复；点通知仍可回到原角色聊天。华为 Health Kit 也仍需开发者审核和你的明确授权。</p>
          </Expl>
          {/* 九九一批：安装路径长文也收进折叠（同上「接法详情」款），文案未改 */}
          <Expl className="mt-2" label="Android 桥安装包在哪（可选增强）">
            <p className="rounded-xl border border-accent/15 bg-white/35 backdrop-blur-sm px-3 py-2 dark:bg-white/5">
              用 Android 打开 GitHub 仓库的
              <a className="mx-1 text-accent underline underline-offset-2" href="https://github.com/your-org/Lapis/actions/workflows/wearable-android.yml" target="_blank" rel="noreferrer">Build wearable Android bridge</a>
              → 点最新成功记录 → 页面最下面 Artifacts → 下载 <code>fall-watch-bridge</code> → 解压后安装 <code>app-debug.apk</code>。它是 Android APK，iPhone 本来就装不了，也不需要装。
            </p>
          </Expl>
        </section>
      </>}
    </div>
  );
}
