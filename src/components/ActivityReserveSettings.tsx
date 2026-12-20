import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { getAppAccessKey } from '../utils/appKey';
import { ROAM_GROUP_CARD, ROAM_GROUP_HEAD, ROAM_GROUP_ROW, ROAM_GROUP_SUMMARY, ROAM_GROUP_TITLE } from './roamSettingsLayout';

type Provider = 'claude' | 'gpt' | 'api';
type Settings = { total: number; group: number; xhs: number; phone: number };
const fields = [['total', '漫游总预留额度'], ['group', '角色自主群聊'], ['xhs', '小红书'], ['phone', '玩手机']] as const;
export function ActivityReserveSettings({ provider }: { provider: Provider }) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<Provider, Settings> | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const pending = useRef<Partial<Record<Provider, Partial<Settings>>>>({});
  const request = async (body?: unknown) => {
    const r = await fetch('/api/activity-reserve', { method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-app-key': getAppAccessKey() },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || '预留额度读取失败'); return d;
  };
  useEffect(() => { let active = true; request().then(d => { if (active) setValues(d.settings); })
    .catch(e => { if (active) setNote(e.message); }); return () => { active = false; }; }, []);
  const flush = async () => {
    if (busy.current) return;
    busy.current = true; setSaving(true); setNote('正在保存…');
    try {
      for (;;) {
        const target = (Object.keys(pending.current) as Provider[])[0];
        if (!target) break;
        const patch = pending.current[target]!;
        delete pending.current[target];
        try { await request({ provider: target, settings: patch }); }
        catch (error) { pending.current[target] = { ...patch, ...pending.current[target] }; throw error; }
      }
      setNote('已保存到服务器');
    } catch (e) { setNote(`${e instanceof Error ? e.message : '保存失败'}，请重试保存`); }
    finally { busy.current = false; setSaving(false); }
  };
  const save = (field: keyof Settings, value: number) => {
    if (!values) return;
    setValues(old => old ? { ...old, [provider]: { ...old[provider], [field]: value } } : old);
    pending.current[provider] = { ...pending.current[provider], [field]: value };
    void flush();
  };
  // 一〇一七批·B1：头部/卡片与漫游页「这趟可以做什么」「出门时的附加能力」同款（roamSettingsLayout），只改排版。
  const total = provider !== 'api' ? values?.[provider]?.total : undefined;
  return <div className="space-y-2">
    <button onClick={() => setOpen(v => !v)} aria-expanded={open} className={ROAM_GROUP_HEAD}>
      <span className={ROAM_GROUP_TITLE}>{provider === 'claude' ? '克劳德' : provider === 'gpt' ? 'GPT' : 'API'}预留额度{provider !== 'api' && ' · 5小时'}</span>
      <span className={ROAM_GROUP_SUMMARY}>
        {typeof total === 'number' ? `总线 ${total}%` : provider === 'api' ? '按实际用量' : ''}
        <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </span>
    </button>
    {open && <div data-roam-settings-card="reserve" className={`${ROAM_GROUP_CARD} animate-fade-in`}>
      <div className={`${ROAM_GROUP_ROW} space-y-3`}>
      {provider === 'api' ? <p className="text-[11px] text-brown-light/65">此 API 没有统一的官方百分比余额，无法使用百分比预留线；按实际 token 或调用次数记账，不把它换算成虚假百分比。</p>
        : fields.map(([field, label]) => <label key={field} className="block text-[11px] text-brown-light/70">
          <span className="flex items-baseline justify-between"><span className="text-[12px] text-brown/80">{label}</span><span className="font-mono text-[10.5px]">{values?.[provider][field] ?? '…'}%</span></span>
          <input type="range" min={0} max={100} step={1} value={values?.[provider][field] ?? 25}
            aria-label={label} disabled={!values} onChange={e => save(field, Number(e.target.value))} className="w-full h-1 accent-accent" />
        </label>)}
      </div>
      <div className={`${ROAM_GROUP_ROW} space-y-1.5`}>
      <p className="text-[10px] leading-relaxed text-brown-light/60">第一条优先级最高。漫游中的群聊、小红书、玩手机分别遵守总线和各自预留线；花园游戏只遵守总线，没有回合上限。私聊发起的活动不受这些预留线限制，可手动结束。官方读数有延迟，单轮可能跨过预留线；暂时读不到时不冒充零余额。</p>
      {note && <p role="status" className="text-[10px] text-brown-light/60">{note}</p>}
      {!saving && Object.keys(pending.current).length > 0 && <button type="button" onClick={() => void flush()} className="text-[11px] text-accent-dim">重试保存</button>}
      </div>
    </div>}
  </div>;
}
