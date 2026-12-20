import { useEffect, useState } from 'react';
import { useAppStore } from '../stores/appStore';
import { alarmJson, playAlarmSound, rememberAlarmPolicy, manualAlarmSource, confirmManualAlarm, type AlarmStatus, type AlarmTestRingResult } from '../utils/roleAlarms';
import { enableIphoneWearablePush, getIphonePushClientState, pushDeviceId } from '../utils/wearable';

const empty: AlarmStatus = { policies: [], alarms: [], occurrences: [] };
const labels: Record<string, string> = { running: '正在投递', accepted: '通知服务已接受，设备是否响铃待确认', failed: '没有投递成功，请检查手机通知', unknown: '投递结果未知，没有自动重复发送', missed: '停机期间错过，没有补发', cancelled: '已取消' };
export default function RoleAlarmPanel() {
  const roles = useAppStore(s => s.roles);
  const [aiId, setAiId] = useState(roles[0]?.id || '');
  const [state, setState] = useState<AlarmStatus>(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [testNotice, setTestNotice] = useState('');
  const [title, setTitle] = useState('');
  const [localAt, setLocalAt] = useState('');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [sound, setSound] = useState('bell');
  const [snoozeMinutes, setSnooze] = useState(10);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const policies = Array.isArray(state?.policies) ? state.policies : [];
  const alarms = Array.isArray(state?.alarms) ? state.alarms : [];
  const occurrences = Array.isArray(state?.occurrences) ? state.occurrences : [];
  const policy = policies.find(p => p.aiId === aiId);
  const refresh = async () => {
    const value = await alarmJson<AlarmStatus>();
    const safeVal: AlarmStatus = {
      ...empty,
      ...(value && typeof value === 'object' ? value : {}),
      policies: Array.isArray(value?.policies) ? value.policies : [],
      alarms: Array.isArray(value?.alarms) ? value.alarms : [],
      occurrences: Array.isArray(value?.occurrences) ? value.occurrences : [],
    };
    setState(safeVal);
    rememberAlarmPolicy(safeVal);
  };
  const run = async (job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await job(); await refresh(); } catch (e: any) { setError(e?.message || '操作未确认，请刷新核对后再试'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh().catch(() => setError('闹钟记录暂时没有读到，请刷新')); }, []);
  useEffect(() => {
    void getIphonePushClientState().then(p => setNotice(p.subscribed ? '本设备已订阅系统通知' : p.supported ? '本设备尚未订阅系统通知，请点下方开启' : '此入口不支持后台系统通知；iPhone请从主屏幕Fall图标进入')).catch(() => setNotice('通知状态暂未确认'));
  }, []);
  const sendTestRing = () => void run(async () => {
    setTestNotice('');
    const reply = await alarmJson<{ result: AlarmTestRingResult }>('/test-ring', { sound, deviceId: pushDeviceId() });
    const r = reply.result;
    if (r?.barkDelivered) setTestNotice('已发出 30 秒后台测试响铃（Bark 已受理），可锁屏确认声音。');
    else if (r?.barkConfigured && r.barkOutcome === 'unknown') setTestNotice('Bark 响铃结果未知，请留意手机通知；15 秒后可再测。');
    else if (r?.barkConfigured) setTestNotice('Bark 后台响铃投递失败，请核对「设置→通知与自动化」里的 Bark 钥匙。');
    else if ((r?.webDelivered ?? 0) > 0) setTestNotice('未配置 Bark；已通过本设备系统通知试发（仅系统提示音）。');
    else setTestNotice('未检测到后台推送通道：请先在「设置→通知与自动化」配置 Bark 钥匙，或开启本设备通知。');
  });
  return <section aria-label="角色闹钟" className="glass-v4 rounded-2xl p-4 space-y-3 text-[13px] text-brown">
    <div className="flex justify-between"><b>角色闹钟 · 到点提醒</b><button disabled={busy} className="text-accent" onClick={() => void run(refresh)}>刷新</button></div>
    <p className="text-[12px] text-brown-light">服务器到点触发：开着页面会循环播自选铃声；关页面或锁屏时通过已配 Bark 连续响约 30 秒（受专注模式与网络影响，重要起床仍建议同时设系统时钟）。</p>
    <p role="status">{notice}</p>
    {state.barkConfigured !== undefined && <p role="status" className="text-[12px] text-brown-light">
      {state.barkConfigured ? '后台持续响铃（Bark 30秒）：已就绪' : '后台持续响铃（Bark 30秒）：未配置（在「设置→通知与自动化」填 Bark 钥匙即可在关页面/锁屏后响铃）'}
    </p>}
    <div className="flex flex-wrap gap-4">
      <button type="button" disabled={busy} className="text-accent underline" onClick={() => void run(async () => {
        playAlarmSound(sound, { loop: false });
        const r = await enableIphoneWearablePush();
        if (!r.ok) throw new Error(r.error || '通知没有开启，请再次点击');
        setNotice('本设备已订阅系统通知');
      })}>开启本设备通知</button>
      <button type="button" disabled={busy} className="text-accent underline" onClick={sendTestRing}>测试后台响铃（30秒）</button>
    </div>
    {testNotice && <p role="status" className="text-[12px] text-accent">{testNotice}</p>}
    <label className="block">角色 <select aria-label="闹钟角色" value={aiId} onChange={e => setAiId(e.target.value)} className="bg-transparent border rounded p-1">{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
    <label className="flex items-center gap-2"><input type="checkbox" disabled={busy || !aiId} checked={!!policy?.enabled} onChange={e => {
      const enabled = e.target.checked;
      void run(async () => { if (enabled) playAlarmSound(sound, { loop: false }); await alarmJson('/policy', { aiId, enabled, timezone, deviceId: pushDeviceId() }); });
    }} />允许这个角色在私聊、漫游中设置提醒</label>
    {policy?.enabled && (policy.timezone !== timezone || policy.deviceId !== pushDeviceId()) && <p>当前授权属于另一设备或时区（{policy.timezone}）。切换设备会取消旧的未响提醒；请关闭后在本设备重新开启。</p>}
    <form className="space-y-2" onSubmit={e => {
      e.preventDefault();
      void run(async () => {
        const { line } = await alarmJson<{ line: string }>(`/context?aiId=${encodeURIComponent(aiId)}`);
        const ticket = line.match(/\[闹钟:([^|]+)/)?.[1]; if (!ticket) throw new Error('请先开启该角色权限');
        const input = { title, localAt, timezone, weekdays: [...weekdays].sort(), sound, snoozeMinutes };
        const sourceId = manualAlarmSource(aiId, input);
        await alarmJson('/create', { aiId, sourceId, ticket, input });
        confirmManualAlarm(aiId, sourceId); setTitle('');
      });
    }}>
      <label className="block">内容 <input required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} className="w-full bg-transparent border rounded p-2" /></label>
      <label className="block">首次日期和时间 <input required type="datetime-local" value={localAt} onChange={e => setLocalAt(e.target.value)} className="w-full bg-transparent border rounded p-2" /></label>
      <p className="text-[11px] text-brown-light">时区：{timezone}；重复提醒保持当地时间，夏令时不存在的时刻跳过、重复时刻只提醒一次。</p>
      <fieldset className="flex flex-wrap gap-2"><legend>重复（不选为单次）</legend>{['日', '一', '二', '三', '四', '五', '六'].map((name, d) => <label key={d}><input type="checkbox" checked={weekdays.includes(d)} onChange={e => setWeekdays(e.target.checked ? [...weekdays, d] : weekdays.filter(x => x !== d))} />周{name}</label>)}</fieldset>
      <label>前台铃声 <select value={sound} onChange={e => setSound(e.target.value)} className="bg-transparent border rounded p-1"><option value="bell">清铃</option><option value="soft">轻柔</option><option value="bright">明亮</option></select></label>{' '}
      <button type="button" className="text-accent" onClick={() => playAlarmSound(sound, { loop: false })}>试听</button>
      <label className="block">稍后提醒（分钟） <input type="number" min={1} max={120} required value={snoozeMinutes} onChange={e => setSnooze(Number(e.target.value))} className="w-20 bg-transparent border rounded p-1" /></label>
      <button disabled={busy || !policy?.enabled || policy.timezone !== timezone || policy.deviceId !== pushDeviceId()} className="text-accent underline">{busy ? '正在核对…' : '保存提醒'}</button>
    </form>
    {error && <p role="alert" className="text-rose-warm">{error}</p>}
    {Array.isArray(state?.failures) && state.failures.filter(f => f.aiId === aiId).slice(-3).map(f => <p key={f.sourceId} role="status">{new Date(f.at).toLocaleString()} · {f.message}</p>)}
    {alarms.filter(a => a.aiId === aiId && a.state === 'active').map(a => <div key={a.id} className="border-t pt-2">
      <p>{a.title} · {new Date(a.nextAt).toLocaleString()} {a.weekdays?.length ? '（重复）' : ''}</p>
      <button disabled={busy} className="text-accent" onClick={() => void run(() => alarmJson('/cancel', { id: a.id }))}>取消这条提醒</button>
    </div>)}
    {occurrences.filter(o => o.aiId === aiId).slice(-10).reverse().map(o => <div key={o.id} className="border-t pt-2 text-[12px]">
      <p>{o.title} · {new Date(o.dueAt).toLocaleString()} · {o.shownAt ? 'App已显示' : labels[o.state] || o.state}</p>
      {!['cancelled', 'missed'].includes(o.state) && !o.snoozedId && Date.now() - o.dueAt < 86400_000 && <button disabled={busy} className="text-accent" onClick={() => void run(() => alarmJson('/snooze', { id: o.id }))}>稍后再提醒</button>}
    </div>)}
  </section>;
}
