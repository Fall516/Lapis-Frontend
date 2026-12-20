import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Users, RotateCcw, Lightbulb, ArrowUpDown } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useDoudizhu, savedDdzSnapshot } from '../stores/doudizhuStore';
import { cardName } from '../utils/doudizhu';
import { RoleAvatar } from '../components/RoleAvatar';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { fetchGameEchoes } from '../utils/memoryService';
import { Expl } from '../components/Expl';

// 一张牌的小方块
function Card({ v, selected, hint, onClick, mini }: { v: number; selected?: boolean; hint?: boolean; onClick?: () => void; mini?: boolean }) {
  const red = v === 17 || v === 15 || v === 14; // 大王/2/A 用暖红点缀
  const joker = v >= 16;
  return (
    <button
      onClick={onClick}
      className={`shrink-0 rounded-md border flex items-center justify-center font-bold transition-transform
        ${mini ? 'w-6 h-8 text-[11px]' : 'w-9 h-12 text-[15px]'}
        ${selected ? '-translate-y-3 border-accent bg-accent/15 shadow' : 'border-cream-dark/40 bg-white/85 dark:bg-[#221f1c]'}
        ${hint && !selected ? 'ring-1 ring-gold/60' : ''}
        ${joker ? 'text-rose-deep' : red ? 'text-maple' : 'text-brown'}`}
    >
      {cardName(v)}
    </button>
  );
}

// 对手区(隐藏手牌，显示张数/台词/上一手)
function Opponent({ idx }: { idx: number }) {
  const { players, landlord, turn, thinking } = useDoudizhu();
  const roles = useAppStore((s) => s.roles);
  const p = players[idx];
  if (!p) return null;
  const pAvatar = roles.find((r) => r.id === p.aiId)?.avatar;
  const active = turn === idx && useDoudizhu.getState().phase === 'playing';
  return (
    <div className={`flex-1 min-w-0 flex flex-col items-center gap-1 rounded-xl p-2 transition-colors ${active ? 'bg-accent/8 ring-1 ring-accent/25' : ''}`}>
      <div className="relative">
        <RoleAvatar name={p.name} color={p.color} avatar={pAvatar} size={40} className="shadow" />
        {landlord === idx && <Crown size={13} className="absolute -top-1.5 -right-1.5 text-gold fill-gold" />}
      </div>
      <div className="text-[11px] text-brown font-medium truncate max-w-[90px]">{p.name}</div>
      <div className="text-[10px] text-brown-light/45">剩 {p.hand.length} 张{active && thinking ? ' · 思考中…' : ''}</div>
      {p.say && <div className="text-[10px] text-accent bg-accent/8 rounded-lg px-2 py-0.5 max-w-[110px] truncate">“{p.say}”</div>}
      <div className="flex gap-0.5 flex-wrap justify-center min-h-[32px] items-center">
        {p.lastCards === null ? <span className="text-[10px] text-brown-light/30">不要</span>
          : p.lastCards ? p.lastCards.map((v, i) => <Card key={i} v={v} mini />) : null}
      </div>
    </div>
  );
}

export function DoudizhuGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useDoudizhu();
  const [picks, setPicks] = useState<string[]>([]);
  const [sortAsc, setSortAsc] = useState(true);
  const [dealing, setDealing] = useState(false); // 二七〇〇批：回忆回读期间(≤2.5s)按钮防连点
  const startOwner = useRef({ mounted: true, sequence: 0, pending: false, picked: null as string[] | null, fingerprint: '' });
  const currentPicks = useRef(picks);
  currentPicks.current = picks;

  // 可当对手的角色：配好通道就行——API(B)走中转站，订阅(A+选了模型)走桥接(GPT/Gemini/Claude官方)，和群聊/其他游戏同规则。
  const connFor = (r: (typeof roles)[number], connections = apiConnections, subscription = subscriptionService) => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscription?.baseUrl && subscription?.apiKey) {
        return { baseUrl: subscription.baseUrl, apiKey: subscription.apiKey, model: r.subModel };
      }
      return undefined;
    }
    const c = connections.find((x) => x.id === r.connectionId);
    return c && c.baseUrl && c.apiKey ? { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model } : undefined;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const usable = useMemo(() => roles.filter((r) => !!connFor(r)), [roles, apiConnections, subscriptionService]);

  // 二三四三批：离开页面改「挂起」——存档留着（playing 各稳定拍已写穿），回来能「继续这局」。
  // 弃档只走两个明确按钮（对局中「重开」/结算「再来一局」），与生态瓶2051同款界线。
  useEffect(() => {
    startOwner.current.mounted = true;
    setDealing(false);
    const unsubscribe = useDoudizhu.subscribe(() => {
      if (!startOwner.current.mounted || !startOwner.current.pending) return;
      startOwner.current.sequence++;
      startOwner.current.pending = false;
      setDealing(false);
    });
    const unsubscribeSettings = useAppStore.subscribe(() => {
      const owner = startOwner.current;
      if (!owner.mounted || !owner.pending || !owner.picked || currentDuo(owner.picked)?.fingerprint === owner.fingerprint) return;
      owner.sequence++;
      owner.pending = false;
      setDealing(false);
    });
    return () => {
      unsubscribe();
      unsubscribeSettings();
      startOwner.current.mounted = false;
      startOwner.current.sequence++;
      startOwner.current.pending = false;
      useDoudizhu.getState().suspend();
    };
  }, []);

  const exitGame = () => {
    const wasMounted = startOwner.current.mounted;
    startOwner.current.mounted = false;
    startOwner.current.sequence++;
    startOwner.current.pending = false;
    if (wasMounted) setDealing(false);
    onExit();
  };
  const pickOpponent = (id: string, selected: boolean) => {
    startOwner.current.sequence++;
    startOwner.current.pending = false;
    if (startOwner.current.mounted) setDealing(false);
    setPicks(current => selected ? current.filter(value => value !== id) : [...current, id]);
  };

  const roleBrief = (r: (typeof roles)[number]) => ({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: connFor(r) });
  const currentDuo = (ids: string[]) => {
    const app = useAppStore.getState();
    if (ids.length !== 2 || ids[0] === ids[1]) return null;
    const selected = ids.map(id => app.roles.find(role => role.id === id));
    if (selected.some(role => !role)) return null;
    const duo = selected.map(role => ({ ...roleBrief(role!), conn: connFor(role!, app.apiConnections, app.subscriptionService) }));
    if (duo.some(role => !role.conn)) return null;
    const fingerprint = JSON.stringify([duo, selected.map(role => [role!.quotaMode, role!.rotationSettingsRevision, role!.rotationProfiles, role!.gameAssistant])]);
    return { duo, fingerprint };
  };
  // 二七〇〇批：开局一次性回读两位对手的往局回忆（2.5秒闸、失败=空开局照常），冻进本局 system
  // ——TA能在牌桌上提起"上回连赢三把"（正是2620连胜账写下的）。续局走 resume，从存档还原不重取。
  const start = async () => {
    if (!startOwner.current.mounted || startOwner.current.pending) return;
    const picked = picks.slice(0, 2), captured = currentDuo(picked), state = useDoudizhu.getState();
    if (!captured || state.phase !== 'idle') return;
    const sequence = ++startOwner.current.sequence;
    startOwner.current.pending = true;
    startOwner.current.picked = picked;
    startOwner.current.fingerprint = captured.fingerprint;
    const isCurrent = () => startOwner.current.mounted && startOwner.current.pending && startOwner.current.sequence === sequence;
    setDealing(true);
    try {
      const duo = captured.duo;
      const echoes = await fetchGameEchoes(duo.map((d) => d.aiId)).catch(() => ({} as Record<string, string>));
      if (!isCurrent() || useDoudizhu.getState() !== state || JSON.stringify(currentPicks.current) !== JSON.stringify(picked)
        || currentDuo(picked)?.fingerprint !== captured.fingerprint) return;
      startOwner.current.pending = false;
      st.startGame(duo.map((d) => ({ ...d, echo: echoes[d.aiId] || undefined })));
    } finally {
      if (startOwner.current.mounted && startOwner.current.sequence === sequence) {
        startOwner.current.pending = false;
        setDealing(false);
      }
    }
  };

  // 没打完的那局：两个AI都还在且通道齐才给续（角色删了/通道拆了就不显示，点也白点）
  const saved = st.phase === 'idle' ? savedDdzSnapshot() : null;
  const savedRoles = saved ? [saved.players[1], saved.players[2]].map((p) => usable.find((r) => r.id === p.aiId)) : [];
  const canResume = !!saved && savedRoles.every(Boolean);
  const resumeGame = () => {
    if (!saved) return;
    st.resume(savedRoles.map((r) => roleBrief(r!)));
  };

  const me = st.players[0];
  const myHand = me?.hand || [];
  const sortedIdx = useMemo(() => myHand.map((_, i) => i).sort((a, b) => sortAsc ? myHand[a] - myHand[b] : myHand[b] - myHand[a]), [myHand, sortAsc]);
  const iAmLandlord = st.landlord === 0;

  // ── 选对手 ──
  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={exitGame} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Users size={18} className="text-gold" /> 斗地主 · 选两个对手</h2>
        <Expl label="查看玩法说明" text="和你的两个角色一起打。牌型对错由算法保证，角色只管出牌和说话（会带各自的性格）。中途退出会自动留档，回来可以接着打。" />
        {canResume && saved && (
          <button onClick={resumeGame} className="page-card w-full flex items-center gap-3 py-3 px-4 text-left ring-1 ring-gold/30">
            <span className="w-2 h-2 rounded-full bg-accent/75 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] text-brown font-medium">继续没打完的那局 · 已出 {saved.log.length} 手</span>
              <span className="block text-[11px] text-brown-light/55 truncate">
                和「{saved.players[1].name}」「{saved.players[2].name}」打到一半：{saved.players[saved.landlord]?.name}{saved.landlord === 0 ? '（你）' : ''}是地主，你手里还剩 {saved.players[0].hand.length} 张
              </span>
            </span>
            <span className="text-[11px] text-accent shrink-0">接着打 →</span>
          </button>
        )}
        {usable.length < 2 ? (
          <div className="page-card text-[12px] text-brown-light/60 leading-relaxed py-6 text-center">
            至少需要 <b>2 个配好通道的角色</b>当对手。<br />去「角色」给角色选「订阅+模型」或绑一条 API 连接即可。
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {usable.map((r) => {
                const on = picks.includes(r.id);
                const dis = !on && picks.length >= 2;
                return (
                  <button key={r.id} disabled={dis}
                    onClick={() => pickOpponent(r.id, on)}
                    className={`page-card flex flex-col items-center gap-1.5 py-3 transition-all ${on ? 'ring-2 ring-accent' : dis ? 'opacity-35' : ''}`}>
                    <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={36} />
                    <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div>
                  </button>
                );
              })}
            </div>
            <button onClick={start} disabled={picks.length !== 2 || dealing}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-gold to-accent text-cream text-sm font-medium disabled:opacity-40 shadow">
              {dealing ? '洗牌中…' : `开局（${picks.length}/2）`}
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-4 space-y-3">
      <div className="flex items-center justify-between">
        <button onClick={exitGame} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-accent"><RotateCcw size={12} /> 重开</button>
      </div>

      {/* 对手 */}
      <div className="flex gap-2">
        <Opponent idx={1} />
        <Opponent idx={2} />
      </div>

      {/* 桌面/状态 */}
      <div className="page-card min-h-[70px] flex flex-col items-center justify-center gap-1.5 py-3">
        {st.phase === 'bidding' && <div className="text-[12px] text-brown-light/60">看看手牌，要不要抢地主？</div>}
        {st.phase === 'playing' && (
          <div className="text-[12px] text-brown-light/60">
            {st.turn === 0 ? (!st.lastPlay || st.lastPlay.player === 0 ? '轮到你出牌（你先手）' : '轮到你——出牌 或 不要') : `${st.players[st.turn]?.name} 出牌中…`}
          </div>
        )}
        {st.lastPlay && st.phase === 'playing' && (
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-brown-light/35">场上最大：</span>
            <div className="flex gap-0.5">{st.lastPlay.combo.cards.map((v, i) => <Card key={i} v={v} mini />)}</div>
          </div>
        )}
        {st.err && <div className="text-[11px] text-maple">{st.err}</div>}
      </div>

      {/* 我 */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-[11px] text-brown-light/50">
          {iAmLandlord && <Crown size={13} className="text-gold fill-gold" />}
          <span>{me?.name || '我'}</span>
          <span className="text-brown-light/30">剩 {myHand.length} 张</span>
          <button onClick={() => setSortAsc((s) => !s)} className="ml-auto flex items-center gap-1 text-brown-light/40 hover:text-accent"><ArrowUpDown size={12} /> 理牌</button>
        </div>
        {/* 手牌 */}
        <div className="flex flex-wrap gap-1 justify-center py-2 min-h-[56px]">
          {sortedIdx.map((i) => (
            <Card key={i} v={myHand[i]} selected={st.selected.includes(i)} hint={false} onClick={() => st.phase !== 'over' && st.toggleSelect(i)} />
          ))}
        </div>
      </div>

      {/* 操作区 */}
      {st.phase === 'bidding' && (
        <div className="flex gap-3">
          <button onClick={() => st.decideBid(false)} className="flex-1 py-3 rounded-2xl bg-cream-dark/25 dark:bg-[#252220] text-brown text-sm font-medium">不抢</button>
          <button onClick={() => st.decideBid(true)} className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-gold to-accent text-cream text-sm font-medium shadow">抢地主 👑</button>
        </div>
      )}
      {st.phase === 'playing' && (
        <div className="flex gap-2">
          <button onClick={() => st.hint()} disabled={st.turn !== 0} className="px-3 py-3 rounded-2xl bg-gold/12 text-gold text-[13px] font-medium disabled:opacity-30 flex items-center gap-1"><Lightbulb size={14} /> 提示</button>
          <button onClick={() => st.userPass()} disabled={st.turn !== 0 || !st.lastPlay || st.lastPlay.player === 0} className="flex-1 py-3 rounded-2xl bg-cream-dark/25 dark:bg-[#252220] text-brown text-sm font-medium disabled:opacity-30">不要</button>
          <button onClick={() => st.userPlay()} disabled={st.turn !== 0 || !st.selected.length} className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-gold to-accent text-cream text-sm font-medium disabled:opacity-30 shadow">出牌</button>
        </div>
      )}

      {/* 结算 */}
      {st.phase === 'over' && st.winner !== null && (
        <div className="page-card text-center space-y-3 py-6">
          <div className="text-2xl">{(st.winner === 0) === iAmLandlord ? (st.winner === 0 ? '🎉' : '😖') : (st.winner === 0 ? '🎉' : '😖')}</div>
          <div className="text-sm font-medium text-brown">
            {(() => {
              const landlordWon = st.winner === st.landlord;
              const userIsLandlord = st.landlord === 0;
              const userWon = userIsLandlord ? landlordWon : !landlordWon;
              return userWon ? `你赢了！（${landlordWon ? '地主' : '农民'}方胜）` : `你输了（${landlordWon ? '地主' : '农民'}方胜）`;
            })()}
          </div>
          <div className="text-[11px] text-brown-light/45">{st.players[st.winner]?.name} 先出完了牌</div>
          <button onClick={() => st.reset()} className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-gold to-accent text-cream text-sm font-medium shadow">再来一局</button>
        </div>
      )}
    </div>
  );
}
