import { useEffect } from 'react';
import { Club, RotateCcw } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useBlackjack, OUTCOME_TXT, type BjRole } from '../stores/blackjackStore';
import { handValue, cardLabel, cardIsRed, playerWins, type Card as TCard } from '../utils/blackjack';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { bucketEcho } from '../utils/gameMilestone';

function Card({ c, hidden }: { c?: TCard; hidden?: boolean }) {
  if (hidden || !c) return <div className="w-10 h-14 rounded-lg bg-gradient-to-br from-accent/70 to-[#b58c50] border border-cream-dark/30 shadow-sm shrink-0" />;
  return (
    <div className={`w-10 h-14 rounded-lg bg-white dark:bg-[#221f1c] border border-cream-dark/40 shadow-sm flex items-center justify-center text-[15px] font-bold shrink-0 ${cardIsRed(c) ? 'text-maple' : 'text-brown'}`}>
      {cardLabel(c)}
    </div>
  );
}

export function BlackjackGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useBlackjack();
  const activeRole = roles.find((r) => r.id === st.aiId);

  useEffect(() => () => useBlackjack.getState().reset(), []);

  const resolveConn = (r: any): BjRole['conn'] => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
    return undefined;
  };
  // 二七五〇批：开局带上按桶冻结的往局回忆（bucketEcho 桶内缓存命中=零查询；失败=空开局照常）
  const start = async (r: any) => {
    const echo = await bucketEcho('blackjack', r.id).catch(() => '');
    st.startGame({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: resolveConn(r), echo: echo || undefined });
  };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Club size={18} className="text-rose-warm" /> 21点 · 和谁玩</h2>
        <Expl text="TA 当庄家发牌。你要牌(hit)凑近 21 点但别爆，然后停牌(stand)和庄家比大。发牌、点数、胜负全由算法判，TA 只管说话。任何角色都能玩。" />
        {roles.length === 0 ? (
          <div className="page-card text-[12px] text-brown-light/60 py-6 text-center">还没有角色，先去「角色」建一个。</div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {roles.map((r) => (
              <button key={r.id} onClick={() => start(r)} className="page-card flex flex-col items-center gap-1.5 py-3 hover:ring-2 hover:ring-rose-warm active:scale-[0.98] transition-all">
                <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={36} />
                <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const pv = handValue(st.player).total;
  const dv = handValue(st.dealer).total;
  const won = st.phase === 'over' && st.outcome ? playerWins(st.outcome) : false;

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-rose-warm"><RotateCcw size={12} /> 换人/重开</button>
      </div>

      {/* 庄家 */}
      <div className="mt-4 shrink-0">
        <div className="flex items-center gap-2 mb-2">
          <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={28} />
          <span className="text-[12px] text-brown">{st.name}（庄家）</span>
          {st.revealed && <span className="text-[11px] text-brown-light/45">· {dv} 点</span>}
        </div>
        <div className="flex gap-1.5">
          {st.dealer.map((c, i) => <Card key={i} c={c} hidden={!st.revealed && i === 1} />)}
        </div>
      </div>

      {/* 中间结果/台词 */}
      <div className="flex-1 flex flex-col items-center justify-center gap-2 py-3">
        {st.phase === 'over' && st.outcome && (
          <>
            <div className="text-2xl">{won ? '🎉' : st.outcome === 'push' ? '🤝' : '😖'}</div>
            <div className="text-sm font-medium text-brown">{OUTCOME_TXT[st.outcome]}</div>
            {(st.say || st.thinking) && <div className="text-[11px] text-rose-warm bg-rose-warm/8 rounded-lg px-2.5 py-1 max-w-[80%] text-center">{st.thinking ? '…' : `“${st.say}”`}</div>}
          </>
        )}
        {st.phase === 'player' && <div className="text-[11px] text-brown-light/40">要牌凑近 21，别爆</div>}
      </div>

      {/* 玩家 */}
      <div className="shrink-0">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[12px] text-brown">你</span>
          <span className={`text-[11px] ${pv > 21 ? 'text-maple' : 'text-brown-light/45'}`}>· {pv} 点</span>
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {st.player.map((c, i) => <Card key={i} c={c} />)}
        </div>
      </div>

      {/* 操作 */}
      <div className="shrink-0 mt-4">
        {st.phase === 'player' ? (
          <div className="flex gap-2">
            <button onClick={() => st.hit()} className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-rose-warm to-maple text-white text-sm font-medium shadow active:scale-[0.98]">要牌</button>
            <button onClick={() => st.stand()} className="flex-1 py-3 rounded-2xl bg-cream-dark/25 dark:bg-[#252220] text-brown text-sm font-medium active:scale-[0.98]">停牌</button>
          </div>
        ) : (
          <button onClick={() => st.reset()} className="w-full py-3 rounded-2xl bg-gradient-to-r from-rose-warm to-maple text-white text-sm font-medium shadow">再来一局</button>
        )}
      </div>
    </div>
  );
}
