import { useEffect, useState } from 'react';
import { UtensilsCrossed, RotateCcw } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useCooking, type CookRole } from '../stores/cookingStore';
import { DISHES, scoreLabel } from '../utils/cooking';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { ModeSwitch, AutoChip, useAutoLoop, type PlayMode } from '../components/AutoPlayKit';
import { autoCookStep } from '../utils/autoPlay';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { sessionEcho } from '../utils/gameMilestone';

export function CookingGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useCooking();
  const activeRole = roles.find((r) => r.id === st.aiId);
  // 我玩 / 让TA玩：auto 时 TA 自己选菜(系统AI决策)、一步步做、尝完自动再开一道
  const [mode, setMode] = useState<PlayMode>('me');
  const [paused, setPaused] = useState(false);

  useEffect(() => () => useCooking.getState().reset(), []);
  useAutoLoop(mode === 'auto' && !paused && st.phase !== 'idle', autoCookStep);

  const resolveConn = (r: any): CookRole['conn'] => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
    return undefined;
  };
  // 二七九〇批：开桌带上一局一取的往局回忆（冻结进本桌，「再做一道」同线程沿用；失败=空开局照常）
  const start = async (r: any) => { const echo = await sessionEcho(r.id).catch(() => ''); setPaused(false); st.startGame({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: resolveConn(r), echo: echo || undefined }); };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><UtensilsCrossed size={18} className="text-maple" /> 上桌吃饭 · 和谁做</h2>
        <Expl text="和 TA 一起下厨：选道菜，一步步做下来，每步做得好不好算法说了算。做好端上桌，TA 会当尝饭的人给你真实反馈。任何角色都能玩。" />
        <ModeSwitch mode={mode} onChange={setMode} />
        {roles.length === 0 ? (
          <div className="page-card text-[12px] text-brown-light/60 py-6 text-center">还没有角色，先去「角色」建一个。</div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {roles.map((r) => (
              <button key={r.id} onClick={() => start(r)} className="page-card flex flex-col items-center gap-1.5 py-3 hover:ring-2 hover:ring-maple active:scale-[0.98] transition-all">
                <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={36} />
                <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const back = () => st.reset();

  if (st.phase === 'pick') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={back} className="text-xs text-brown-light/40 hover:text-brown">← 换人</button>
        <h2 className="page-title">今天做点什么？</h2>
        {mode === 'auto' && (
          <div className="flex justify-center">
            <AutoChip name={st.name} paused={paused} onPause={() => setPaused((p) => !p)} onTakeOver={() => setMode('me')} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          {DISHES.map((d) => (
            <button key={d.id} onClick={() => st.chooseDish(d)} className="page-card flex items-center gap-2.5 py-3 px-3 hover:ring-2 hover:ring-maple active:scale-[0.98] transition-all text-left">
              <span className="text-2xl">{d.emoji}</span>
              <div>
                <div className="text-[13px] text-brown">{d.name}</div>
                <div className="text-[9px] text-brown-light/45">{'🔥'.repeat(d.difficulty)} · {d.steps.length} 步</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const dish = st.dish!;
  const step = dish.steps[st.stepIdx];
  const done = st.phase === 'done';

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={() => st.again()} className="text-xs text-brown-light/40 hover:text-brown">← 换道菜</button>
        <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-maple"><RotateCcw size={12} /> 换人</button>
      </div>

      {/* 让TA玩：自动代打小控件 */}
      {mode === 'auto' && (
        <div className="flex justify-center mt-2 shrink-0">
          <AutoChip name={st.name} paused={paused} onPause={() => setPaused((p) => !p)} onTakeOver={() => setMode('me')} />
        </div>
      )}

      <div className="text-center mt-3 shrink-0">
        <div className="text-[13px] text-brown font-medium">{dish.emoji} {dish.name}</div>
        {/* 步骤进度 */}
        <div className="flex items-center justify-center gap-1.5 mt-2">
          {dish.steps.map((_s, i) => (
            <div key={i} className={`w-2 h-2 rounded-full transition-colors ${i < st.stepIdx || done ? 'bg-maple' : i === st.stepIdx && !done ? 'bg-maple/40 ring-2 ring-maple/30' : 'bg-cream-dark/40'}`} />
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center gap-3 py-4">
        {!done ? (
          <>
            <div className="text-5xl">{step.emoji}</div>
            <div className="text-[15px] text-brown font-medium">第 {st.stepIdx + 1} 步：{step.label}</div>
            {st.lastStep && (
              <div className={`text-[11px] px-2.5 py-0.5 rounded-full ${st.lastStep.tone === 'good' ? 'text-mint bg-mint/10' : st.lastStep.tone === 'bad' ? 'text-maple bg-maple/10' : 'text-brown-light/60 bg-cream-dark/20'}`}>{st.lastStep.note}</div>
            )}
          </>
        ) : (
          <>
            <div className="text-6xl">{dish.emoji}</div>
            <div className="text-[16px] font-medium text-brown">满意度 {st.score}</div>
            <div className="text-[12px] text-brown-light/55">{scoreLabel(st.score)}</div>
            <div className="flex items-center gap-2 mt-1 px-3 py-1.5 rounded-full bg-maple/8 max-w-[85%]">
              <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={22} />
              <span className="text-[12px] text-brown truncate">{st.thinking ? '尝一口…' : `“${st.say}”`}</span>
            </div>
          </>
        )}
      </div>

      <div className="shrink-0">
        {!done ? (
          <button onClick={() => st.doStep()} className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-maple to-rose-warm text-white text-sm font-medium shadow active:scale-[0.99]">做这一步 →</button>
        ) : (
          <button onClick={() => st.again()} className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-maple to-rose-warm text-white text-sm font-medium shadow active:scale-[0.99]">再做一道</button>
        )}
      </div>
    </div>
  );
}
