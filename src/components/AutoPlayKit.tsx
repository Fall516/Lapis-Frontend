// 「我玩 / 让TA玩」小游戏双模式的公用件：
// - ModeSwitch：开局的模式选择(默认我来玩=现状完全不变)
// - AutoChip：游戏内的"自动中 ⏸/▶ + 我来接管"小控件(细线边框半透明模糊，守卡片规矩)
// - useAutoLoop：让TA玩的节拍器——一手接一手(等上一手决策完才排下一手)，2~4 秒一手，可暂停
import { useEffect, useRef } from 'react';
import { Play, Pause } from 'lucide-react';
import { Expl } from './Expl';

export type PlayMode = 'me' | 'auto';

/** 自动代打节拍：active 时循环执行 step(内部自己读 store 最新状态)，两手之间隔 2~4s。 */
export function useAutoLoop(active: boolean, step: () => void | Promise<void>) {
  const ref = useRef(step);
  ref.current = step;
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let t: ReturnType<typeof setTimeout>;
    const run = async () => {
      if (!alive) return;
      try { await ref.current(); } catch { /* 一手失败就跳过，下一手继续 */ }
      if (!alive) return;
      t = setTimeout(run, 2000 + Math.random() * 2000);
    };
    t = setTimeout(run, 900);
    return () => { alive = false; clearTimeout(t); };
  }, [active]);
}

/** 开局模式选择：我来玩(现状) / 让TA玩(角色当玩家主角，自动代打)。 */
export function ModeSwitch({ mode, onChange, autoHint }: { mode: PlayMode; onChange: (m: PlayMode) => void; autoHint?: string }) {
  const seg = (m: PlayMode, label: string) => (
    <button
      onClick={() => onChange(m)}
      className={`flex-1 py-2 rounded-xl text-[12px] transition-all active:scale-[0.98] ${
        mode === m ? 'bg-white/85 dark:bg-[#2a2724] text-brown font-medium shadow-sm' : 'text-brown-light/50'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-1.5">
      <div className="flex p-1 gap-1 rounded-2xl border border-cream-dark/30 dark:border-accent/15 bg-white/40 dark:bg-[#221f1c]/40 backdrop-blur-sm">
        {seg('me', '🎮 我来玩')}
        {seg('auto', '🤖 让 TA 玩')}
      </div>
      {mode === 'auto' && (
        <div className="px-1"><Expl label="查看“让 TA 玩”说明" text={autoHint || '选好角色后 TA 自己上手玩：TA 用自己的通道作决定；需要世界编排时系统AI再参与，没配通道也有内置策略兜底。每 2~4 秒走一手，随时可暂停或接管。'} /></div>
      )}
    </div>
  );
}

/** 游戏内的自动代打小控件：暂停/继续 + 「我来」接管切回手动。 */
export function AutoChip({ name, paused, onPause, onTakeOver }: { name: string; paused: boolean; onPause: () => void; onTakeOver: () => void }) {
  return (
    <div className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full border border-cream-dark/30 dark:border-accent/15 bg-white/50 dark:bg-[#221f1c]/50 backdrop-blur-sm">
      {!paused && <span className="w-1.5 h-1.5 rounded-full bg-mint animate-pulse" />}
      <span className="text-[11px] text-brown-light/70 truncate max-w-[9rem]">{paused ? '⏸ 歇一下' : `${name} 玩着呢`}</span>
      <button onClick={onPause} title={paused ? '继续' : '暂停'} className="p-1.5 rounded-full text-brown-light/60 hover:text-brown hover:bg-cream-dark/20 transition-all active:scale-95">
        {paused ? <Play size={12} /> : <Pause size={12} />}
      </button>
      <button onClick={onTakeOver} className="px-2 py-1 rounded-full text-[10px] text-brown-light/60 hover:text-brown bg-cream-dark/15 transition-all active:scale-95">我来</button>
    </div>
  );
}
