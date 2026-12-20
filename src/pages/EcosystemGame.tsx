import { useEffect, useState } from 'react';
import { FlaskConical, RotateCcw, Play, Pause, StepForward, History } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useEcosystem, savedEcoSnapshot, type EcoRole } from '../stores/ecosystemStore';
import { SPECIES } from '../utils/ecosystem';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { ModeSwitch, AutoChip, useAutoLoop, type PlayMode } from '../components/AutoPlayKit';
import { autoEcoStep } from '../utils/autoPlay';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { sessionEcho } from '../utils/gameMilestone';

export function EcosystemGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useEcosystem();
  const activeRole = roles.find((r) => r.id === st.aiId);
  // 我玩 / 让TA玩：auto 时 TA 自己决定投放什么并推进时间(系统AI决策，失败回退启发式)
  const [mode, setMode] = useState<PlayMode>('me');
  const [paused, setPaused] = useState(false);

  // 二〇五一批：离开页面=挂起不弃档（原来这里直接 reset()，切页/更新重载整瓶清零零提示）。
  useEffect(() => () => useEcosystem.getState().suspend(), []);
  // 自动播放：running 时每 1.2s 前进一回合
  useEffect(() => {
    if (!st.running) return;
    const id = setInterval(() => useEcosystem.getState().tick(), 1200);
    return () => clearInterval(id);
  }, [st.running]);
  useAutoLoop(mode === 'auto' && !paused && st.phase === 'play', autoEcoStep);

  const resolveConn = (r: any): EcoRole['conn'] => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
    return undefined;
  };
  const buildEcoRole = (r: any): EcoRole => ({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: resolveConn(r) });
  // 二七九〇批：开瓶带上一局一取的往局回忆（冻结进本瓶随档存续；失败=空开局照常，2.5秒闸不卡开局）
  const start = async (r: any) => { const echo = await sessionEcho(r.id).catch(() => ''); setPaused(false); st.startGame({ ...buildEcoRole(r), echo: echo || undefined }); };
  // 续瓶：存档只记 aiId，人设与通道恢复时从当前角色表重建（存档里刻意不带钥匙）；echo 由 store 从存档还原。角色已删则不显示。
  const saved = st.phase === 'idle' ? savedEcoSnapshot() : null;
  const savedRole = saved ? roles.find((r) => r.id === saved.aiId) : undefined;
  const resume = () => { if (savedRole) { setPaused(false); st.resume(buildEcoRole(savedRole)); } };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><FlaskConical size={18} className="text-mint" /> 瓶中生态 · 谁来看</h2>
        <Expl text="往瓶子里投放水藻·小鱼·大鱼，看它们自己按食物链吃与被吃、繁衍或崩溃。你只管投放和推进时间，规律会自己涌现。出大事时（灭绝/爆发）TA 会感慨一句。任何角色都能看。" />
        {saved && savedRole && (
          <button onClick={resume} className="w-full page-card flex items-center gap-3 py-3 px-4 hover:ring-2 hover:ring-mint active:scale-[0.98] transition-all text-left">
            <History size={18} className="text-mint shrink-0" />
            <div className="min-w-0">
              <div className="text-[13px] text-brown font-medium">继续上一瓶 · 第 {saved.pond.tick} 回合</div>
              <div className="text-[11px] text-brown-light/55 truncate">和「{savedRole.name}」一起看的那瓶还在：藻{saved.pond.algae}·小鱼{saved.pond.small}·大鱼{saved.pond.big}</div>
              {saved.history?.[0] && <div className="text-[10px] text-brown-light/45 truncate">上回大事：第 {saved.history[0].tick} 回合 {saved.history[0].text}</div>}
            </div>
          </button>
        )}
        <ModeSwitch mode={mode} onChange={setMode} />
        {roles.length === 0 ? (
          <div className="page-card text-[12px] text-brown-light/60 py-6 text-center">还没有角色，先去「角色」建一个。</div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {roles.map((r) => (
              <button key={r.id} onClick={() => start(r)} className="page-card flex flex-col items-center gap-1.5 py-3 hover:ring-2 hover:ring-mint active:scale-[0.98] transition-all">
                <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={36} />
                <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const p = st.pond;
  const maxVal = { algae: 120, small: 120, big: 60 };

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-brown-light/50">第 {p.tick} 回合</span>
          <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-mint"><RotateCcw size={12} /> 换人/重来</button>
        </div>
      </div>

      {/* 让TA玩：自动代打小控件 */}
      {mode === 'auto' && (
        <div className="flex justify-center mt-2 shrink-0">
          <AutoChip name={st.name} paused={paused} onPause={() => setPaused((p) => !p)} onTakeOver={() => setMode('me')} />
        </div>
      )}

      {/* 瓶子 */}
      <div className="mt-4 rounded-3xl p-4 shrink-0" style={{ background: 'linear-gradient(180deg,#e4f0ea,#cfe6dc)' }}>
        {SPECIES.map((sp) => {
          const v = p[sp.key];
          const pct = Math.min(100, (v / (maxVal as any)[sp.key]) * 100);
          return (
            <div key={sp.key} className="mb-3 last:mb-0">
              <div className="flex items-center gap-2 text-[12px] text-[#2c4a40] mb-1">
                <span className="text-base">{sp.emoji}</span><span>{sp.name}</span>
                <span className="text-[10px] text-[#2c4a40]/50">{sp.role}</span>
                <span className="ml-auto font-mono font-medium">{v}</span>
              </div>
              <div className="h-2.5 rounded-full bg-white/50 overflow-hidden"><div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: sp.key === 'algae' ? '#7bab6a' : sp.key === 'small' ? '#5a9ac0' : '#8a6a9a' }} /></div>
            </div>
          );
        })}
      </div>

      {/* 事件 + 台词 */}
      <div className="flex-1 flex flex-col items-center justify-center gap-2 py-2">
        {st.event && <div className="text-[12px] text-mint bg-mint/10 rounded-full px-3 py-1">🔔 {st.event}</div>}
        {(st.say || st.thinking) && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-cream-dark/15 max-w-[88%]">
            <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={22} />
            <span className="text-[12px] text-brown truncate">{st.thinking ? '看着看着…' : `“${st.say}”`}</span>
          </div>
        )}
        {!st.event && !st.say && !st.thinking && <div className="text-[11px] text-brown-light/35">投放物种，然后推进时间看变化</div>}
        {/* 瓶史：auto模式1.2秒一拍事件转瞬即逝，这里留一份近几条大事的流水（新→旧） */}
        {st.history.length > 0 && (
          <div className="w-full max-w-[88%] mt-1 space-y-0.5">
            {st.history.slice(0, 4).map((h, i) => (
              <div key={`${h.tick}-${i}`} className={`text-[10px] truncate text-center ${i === 0 ? 'text-brown-light/55' : 'text-brown-light/35'}`}>第 {h.tick} 回合 · {h.text}</div>
            ))}
          </div>
        )}
      </div>

      {/* 投放 */}
      <div className="grid grid-cols-3 gap-2 shrink-0">
        {SPECIES.map((sp) => (
          <button key={sp.key} onClick={() => st.seed(sp.key)} className="py-2.5 rounded-xl bg-white/70 dark:bg-[#1c1a17]/60 text-[12px] text-brown border border-cream-dark/25 active:scale-[0.97] transition-all">投{sp.emoji}{sp.name}</button>
        ))}
      </div>
      <div className="flex gap-2 mt-2 shrink-0">
        <button onClick={() => st.tick()} disabled={st.running} className="flex-1 py-3 rounded-2xl bg-cream-dark/25 dark:bg-[#252220] text-brown text-[13px] font-medium active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-1.5"><StepForward size={15} /> 前进一回合</button>
        <button onClick={() => st.toggleRun()} disabled={mode === 'auto'} className={`flex-1 py-3 rounded-2xl text-white text-[13px] font-medium shadow active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-1.5 ${st.running ? 'bg-rose-warm/85' : 'bg-gradient-to-r from-mint to-sky'}`}>
          {st.running ? <><Pause size={15} /> 暂停</> : <><Play size={15} /> 自动演化</>}
        </button>
      </div>
    </div>
  );
}
