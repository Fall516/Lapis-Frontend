import { useEffect, useState } from 'react';
import { Briefcase, RotateCcw, Coins, Zap, Smile, Coffee, ListChecks } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useOffice, type OfficeRole } from '../stores/officeStore';
import { burnoutIndex, OFFICE_SHOP } from '../utils/office';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { ModeSwitch, AutoChip, useAutoLoop, type PlayMode } from '../components/AutoPlayKit';
import { autoOfficeStep } from '../utils/autoPlay';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { sessionEcho } from '../utils/gameMilestone';

function Bar({ label, icon, val, color }: { label: string; icon: React.ReactNode; val: number; color: string }) {
  return (
    <div className="flex-1">
      <div className="flex items-center gap-1 text-[10px] text-brown-light/55 mb-1">{icon}<span>{label}</span><span className="ml-auto font-mono text-brown-light/40">{val}</span></div>
      <div className="h-2 rounded-full bg-cream-dark/25 overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${val}%`, background: color }} /></div>
    </div>
  );
}

export function OfficeGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useOffice();
  const activeRole = roles.find((r) => r.id === st.aiId);
  // 我玩 / 让TA玩：auto 时 TA 自己决定搬砖/摸鱼/买东西/下班(系统AI决策，失败回退启发式)
  const [mode, setMode] = useState<PlayMode>('me');
  const [paused, setPaused] = useState(false);

  useEffect(() => () => useOffice.getState().reset(), []);
  useAutoLoop(mode === 'auto' && !paused && st.phase === 'play', autoOfficeStep);

  const resolveConn = (r: any): OfficeRole['conn'] => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
    return undefined;
  };
  // 二七九〇批：开班带上一局一取的往局回忆（冻结进本班，一班之内字节不变；失败=空开局照常）
  const start = async (r: any) => { const echo = await sessionEcho(r.id).catch(() => ''); setPaused(false); st.startGame({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: resolveConn(r), echo: echo || undefined }); };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Briefcase size={18} className="text-brown" /> 互联网打工人 · 谁来上班</h2>
        <Expl text="TA 是个互联网打工人，有精力·心情·摸鱼三条状态。每天开工有打工宣言，随机 3~5 件任务干完才能下班；便利店有咖啡/奶茶/护肝片/摸鱼外挂/请假条；「被迫营业指数」看 TA 今天多不想上班。每一步 TA 都会念叨一句打工 OS。进度按角色分开存。" />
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

  const s = st.s;
  const burnout = burnoutIndex(s);
  const tasksLeft = s.tasksLeft ?? 0;

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-brown-light/50">第 {s.day} 天</span>
          <span className="flex items-center gap-1 text-[12px] text-accent"><Coins size={13} /> {s.coins}</span>
          <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-accent"><RotateCcw size={12} /> 换人</button>
        </div>
      </div>

      {/* 今日打工宣言(原版：每天开工随机一句) */}
      {s.declaration && (
        <div className="mt-2.5 shrink-0 text-[11px] text-brown-light/60 bg-cream-dark/12 dark:bg-[#221f1c] rounded-xl px-3 py-1.5 text-center">📢 今日宣言：{s.declaration}</div>
      )}

      {/* 让TA玩：自动代打小控件 */}
      {mode === 'auto' && (
        <div className="flex justify-center mt-2 shrink-0">
          <AutoChip name={st.name} paused={paused} onPause={() => setPaused((p) => !p)} onTakeOver={() => setMode('me')} />
        </div>
      )}

      {/* 状态条 */}
      <div className="flex gap-3 mt-3 shrink-0">
        <Bar label="精力" icon={<Zap size={11} className="text-accent" />} val={s.energy} color="#e0a83a" />
        <Bar label="心情" icon={<Smile size={11} className="text-rose-warm" />} val={s.mood} color="#d07a8a" />
        <Bar label="摸鱼" icon={<Coffee size={11} className="text-sky" />} val={s.slack} color="#5a9ac0" />
      </div>
      {/* 被迫营业指数(原版核心指标：越高越不想上班) */}
      <div className="mt-2 shrink-0">
        <div className="flex items-center gap-1 text-[10px] text-brown-light/55 mb-1">
          <span>被迫营业指数</span><span className="ml-auto font-mono text-brown-light/40">{burnout}</span>
        </div>
        <div className="h-1.5 rounded-full bg-cream-dark/25 overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${burnout}%`, background: '#9a6fc0' }} /></div>
      </div>
      <div className="flex items-center gap-2 text-[10px] text-brown-light/40 mt-2 shrink-0">
        <span>本日绩效 {s.perf}（下班换工资）</span>
        <span className="ml-auto flex items-center gap-1"><ListChecks size={11} className={tasksLeft > 0 ? 'text-accent' : 'text-mint'} /> {tasksLeft > 0 ? `今日任务剩 ${tasksLeft} 件` : '任务清完，可下班'}</span>
      </div>

      {/* 角色 + 台词 */}
      <div className="flex-1 flex flex-col items-center justify-center gap-3 py-3">
        <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={64} className="shadow-md" />
        {st.event && <div className="text-[11px] text-accent bg-accent/10 rounded-full px-3 py-1">📣 {st.event}</div>}
        <div className="min-h-[2.4rem] flex items-center px-4">
          {(st.say || st.thinking) ? (
            <div className="text-[13px] text-brown text-center leading-relaxed max-w-[19rem]">{st.thinking ? <span className="text-brown-light/40 animate-pulse">…</span> : `“${st.say}”`}</div>
          ) : (
            <div className="text-[11px] text-brown-light/35">选个动作，陪 TA 上班</div>
          )}
        </div>
        {st.note && !st.thinking && <div className="text-[10px] text-brown-light/40">{st.note}</div>}
      </div>

      {/* 便利店(移植原版6件：咖啡/奶茶/玫瑰/护肝片/摸鱼外挂/请假条) */}
      <div className="shrink-0 mb-2">
        <div className="text-[10px] text-brown-light/45 mb-1.5">🏪 便利店</div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {OFFICE_SHOP.map((it) => {
            const afford = s.coins >= it.cost;
            const stocked = it.id === 'liverpill' && s.nextWorkFree;
            const maxed = it.id === 'slackhack' && (s.slackHackLv || 0) >= 3;
            return (
              <button key={it.id} onClick={() => st.buy(it.id)} disabled={st.busy || !afford || stocked || maxed}
                className="shrink-0 flex flex-col items-center px-2.5 py-1.5 rounded-xl bg-cream-dark/15 dark:bg-[#252220] border border-cream-dark/20 dark:border-accent/10 disabled:opacity-40 active:scale-95 transition-all">
                <span className="text-[14px]">{it.emoji}</span>
                <span className="text-[9px] text-brown">{it.name} {it.cost}💰{it.id === 'slackhack' && (s.slackHackLv || 0) > 0 ? ` ×${s.slackHackLv}` : ''}{stocked ? ' ✓' : ''}</span>
                <span className="text-[8px] text-brown-light/40">{it.blurb}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 动作 */}
      <div className="grid grid-cols-3 gap-2 shrink-0">
        <button onClick={() => st.act('work')} disabled={st.busy} className="py-3 rounded-2xl bg-gradient-to-r from-accent to-[#b58c50] text-cream text-[13px] font-medium shadow active:scale-[0.98] disabled:opacity-60">认真搬砖</button>
        <button onClick={() => st.act('slack')} disabled={st.busy} className="py-3 rounded-2xl bg-sky/85 text-white text-[13px] font-medium shadow active:scale-[0.98] disabled:opacity-60">摸鱼一会</button>
        <button onClick={() => st.act('off')} disabled={st.busy} className={`py-3 rounded-2xl text-white text-[13px] font-medium shadow active:scale-[0.98] disabled:opacity-60 ${tasksLeft > 0 ? 'bg-rose-warm/50' : 'bg-rose-warm/85'}`}>下班结算</button>
      </div>
    </div>
  );
}
