import { useEffect, useState } from 'react';
import { Castle, RotateCcw, Heart, Coins } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useTowerDef, savedTdSnapshot, type TdRole } from '../stores/towerDefStore';
import { TOWERS, totalDps, MAX_WAVE } from '../utils/towerdef';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { ModeSwitch, AutoChip, useAutoLoop, type PlayMode } from '../components/AutoPlayKit';
import { autoTdStep } from '../utils/autoPlay';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { sessionEcho } from '../utils/gameMilestone';

export function TowerDefGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useTowerDef();
  const activeRole = roles.find((r) => r.id === st.aiId);
  // 我玩 / 让TA玩：auto 时备战期由系统AI决定造哪些塔(失败回退启发式)再自动开波；波内照旧自动打
  const [mode, setMode] = useState<PlayMode>('me');
  const [paused, setPaused] = useState(false);

  // 二三四四批：离开页面改「挂起」——存档留着（备战各拍已写穿），回来能「接着守」。
  // 弃档只走「重来」按钮，与斗地主2343/生态瓶2051同款界线。
  useEffect(() => () => useTowerDef.getState().suspend(), []);
  // 波次进行中自动推进
  useEffect(() => {
    if (st.phase !== 'wave') return;
    const id = setInterval(() => useTowerDef.getState().tick(), 700);
    return () => clearInterval(id);
  }, [st.phase]);
  useAutoLoop(mode === 'auto' && !paused && st.phase === 'build', autoTdStep);

  const resolveConn = (r: any): TdRole['conn'] => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
    return undefined;
  };
  const roleBrief = (r: any): TdRole => ({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: resolveConn(r) });
  // 二七九〇批：开局带上一局一取的往局回忆（冻结进本局随档存续；失败=空开局照常，2.5秒闸不卡开局）
  const start = async (r: any) => { const echo = await sessionEcho(r.id).catch(() => ''); setPaused(false); st.startGame({ ...roleBrief(r), echo: echo || undefined }); };

  // 没守完的那局：角色还在才给续（塔防任何角色都能陪，不要求通道）
  const saved = st.phase === 'idle' ? savedTdSnapshot() : null;
  const savedRole = saved ? roles.find((r) => r.id === saved.aiId) : undefined;
  const resumeGame = () => { if (savedRole) { setPaused(false); useTowerDef.getState().resume(roleBrief(savedRole)); } };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Castle size={18} className="text-brown" /> 字里塔防 · 谁陪守</h2>
        {saved && savedRole && (
          <button onClick={resumeGame} className="page-card w-full flex items-center gap-3 py-3 px-4 text-left ring-1 ring-gold/30">
            <span className="w-2 h-2 rounded-full bg-accent/75 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] text-brown font-medium">接着守 · 第 {saved.wave}/{MAX_WAVE} 波备战中</span>
              <span className="block text-[11px] text-brown-light/55 truncate">和「{savedRole.name}」守的那局还在：基地 {saved.baseHP} 血 · {saved.coins} 金币 · 🏹×{saved.towers.arrow} 💣×{saved.towers.cannon}</span>
            </span>
            <span className="text-[11px] text-accent shrink-0">继续 →</span>
          </button>
        )}
        <Expl text={`怪一波波往基地冲，你花金币造箭塔🏹·炮塔💣（每回合自动输出），杀怪赚钱、再造塔，撑过 ${MAX_WAVE} 波就赢。造塔在"备战"、开波后自动打。TA 会在过波/失守时喊话。任何角色都能陪。`} />
        <ModeSwitch mode={mode} onChange={setMode} />
        {roles.length === 0 ? (
          <div className="page-card text-[12px] text-brown-light/60 py-6 text-center">还没有角色，先去「角色」建一个。</div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {roles.map((r) => (
              <button key={r.id} onClick={() => start(r)} className="page-card flex flex-col items-center gap-1.5 py-3 hover:ring-2 hover:ring-accent active:scale-[0.98] transition-all">
                <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={36} />
                <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const over = st.phase === 'over' || st.phase === 'win';

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-brown-light/50">第 {st.wave}/{MAX_WAVE} 波</span>
          <span className="flex items-center gap-1 text-[12px] text-rose-warm"><Heart size={12} className="fill-rose-warm/60" /> {st.baseHP}</span>
          <span className="flex items-center gap-1 text-[12px] text-accent"><Coins size={12} /> {st.coins}</span>
          <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-accent"><RotateCcw size={12} /> 重来</button>
        </div>
      </div>

      {/* 让TA玩：自动代打小控件(打完/失守后停手等用户点再来) */}
      {mode === 'auto' && !over && (
        <div className="flex justify-center mt-2 shrink-0">
          <AutoChip name={st.name} paused={paused} onPause={() => setPaused((p) => !p)} onTakeOver={() => setMode('me')} />
        </div>
      )}

      {/* 战道 */}
      <div className="mt-4 rounded-2xl relative overflow-hidden shrink-0" style={{ background: 'linear-gradient(180deg,#e6ddc9,#d6c9ac)', height: '96px' }}>
        <div className="absolute right-1 top-1/2 -translate-y-1/2 text-2xl">🏰</div>
        {st.enemies.map((e) => (
          <div key={e.id} className="absolute top-1/2 -translate-y-1/2 transition-all duration-500 text-center" style={{ left: `${Math.min(90, e.progress * 0.86)}%` }}>
            <div className="text-xl leading-none">{e.emoji}</div>
            <div className="w-6 h-1 rounded-full bg-black/15 mt-0.5 overflow-hidden"><div className="h-full bg-maple" style={{ width: `${(e.hp / e.maxhp) * 100}%` }} /></div>
          </div>
        ))}
        {st.phase === 'build' && st.enemies.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-[#7a6a4a]">备战中——造好塔就开下一波</div>}
      </div>
      <div className="text-[10px] text-brown-light/40 mt-1.5 shrink-0">当前火力 {totalDps(st.towers)}/回合 · 🏹×{st.towers.arrow} 💣×{st.towers.cannon}</div>

      {/* 台词/结果 */}
      <div className="flex-1 flex flex-col items-center justify-center gap-2 py-2">
        {over && <div className="text-3xl">{st.phase === 'win' ? '🏆' : '💥'}</div>}
        {over && <div className="text-[14px] font-medium text-brown">{st.phase === 'win' ? '通关！守住了' : '基地失守'}</div>}
        {st.flash && !over && <div className="text-[11px] text-mint bg-mint/10 rounded-full px-3 py-1">{st.flash}</div>}
        {(st.say || st.thinking) && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-cream-dark/15 max-w-[88%]">
            <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={22} />
            <span className="text-[12px] text-brown truncate">{st.thinking ? '…' : `“${st.say}”`}</span>
          </div>
        )}
      </div>

      {/* 造塔 / 开波 / 重来 */}
      <div className="shrink-0 space-y-2">
        {!over && (
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => st.build('arrow')} disabled={st.coins < TOWERS.arrow.cost} className="py-2.5 rounded-xl bg-white/70 dark:bg-[#1c1a17]/60 text-[12px] text-brown border border-cream-dark/25 active:scale-[0.97] disabled:opacity-40">造 🏹 箭塔 −{TOWERS.arrow.cost}💰</button>
            <button onClick={() => st.build('cannon')} disabled={st.coins < TOWERS.cannon.cost} className="py-2.5 rounded-xl bg-white/70 dark:bg-[#1c1a17]/60 text-[12px] text-brown border border-cream-dark/25 active:scale-[0.97] disabled:opacity-40">造 💣 炮塔 −{TOWERS.cannon.cost}💰</button>
          </div>
        )}
        {st.phase === 'build' && <button onClick={() => st.startWave()} className="w-full py-3 rounded-2xl bg-gradient-to-r from-accent to-maple text-cream text-sm font-medium shadow active:scale-[0.99]">▶ 开始第 {st.wave} 波</button>}
        {st.phase === 'wave' && <div className="text-center text-[11px] text-brown-light/40 py-2">怪来袭中…塔自动开火</div>}
        {over && <button onClick={async () => { const echo = await sessionEcho(st.aiId).catch(() => ''); st.startGame({ aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: echo || undefined }); }} className="w-full py-3 rounded-2xl bg-gradient-to-r from-accent to-maple text-cream text-sm font-medium shadow">再守一次</button>}
      </div>
    </div>
  );
}
