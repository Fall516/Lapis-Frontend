import { useEffect, useState, useRef } from 'react';
import { alarmJson, armAlarmAudioUnlock, playAlarmSound, stopAlarmSound, type AlarmOccurrence, type AlarmStatus } from '../utils/roleAlarms';
import { pushDeviceId } from '../utils/wearable';

export function RoleAlarmFeedback() {
  const [current, setCurrent] = useState<(AlarmOccurrence & { token: string }) | null>(null);
  const presenting = useRef(false);
  const [error, setError] = useState('');
  const [soundBlocked, setSoundBlocked] = useState(false);
  useEffect(() => {
    let disposed = false, fetching = false;
    const seen = new Set<string>();
    const disarmAudio = armAlarmAudioUnlock?.();
    const check = async () => {
      if (disposed || fetching || presenting.current || document.visibilityState !== 'visible') return;
      try { if (localStorage.getItem('pgy-role-alarm-enabled') !== '1') return; } catch { return; }
      fetching = true;
      try {
        const status = await alarmJson<AlarmStatus>();
        if (disposed || document.visibilityState !== 'visible') return;
        const item = status.occurrences.find(o => !o.shownAt && !seen.has(o.id) && o.deviceId === pushDeviceId()
          && !['cancelled', 'missed'].includes(o.state) && Date.now() - o.dueAt <= 5 * 60_000);
        if (item) {
          const claim = await alarmJson<{ result: { claimed: boolean; token?: string } }>('/claim', { id: item.id, deviceId: pushDeviceId() });
          const token = claim.result?.token;
          if (!claim.result?.claimed || !token) return;
          if (disposed || document.visibilityState !== 'visible') {
            await alarmJson('/release', { id: item.id, deviceId: pushDeviceId(), token }); return;
          }
          seen.add(item.id); presenting.current = true; setCurrent({ ...item, token });
        }
      } catch { /* No model retry; system push continues independently. */ }
      finally { fetching = false; }
    };
    const onPush = () => { void check(); };
    document.addEventListener('visibilitychange', onPush);
    window.addEventListener('pgy-role-alarm-policy', onPush);
    navigator.serviceWorker?.addEventListener('message', onPush);
    const timer = setInterval(onPush, 15_000); void check();
    return () => { disposed = true; clearInterval(timer); disarmAudio?.(); stopAlarmSound?.(); document.removeEventListener('visibilitychange', onPush); window.removeEventListener('pgy-role-alarm-policy', onPush); navigator.serviceWorker?.removeEventListener('message', onPush); };
  }, []);
  useEffect(() => {
    if (!current || document.visibilityState !== 'visible') return;
    let active = true;
    setSoundBlocked(false);
    void alarmJson<{ result: { shown: boolean } }>('/shown', { id: current.id, deviceId: pushDeviceId(), token: current.token }).then(reply => {
      if (!active) return;
      if (!reply.result?.shown) { presenting.current = false; setCurrent(null); return; }
      if (document.visibilityState === 'visible') {
        const started = playAlarmSound(current.sound, {
          loop: true,
          maxMs: 90_000,
          onBlocked: () => { if (active) setSoundBlocked(true); },
        });
        if (started === false) setSoundBlocked(true);
      }
    }).catch(() => { if (active) setError('显示回执暂未确认；可手动播放铃声，或到通知流核对。'); });
    return () => { active = false; stopAlarmSound?.(); };
  }, [current]);
  const dismiss = () => { stopAlarmSound?.(); setSoundBlocked(false); presenting.current = false; setCurrent(null); setError(''); window.dispatchEvent(new Event('pgy-role-alarm-policy')); };
  if (!current) return null;
  return <aside role="alert" aria-label="到点提醒" className="fixed top-14 inset-x-4 z-[200] glass-v4 rounded-2xl p-4 shadow-xl text-brown space-y-2">
    <b>角色闹钟</b><p>{current.title}</p>
    <div className="flex gap-4 text-accent"><button onClick={() => {
      setSoundBlocked(false);
      const started = playAlarmSound(current.sound, { loop: true, maxMs: 90_000, onBlocked: () => setSoundBlocked(true) });
      if (started === false) setSoundBlocked(true);
    }}>播放铃声</button>
      <button onClick={() => { stopAlarmSound?.(); void alarmJson('/snooze', { id: current.id }).then(dismiss).catch((e: any) => setError(e.message)); }}>稍后提醒</button>
      <button onClick={dismiss}>知道了</button></div>
    {soundBlocked && <p role="status" className="text-[12px]">系统暂静音，点「播放铃声」即可发声。</p>}
    {error && <p role="status">{error}</p>}
  </aside>;
}
