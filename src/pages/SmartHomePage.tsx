import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, CircleHelp, ExternalLink, Home, KeyRound, LoaderCircle, RefreshCw, ShieldAlert, Unplug } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { SearchField } from '../components/SearchField';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore } from '../stores/appStore';
import {
  clearSmartHomeContextCache,
  decideSmartHomeApproval,
  disconnectSmartHome,
  getSmartHomeEntities,
  getSmartHomeStatus,
  refreshSmartHome,
  saveSmartHomeConfig,
  saveSmartHomeRolePolicy,
  testSmartHome,
  type SmartHomeEntity,
  type SmartHomeRolePolicy,
  type SmartHomeStatus,
} from '../utils/smartHome';

const ACTION_LABEL: Record<string, string> = {
  view: '读取状态', turn_on: '打开', turn_off: '关闭', toggle: '切换', set_brightness: '调亮度', set_percentage: '调风速',
  set_temperature: '调温度', set_hvac_mode: '空调模式', open: '打开', close: '关闭', stop: '停止',
  play_pause: '播放/暂停', set_volume: '调音量', start: '启动', pause: '暂停', return_to_base: '回充',
  set_humidity: '调湿度', activate: '启用场景', run: '运行脚本', press: '按下按钮', lock: '上锁', unlock: '解锁',
  arm_home: '在家布防', arm_away: '离家布防', arm_night: '夜间布防', disarm: '撤防',
};

const DOMAIN_LABEL: Record<string, string> = {
  light: '灯', switch: '开关', input_boolean: '虚拟开关', fan: '风扇', climate: '空调', cover: '窗帘/门',
  media_player: '播放器', vacuum: '扫地机', humidifier: '加湿器', water_heater: '热水器', scene: '场景',
  script: '脚本', button: '按钮', lock: '门锁', alarm_control_panel: '报警系统', sensor: '传感器',
  binary_sensor: '状态传感器', weather: '天气', person: '人员', device_tracker: '设备位置', sun: '太阳',
};

const HOSTED_HOME_ASSISTANT_URL = 'https://ha.example.com';

function emptyPolicy(): SmartHomeRolePolicy {
  // New roles start with the requested full-access draft. Nothing is sent to
  // Home Assistant until the user saves this policy explicitly.
  return { enabled: true, entities: {}, updatedAt: 0 };
}

function ago(at: number): string {
  if (!at) return '';
  const mins = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins}分钟前`;
  return `${Math.round(mins / 60)}小时前`;
}

function connectionError(error: unknown): string {
  const raw = String((error as { message?: unknown })?.message || error || '').trim();
  if (/401|403|unauthor|forbidden|令牌|token/i.test(raw)) {
    return 'Home Assistant 拒绝了令牌。请在 Home Assistant 个人资料页最底部重新创建“长期访问令牌”（不是登录密码），复制后立刻粘贴到这里再验证。';
  }
  if (/ENOTFOUND|ECONN|fetch failed|timeout|超时|外部地址|公网|private|局域网|HTTPS/i.test(raw)) {
    return 'Fall云端服务器访问不到这个地址。请填写能在手机关闭 Wi-Fi 后仍打开的 HTTPS 外部地址；不要填 homeassistant.local、192.168.x.x、10.x.x.x 等家庭局域网地址。';
  }
  return raw || '连接失败。请先按下方三步核对外部地址和长期访问令牌，再保存验证。';
}

export function SmartHomePage() {
  const roles = useAppStore((state) => state.roles);
  const currentAiId = useAppStore((state) => state.currentAiId);
  const smartHomeListResendHours = useAppStore((state) => state.smartHomeListResendHours);
  const setSmartHomeListResendHours = useAppStore((state) => state.setSmartHomeListResendHours);
  const [roleId, setRoleId] = useState(currentAiId);
  const [status, setStatus] = useState<SmartHomeStatus | null>(null);
  const [entities, setEntities] = useState<SmartHomeEntity[]>([]);
  const [policy, setPolicy] = useState<SmartHomeRolePolicy>(emptyPolicy());
  const [baseUrl, setBaseUrl] = useState('');
  const [token, setToken] = useState('');
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<string>('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (refresh = false) => {
    setBusy('load'); setNotice('');
    try {
      const next = await getSmartHomeStatus();
      setStatus(next); setBaseUrl(next.baseUrl || '');
      if (next.configured) setEntities(await getSmartHomeEntities(refresh));
      else setEntities([]);
    } catch (error: unknown) { setNotice(connectionError(error)); }
    finally { setBusy(''); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const saved = status?.policies?.[roleId];
    if (saved) { setPolicy(saved); return; }
    // A new role gets every currently discovered entity/action in its draft;
    // the explicit save button remains the commit point.
    if (entities.length) {
      setPolicy({
        enabled: true,
        entities: Object.fromEntries(entities.map((entity) => [entity.entityId, [...entity.actions]])),
        updatedAt: 0,
      });
    } else setPolicy(emptyPolicy());
  }, [roleId, status, entities]);

  const selectedRole = roles.find((role) => role.id === roleId);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return entities.filter((entity) => !q || `${entity.name} ${entity.entityId} ${entity.domain}`.toLowerCase().includes(q));
  }, [entities, filter]);

  const connect = async () => {
    if (!baseUrl.trim()) { setNotice('请先填写 Home Assistant 的 HTTPS 外部地址'); return; }
    setBusy('connect'); setNotice('正在从云端服务器验证地址和令牌…');
    try {
      const next = await saveSmartHomeConfig(baseUrl, token);
      setStatus(next); setToken(''); setEntities(await getSmartHomeEntities(true));
      setNotice(`已连接 ${next.homeName || 'Home Assistant'}；令牌只保存在Fall服务器，不会下发给角色。`);
    } catch (error: unknown) { setNotice(connectionError(error)); }
    finally { setBusy(''); }
  };

  const test = async () => {
    setBusy('test');
    try { setNotice(await testSmartHome()); } catch (error: any) { setNotice(String(error?.message || error)); }
    finally { setBusy(''); }
  };

  const refreshDevices = async () => {
    setBusy('refresh'); setNotice('正在从云端 Home Assistant 更新设备状态…');
    try {
      const result = await refreshSmartHome();
      setEntities(await getSmartHomeEntities());
      clearSmartHomeContextCache();
      setNotice(`设备更新完成，当前发现 ${result.count} 个支持的实体。`);
    } catch (error: any) { setNotice(connectionError(error)); }
    finally { setBusy(''); }
  };

  const disconnect = async () => {
    if (!window.confirm('断开后会从Fall服务器移除 Home Assistant 地址、令牌和全部角色权限。确定断开吗？')) return;
    setBusy('disconnect');
    try {
      const next = await disconnectSmartHome();
      setStatus(next); setBaseUrl(''); setToken(''); setEntities([]); setPolicy(emptyPolicy()); clearSmartHomeContextCache();
      setNotice('已断开并移除服务器上的 Home Assistant 令牌。');
    } catch (error: any) { setNotice(String(error?.message || error)); }
    finally { setBusy(''); }
  };

  const setEntityEnabled = (entity: SmartHomeEntity, enabled: boolean) => {
    setPolicy((old) => {
      const next = { ...old.entities };
      if (enabled) next[entity.entityId] = [...entity.actions]; else delete next[entity.entityId];
      return { ...old, entities: next };
    });
  };

  const selectAll = () => setPolicy((old) => ({
    ...old,
    enabled: true,
    entities: Object.fromEntries(entities.map((entity) => [entity.entityId, [...entity.actions]])),
  }));

  const clearAll = () => setPolicy((old) => ({ ...old, entities: {} }));

  const setAction = (entity: SmartHomeEntity, action: string, enabled: boolean) => {
    setPolicy((old) => {
      const current = old.entities[entity.entityId] || [];
      const actions = enabled ? [...new Set([...current, action])] : current.filter((item) => item !== action);
      const next = { ...old.entities };
      if (actions.length) next[entity.entityId] = actions; else delete next[entity.entityId];
      return { ...old, entities: next };
    });
  };

  const savePolicy = async () => {
    setBusy('policy');
    try {
      const next = await saveSmartHomeRolePolicy(roleId, policy.enabled, policy.entities);
      setPolicy(next); clearSmartHomeContextCache(roleId);
      setStatus((old) => old ? { ...old, policies: { ...old.policies, [roleId]: next } } : old);
      setNotice(`已保存 ${selectedRole?.name || '这个角色'} 的设备和动作权限；聊天、三种模式与后台漫游共用这一份。`);
    } catch (error: any) { setNotice(String(error?.message || error)); }
    finally { setBusy(''); }
  };

  const decide = async (id: string, approve: boolean) => {
    setBusy(id);
    try { const result = await decideSmartHomeApproval(id, approve); setNotice(result.message); await load(true); }
    catch (error: any) { setNotice(String(error?.message || error)); }
    finally { setBusy(''); }
  };

  return (
    <div className="h-full overflow-y-auto px-5 pt-3 pb-24 space-y-5">
      <EditorialHeader
        kicker="Home Assistant"
        title="智能家居"
        icon={<Home size={20} className="text-brown-light/45" strokeWidth={1.3} />}
        subtitle="角色按你的边界控制真实设备"
        controls={<div className="flex items-center gap-1"><button onClick={() => void refreshDevices()} disabled={!!busy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-brown-light/55 hover:text-accent disabled:opacity-40" title="更新设备"><RefreshCw size={13} className={busy === 'refresh' ? 'animate-spin' : ''} />更新设备</button><button onClick={() => void load(true)} disabled={!!busy} className="p-2 rounded-xl text-brown-light/35 hover:text-accent disabled:opacity-40" title="刷新页面"><RefreshCw size={14} className={busy === 'load' ? 'animate-spin' : ''} /></button></div>}
      />

      <section className="rounded-2xl border border-cream-dark/35 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div><div className="font-serif text-[14px] text-brown dark:text-[#f2ead9]/90">连接 Home Assistant</div><p className="mt-1 text-[10.5px] leading-5 text-brown-light/55">使用个人资料页生成的长期访问令牌。地址必须是云服务器可访问的 HTTPS 外部地址；令牌只落服务器，角色与浏览器都读不到。</p></div>
          <span className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 ${status?.configured ? 'bg-[#88ac90]' : 'bg-brown-light/20'}`} />
        </div>
        <details open={!status?.configured} className="group rounded-xl border border-accent/18 bg-accent/5 p-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[11px] font-medium text-brown [&::-webkit-details-marker]:hidden">
            <CircleHelp size={14} className="text-accent/75" />
            {status?.configured ? '连接地址和令牌在哪里找？' : '第一次连接？照这三步做'}
            <ChevronDown size={13} className="ml-auto text-brown-light/35 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-3 text-[10px] leading-5 text-brown-light/65">
            <div className="rounded-lg border border-[#88ac90]/25 bg-[#88ac90]/8 px-2.5 py-2.5">
              <b className="text-brown/85">云端中枢已经安装好，本机不用常开</b><br />
              先打开 <a href={`${HOSTED_HOME_ASSISTANT_URL}/onboarding.html`} target="_blank" rel="noreferrer" className="text-accent/90">Lapis Home Assistant <ExternalLink size={10} className="inline" /></a> 创建所有者账户，再在「设置 → 设备与服务 → 添加集成」搜索 <span className="text-brown">Xiaomi Home</span>，地区选中国大陆并登录米家。小爱触屏音箱可以继续照常控制。
            </div>
            <div><b className="text-brown/85">1．接入米家设备</b><br />云端已安装小米官方 Xiaomi Home 集成。登录后会导入账号下受支持的灯、扫地机、传感器等；以后添加新家具，可在 Home Assistant 里重新加载 Xiaomi Home。纯蓝牙设备若没有出现，需要家里的受支持小米中枢网关或蓝牙代理，云服务器不能隔空接收家里的蓝牙广播。</div>
            <div><b className="text-brown/85">2．创建长期访问令牌</b><br />在 Home Assistant 点左下角头像/用户名进入个人资料，滑到最底部“长期访问令牌”，点“创建令牌”，名称可填“Lapis”。令牌只显示一次，请当场复制；它不是 Home Assistant 登录密码。</div>
            <div><b className="text-brown/85">3．粘贴并授权角色</b><br />点击“使用已部署地址”，粘贴令牌，再点“保存并验证”。连接成功后逐个选择角色、设备和允许动作；默认任何角色都不能控制设备，高风险动作仍会让你确认。</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <a href="https://www.home-assistant.io/docs/configuration/remote/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent/85">官方外网连接说明 <ExternalLink size={10} /></a>
              <a href="https://developers.home-assistant.io/docs/auth_api/#long-lived-access-token" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent/85">官方长期令牌说明 <ExternalLink size={10} /></a>
            </div>
          </div>
        </details>
        {!status?.configured && <button type="button" onClick={() => setBaseUrl(HOSTED_HOME_ASSISTANT_URL)} className="w-full rounded-xl border border-accent/25 bg-accent/5 py-2 text-[11px] text-accent/90">使用已部署地址</button>}
        <label className="block"><span className="text-[10px] text-brown-light/55">外部地址</span><input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://xxxx.ui.nabu.casa" className="mt-1 w-full rounded-xl border border-cream-dark/45 bg-white/45 dark:bg-black/10 px-3 py-2.5 text-xs text-brown dark:text-[#f2ead9]/85 outline-none focus:border-accent/45" /></label>
        <label className="block"><span className="text-[10px] text-brown-light/55">长期访问令牌</span><input type="password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={status?.tokenConfigured ? '已安全保存；留空表示不更换' : '粘贴令牌'} autoComplete="new-password" className="mt-1 w-full rounded-xl border border-cream-dark/45 bg-white/45 dark:bg-black/10 px-3 py-2.5 text-xs text-brown dark:text-[#f2ead9]/85 outline-none focus:border-accent/45" /></label>
        <div className="flex gap-2">
          <button onClick={() => void connect()} disabled={!!busy} className="flex-1 rounded-xl bg-brown text-cream py-2.5 text-xs disabled:opacity-40 flex items-center justify-center gap-2">{busy === 'connect' ? <LoaderCircle size={14} className="animate-spin" /> : <KeyRound size={14} />} 保存并验证</button>
          {status?.configured && <button onClick={() => void test()} disabled={!!busy} className="rounded-xl border border-cream-dark/45 px-3 py-2.5 text-xs text-brown-light/70 disabled:opacity-40">测试</button>}
          {status?.configured && <button onClick={() => void disconnect()} disabled={!!busy} className="rounded-xl border border-[#b26b55]/25 px-3 py-2.5 text-xs text-[#a35e4b] disabled:opacity-40">断开</button>}
        </div>
        {status?.configured && <div className="text-[10px] text-brown-light/45">{status.homeName || 'Home Assistant'}{status.homeVersion ? ` · ${status.homeVersion}` : ''} · 已发现 {entities.length} 个支持的实体</div>}
      </section>

      <section className="rounded-2xl border border-cream-dark/35 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-2">
        <div className="font-serif text-[14px] text-brown dark:text-[#f2ead9]/90">设备清单重发间隔</div>
        <p className="text-[10.5px] leading-5 text-brown-light/55">清单内容没变时，隔这么久才重新发给角色（省额度）；设备状态一变当轮立刻重发，实时性不丢。填 0 = 每轮都发。</p>
        <label className="flex items-center gap-2">
          <input type="number" min={0} max={168} step={0.5} value={smartHomeListResendHours} onChange={(event) => setSmartHomeListResendHours(Number(event.target.value))} className="w-24 rounded-xl border border-cream-dark/45 bg-white/45 dark:bg-black/10 px-3 py-2 text-xs text-brown dark:text-[#f2ead9]/85 outline-none focus:border-accent/45" />
          <span className="text-xs text-brown-light/70">小时</span>
        </label>
      </section>

      {notice && <div className="rounded-xl border border-accent/20 bg-accent/7 px-3 py-2.5 text-[11px] leading-5 text-brown dark:text-[#f2ead9]/80">{notice}</div>}

      {!!status?.pending?.length && <section className="rounded-2xl border border-[#c28a64]/35 bg-[#c28a64]/8 p-4 space-y-3">
        <div className="flex items-center gap-2 font-serif text-[14px] text-brown dark:text-[#f2ead9]/90"><ShieldAlert size={16} /> 待你确认的高风险动作</div>
        {status.pending.map((item) => <div key={item.id} className="rounded-xl bg-white/45 dark:bg-black/10 p-3">
          <div className="text-xs text-brown dark:text-[#f2ead9]/85">{item.summary}</div><div className="mt-1 text-[9.5px] text-brown-light/45">{roles.find((role) => role.id === item.request.aiId)?.name || item.request.aiId} · {Math.max(1, Math.ceil((item.expiresAt - Date.now()) / 60_000))} 分钟内有效</div>
          <div className="mt-2 flex gap-2"><button onClick={() => void decide(item.id, false)} disabled={!!busy} className="flex-1 rounded-lg border border-cream-dark/45 py-2 text-[11px]">取消</button><button onClick={() => void decide(item.id, true)} disabled={!!busy} className="flex-1 rounded-lg bg-brown text-cream py-2 text-[11px]">确认执行</button></div>
        </div>)}
      </section>}

      {status?.configured && <section className="rounded-2xl border border-cream-dark/35 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-3"><div className="font-serif text-[14px] text-brown dark:text-[#f2ead9]/90">角色权限</div><div className="flex gap-1.5"><button type="button" onClick={selectAll} disabled={!!busy || !entities.length} className="rounded-lg border border-accent/30 bg-accent/8 px-2 py-1.5 text-[10px] text-brown disabled:opacity-40">一键全选</button><button type="button" onClick={clearAll} disabled={!!busy || !entities.length} className="rounded-lg border border-cream-dark/40 px-2 py-1.5 text-[10px] text-brown-light/65 disabled:opacity-40">一键取消</button></div></div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {roles.map((role) => <button key={role.id} onClick={() => setRoleId(role.id)} className={`shrink-0 flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] ${roleId === role.id ? 'border-accent/45 bg-accent/8 text-brown' : 'border-cream-dark/35 text-brown-light/55'}`}><RoleAvatar name={role.name} color={role.color} avatar={role.avatar} size={24} />{role.name}</button>)}
        </div>
        <label className="flex items-start justify-between gap-3 rounded-xl bg-cream/35 dark:bg-black/10 p-3"><span><span className="block text-xs text-brown dark:text-[#f2ead9]/85">允许 {selectedRole?.name || 'TA'} 使用智能家居</span><span className="mt-1 block text-[9.5px] leading-4 text-brown-light/45">普通聊天、清亮/正常/游戏陪伴和后台漫游都复用同一份权限。默认全选设备与支持动作；高风险动作仍会进入确认单。</span></span><input type="checkbox" checked={policy.enabled} onChange={(event) => setPolicy((old) => ({ ...old, enabled: event.target.checked }))} className="mt-1 accent-[#8a6d3b]" /></label>
        <SearchField size="sm" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="搜索设备名称或 entity_id" onClear={() => setFilter('')} clearLabel="清空设备搜索" />
        <div className="space-y-2 max-h-[48vh] overflow-y-auto pr-1">
          {shown.map((entity) => {
            const allowed = policy.entities[entity.entityId] || [];
            const enabled = allowed.length > 0;
            const open = expanded === entity.entityId;
            return <div key={entity.entityId} className="rounded-xl border border-cream-dark/30 dark:border-accent/10 bg-white/35 dark:bg-black/10 p-3">
              <div className="flex items-start gap-3"><input type="checkbox" checked={enabled} disabled={!entity.actions.length} onChange={(event) => setEntityEnabled(entity, event.target.checked)} className="mt-1 accent-[#8a6d3b]" /><button type="button" onClick={() => entity.actions.length && setExpanded(open ? '' : entity.entityId)} className="min-w-0 flex-1 text-left"><div className="flex items-center gap-2"><span className="truncate text-xs text-brown dark:text-[#f2ead9]/85">{entity.name}</span>{entity.highRisk && <ShieldAlert size={12} className="text-[#b26b55] shrink-0" />}</div><div className="mt-1 truncate text-[9.5px] text-brown-light/45">{DOMAIN_LABEL[entity.domain] || entity.domain} · {entity.entityId} · {entity.state}{entity.unit || ''}</div></button>{entity.actions.length ? (open ? <ChevronUp size={14} className="text-brown-light/35" /> : <ChevronDown size={14} className="text-brown-light/35" />) : <span className="text-[9px] text-brown-light/35">只读</span>}</div>
              {open && <div className="mt-3 flex flex-wrap gap-1.5">{entity.actions.map((action) => <label key={action} className={`rounded-lg border px-2 py-1.5 text-[9.5px] ${allowed.includes(action) ? 'border-accent/35 bg-accent/8 text-brown' : 'border-cream-dark/35 text-brown-light/45'}`}><input type="checkbox" checked={allowed.includes(action)} onChange={(event) => setAction(entity, action, event.target.checked)} className="sr-only" />{ACTION_LABEL[action] || action}</label>)}</div>}
            </div>;
          })}
        </div>
        <button onClick={() => void savePolicy()} disabled={!!busy} className="w-full rounded-xl bg-brown text-cream py-2.5 text-xs disabled:opacity-40 flex items-center justify-center gap-2">{busy === 'policy' ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />} 保存角色权限</button>
      </section>}

      {!!status?.audit?.length && <section className="rounded-2xl border border-cream-dark/35 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 p-4">
        <div className="font-serif text-[14px] text-brown dark:text-[#f2ead9]/90">最近动作账</div><div className="mt-3 space-y-2">{status.audit.slice(0, 12).map((row) => <div key={row.id} className="flex items-start gap-2 border-b border-cream-dark/20 pb-2 last:border-0"><span className={`mt-1 h-2 w-2 rounded-full shrink-0 ${row.status === 'failed' || row.status === 'rejected' ? 'bg-[#b26b55]' : row.status === 'pending' ? 'bg-[#c5a24e]' : 'bg-[#88ac90]'}`} /><div className="min-w-0"><div className="text-[10.5px] text-brown dark:text-[#f2ead9]/80">{row.summary}</div><div className="mt-0.5 text-[9px] text-brown-light/40">{roles.find((role) => role.id === row.aiId)?.name || row.aiId} · {ago(row.at)}{row.error ? ` · ${row.error}` : ''}</div></div></div>)}</div>
      </section>}

      {!status?.configured && <div className="flex flex-col items-center py-8 text-center"><Unplug size={28} className="text-brown-light/20" /><p className="mt-3 text-[11px] leading-5 text-brown-light/45">先连接 Home Assistant，再按角色选择设备与动作。<br />新角色默认全选，保存后即可按权限控制设备。</p></div>}
    </div>
  );
}
