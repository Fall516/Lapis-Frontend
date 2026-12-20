import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Coins, Compass, Fish as FishIcon, Map, Package, RotateCcw, Send, ShoppingBag, Sparkles, Waves } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useFishing, type FishRole, type FishingSaveSlot } from '../stores/fishingStore';
import { noteFreshExperience } from '../utils/freshExperience';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { ModeSwitch, type PlayMode } from '../components/AutoPlayKit';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';

type Tab = 'water' | 'map' | 'bag' | 'dex';
const RARITY: Record<string, { label: string; color: string; emoji: string }> = {
  common: { label: '常见', color: '#7895a0', emoji: '·' }, uncommon: { label: '少见', color: '#5d9b72', emoji: '✦' },
  rare: { label: '稀有', color: '#5686bf', emoji: '✧' }, epic: { label: '史诗', color: '#9566b7', emoji: '◆' },
  legendary: { label: '传说', color: '#d39b39', emoji: '★' }, mythic: { label: '神话', color: '#d45c73', emoji: '✺' },
};
const SEASON_NAME: Record<string, string> = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };

export function FishingGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const setCurrentAiId = useAppStore((s) => s.setCurrentAiId);
  const st = useFishing();
  const [mode, setMode] = useState<PlayMode>('me');
  const [entrySlot, setEntrySlot] = useState<FishingSaveSlot>('player');
  const [shareTip, setShareTip] = useState('');
  const [tab, setTab] = useState<Tab>('water');
  const [custom, setCustom] = useState('');
  const activeRole = roles.find((r) => r.id === st.aiId);

  const resolveConn = (r: any): FishRole['conn'] => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    return c?.baseUrl && c.apiKey ? { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model } : undefined;
  };
  const start = (r: any) => {
    const slotToOpen: FishingSaveSlot = mode === 'auto' ? 'main' : entrySlot;
    setCurrentAiId(r.id); setTab('water');
    void st.startGame({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 2200, { includeCreativeRules: true }), conn: resolveConn(r), slot: slotToOpen })
      .then(() => {
        const fishing = useFishing.getState();
        fishing.setAutoRunning(mode === 'auto');
        if (mode === 'auto') void fishing.autoStep();
      });
  };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <div>
          <div className="text-[10px] tracking-[0.22em] uppercase text-sky/70 mb-1">AI Fishing Expedition</div>
          <h2 className="page-title flex items-center gap-2"><FishIcon size={18} className="text-sky" /> 共同钓鱼 · 暂停中</h2>
        </div>
        <Expl text="现在处于暂停选择态，不会自动抛竿、扣鱼饵或让TA出发。你手动钓、让TA亲自钓、从聊天或漫游出发，操作的都是同一份钓鱼账号和存档；包含81种鱼、11片水域、四季鱼群、宝箱、潜水远征与大遗迹。" />
        <ModeSwitch mode={mode} onChange={(m) => { setMode(m); if (m === 'auto') setEntrySlot('main'); }} autoHint="选好TA后让当前聊天里的同一个TA在TA自己的存档里完成一段远征，结算后暂停。" />
        {mode === 'me' && (
          <div className="flex gap-2 border-b border-brown-light/15 pb-2.5 text-[11px]">
            <button type="button" onClick={() => setEntrySlot('player')} className={`flex-1 py-2 border-b-2 transition ${entrySlot === 'player' ? 'border-sky text-brown font-medium' : 'border-transparent text-brown-light/45'}`}>
              我的独立钓鱼存档（与TA存档不互通）
            </button>
            <button type="button" onClick={() => setEntrySlot('main')} className={`flex-1 py-2 border-b-2 transition ${entrySlot === 'main' ? 'border-sky text-brown font-medium' : 'border-transparent text-brown-light/45'}`}>
              查看 / 操作 TA 的垂钓存档
            </button>
          </div>
        )}
        {mode === 'auto' && <div className="page-card"><Expl label="查看本趟如何运行" text="当前聊天窗口里的TA会先看到完整真实存档，再亲自选择地点、鱼饵、补给、抛竿、潜水或遗迹路线；引擎结算后，同一个TA会自动回聊天把鱼名、品质、尺寸、价值和感受说清楚。默认一趟2次模型生成，只有真实分岔才继续，最多3次选择。" /></div>}
        {roles.length === 0 ? <div className="page-card text-[12px] text-brown-light/60 py-6 text-center">还没有TA，先去「角色」建立一位。</div> : (
          <div className="grid grid-cols-3 gap-2">
            {roles.map((r) => (
              <button key={r.id} onClick={() => start(r)} className="page-card flex flex-col items-center gap-1.5 py-3 hover:ring-2 hover:ring-sky active:scale-[0.98] transition-all">
                <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={38} />
                <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div>
                <div className="text-[9px] text-brown-light/35">{mode === 'me' && entrySlot === 'player' ? '进入我的独立鱼篓' : '进入TA的存档'}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (st.loading || !st.game) return (
    <div className="h-full flex flex-col items-center justify-center gap-3 text-brown-light/55">
      <div className="text-4xl animate-bounce">🎣</div><div className="text-[12px]">正在找到那片属于{st.name}的水域…</div>
      {st.error && <div className="text-[11px] text-red-500 max-w-xs text-center">{st.error}</div>}
    </div>
  );

  const game = st.game;
  const location = game.locations.find((l) => l.current) || game.locations[0];
  const baitCount = game.baits.reduce((n, b) => n + b.count, 0);
  const pending = !!game.dive?.pending;
  const run = (command: string) => void st.command(command);
  const tabs: Array<{ id: Tab; label: string; icon: typeof Waves; badge?: number }> = [
    { id: 'water', label: '水边', icon: Waves }, { id: 'map', label: '地图', icon: Map },
    { id: 'bag', label: '行囊', icon: Package, badge: game.catches.length + game.pendingChests.length },
    { id: 'dex', label: '图鉴', icon: BookOpen, badge: game.encyclopedia.length },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-4 pt-3 shrink-0 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
          <div className="flex items-center gap-2">
            {st.saveSlot === 'main' && <button disabled={st.busy} onClick={() => { st.setAutoRunning(true); void st.autoStep(); }} className="rounded-full bg-mint/10 px-2.5 py-1 text-[9px] text-mint disabled:opacity-40">请{st.name}亲自再玩一段</button>}
            {st.saveSlot === 'player' && st.game.catches.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const latest = st.game!.catches[st.game!.catches.length - 1];
                  noteFreshExperience(st.aiId, `我在自己的独立钓鱼存档里刚钓到了「${latest.fish.name}」（${latest.size}${latest.fish.unit}，图鉴已开 ${st.game!.encyclopedia.length}/${st.game!.encyclopediaTotal}），拿给你看看`);
                  setShareTip(`已记下「${latest.fish.name}」，回聊天和${st.name}说一句话TA就看到了`);
                  setTimeout(() => setShareTip(''), 3500);
                }}
                className="px-2.5 py-1 text-[9.5px] text-sky border-b border-sky/50"
              >
                晒鱼给{st.name}看
              </button>
            )}
            <button onClick={() => st.reset()} className="flex items-center gap-1 text-[10px] text-brown-light/45"><RotateCcw size={11} /> 换TA</button>
          </div>
        </div>
        {/* 双存档实时切换与同世界进度对照 */}
        <div className="flex items-center justify-between gap-2 border-b border-brown-light/12 pb-1.5 text-[10.5px]">
          <div className="flex gap-3">
            <button
              type="button"
              disabled={st.busy || st.loading}
              onClick={() => void st.switchSaveSlot('player')}
              className={`pb-1 border-b-2 transition ${st.saveSlot === 'player' ? 'border-sky text-brown font-medium' : 'border-transparent text-brown-light/45'}`}
            >
              我的独立存档
            </button>
            <button
              type="button"
              disabled={st.busy || st.loading}
              onClick={() => void st.switchSaveSlot('main')}
              className={`pb-1 border-b-2 transition ${st.saveSlot === 'main' ? 'border-mint text-brown font-medium' : 'border-transparent text-brown-light/45'}`}
            >
              {st.name}的存档
            </button>
          </div>
          {st.peerGame && (
            <span className="text-[9.5px] text-brown-light/45 truncate">
              {st.saveSlot === 'player' ? `${st.name}那边：图鉴 ${st.peerGame.encyclopedia.length}/${st.peerGame.encyclopediaTotal} · ${st.peerGame.points}点` : `我的独立档：图鉴 ${st.peerGame.encyclopedia.length}/${st.peerGame.encyclopediaTotal} · ${st.peerGame.points}点`}
            </span>
          )}
        </div>
        {shareTip && <div className="text-[10px] text-sky px-1">{shareTip}</div>}
        <div className="page-card !p-3 flex items-center gap-3">
          <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={38} />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-brown font-medium truncate">{st.saveSlot === 'player' ? '我的独立鱼篓' : `${st.name}的鱼篓`} · {location.name}</div>
            <div className="text-[10px] text-brown-light/45 truncate">{game.season.name}季 · 回合 {game.turn} · 种子 {game.seed}</div>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] text-brown-light/60 text-right">
            <span className="flex items-center gap-1"><Coins size={11} className="text-accent" />{game.points}</span><span>🎣 {baitCount}</span>
            <span>🤿 {game.oxygen}</span><span>✦ {game.encyclopedia.length}/{game.encyclopediaTotal}</span>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-cream-dark/10 dark:bg-white/5">
          {tabs.map((t) => <button key={t.id} onClick={() => setTab(t.id)} className={`relative flex items-center justify-center gap-1 py-2 rounded-xl text-[10px] transition-all ${tab === t.id ? 'bg-white/80 dark:bg-[#2a2724] text-brown shadow-sm' : 'text-brown-light/45'}`}><t.icon size={12} />{t.label}{t.badge ? <span className="text-[8px] opacity-60">{t.badge}</span> : null}</button>)}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6 pt-3 space-y-3">
        {st.error && <div className="rounded-xl border border-red-300/40 bg-red-50/60 dark:bg-red-950/20 px-3 py-2 text-[11px] text-red-600">{st.error}</div>}
        {tab === 'water' && <WaterTab game={game} location={location} busy={st.busy} output={st.output} autoNote={st.autoNote} pending={pending} run={run} />}
        {tab === 'map' && <MapTab game={game} busy={st.busy} run={run} />}
        {tab === 'bag' && <BagTab game={game} busy={st.busy} run={run} />}
        {tab === 'dex' && <DexTab game={game} />}

        <div className="page-card !p-3 space-y-2 border-mint/15">
          <div className="flex items-center gap-1.5 text-[11px] text-brown"><Sparkles size={13} className="text-mint" /> {st.name}愿意说出来的打算</div>
          {st.thoughts.length ? <div className="space-y-1.5">{st.thoughts.slice(0, 4).map((t) => <div key={`${t.at}-${t.command}`} className="rounded-xl bg-mint/5 px-2.5 py-2"><div className="text-[10px] leading-relaxed text-brown-light/65">{t.text}</div><div className="mt-1 text-[8px] font-mono text-mint/65">{t.source === 'chat' ? '从聊天出发' : '自动远征'} · {t.command}</div></div>)}</div> : <div className="text-[10px] leading-relaxed text-brown-light/45">开启「TA自己玩」，或在聊天里等TA决定去钓鱼后，这里会留下TA愿意表达的打算；不会展示或伪造模型内部隐藏推理。</div>}
          <Expl label="查看钓鱼如何写入共同记忆" text="共同记忆会带入稳定核心、交接卡和近期重要经历；稀有鱼、传说与大遗迹会写回共同记忆。普通每一竿只留在钓鱼存档，避免记忆变脏和额度上涨。" />
          {st.autoRunning && <div className="text-[9px] text-sky">已把真实存档交给当前聊天会话，{st.name}正在亲自选择；切到聊天不会中断。</div>}
        </div>

        <div className="page-card !p-3 space-y-2 border-sky/15">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] text-brown"><Sparkles size={13} className="text-accent" /> 水域主持</div>
            <button disabled={st.directorBusy || st.busy} onClick={() => void st.refreshDirector(true)} className="text-[10px] text-sky disabled:opacity-40">{st.directorBusy ? '正在听风…' : st.director ? '换一批传闻' : '请系统AI看水势'}</button>
          </div>
          {st.director ? <>
            <div><div className="text-[12px] text-brown font-medium">{st.director.headline}</div><div className="text-[10px] leading-relaxed text-brown-light/55 mt-0.5">{st.director.rumor}</div></div>
            <div className="grid gap-1.5">{st.director.choices.map((c) => <button key={`${c.title}-${c.command}`} disabled={st.busy} onClick={() => run(c.command)} className="text-left rounded-xl border border-cream-dark/25 dark:border-accent/12 px-3 py-2 hover:border-sky/40 disabled:opacity-40"><div className="text-[11px] text-brown">{c.title}</div><div className="text-[9px] text-brown-light/45 mt-0.5">{c.reason}</div><div className="text-[9px] font-mono text-sky/70 mt-1">{c.command}</div></button>)}</div>
          </> : <Expl label="查看水域主持说明" text="系统AI只写地图传闻、委托和候选路线；真实鱼、点数和奖励仍由确定性引擎结算。不开也能完整游玩。" />}
        </div>

        <form onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { run(custom); setCustom(''); } }} className="flex gap-2">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="输入完整指令，如 buy oxygen 5; dive 5" className="flex-1 min-w-0 rounded-xl border border-cream-dark/30 dark:border-accent/15 bg-white/55 dark:bg-[#221f1c]/55 px-3 py-2 text-[11px] text-brown outline-none focus:border-sky/50" />
          <button disabled={st.busy || !custom.trim()} className="w-10 rounded-xl bg-sky/15 text-sky flex items-center justify-center disabled:opacity-35"><Send size={14} /></button>
        </form>
        <div className="flex justify-center"><button onClick={() => { if (window.confirm('这会清空当前TA的钓鱼存档，确定重开吗？')) void st.newGame(); }} className="text-[9px] text-brown-light/30 hover:text-red-400">重开这一份存档</button></div>
      </div>
    </div>
  );
}

function WaterTab({ game, location, busy, output, autoNote, pending, run }: { game: any; location: any; busy: boolean; output: string; autoNote: string; pending: boolean; run: (s: string) => void }) {
  const [bait, setBait] = useState('');
  const [castFeel, setCastFeel] = useState<number>(68);
  const activeBaits = game.baits.filter((b: any) => b.count > 0);
  const baitCount = activeBaits.reduce((n: number, b: any) => n + b.count, 0);
  useEffect(() => { if (bait && !activeBaits.some((b: any) => b.id === bait)) setBait(''); }, [bait, activeBaits]);
  return <>
    <div className="relative overflow-hidden rounded-3xl min-h-[168px] p-4 text-white" style={{ background: 'radial-gradient(circle at 78% 18%,rgba(255,244,196,.55),transparent 24%),linear-gradient(155deg,#608aa5 0%,#75a9b4 48%,#496f83 100%)' }}>
      <div className="absolute -right-10 -bottom-12 w-40 h-40 rounded-full border-[18px] border-white/8" />
      <div className="relative z-10 max-w-[85%]"><div className="text-[10px] tracking-[.18em] uppercase opacity-65">{game.season.name} · {game.season.description}</div><div className="text-xl font-medium mt-1">{location.name}</div><div className="text-[11px] leading-relaxed opacity-80 mt-1.5">{location.description}</div></div>
      <div className="absolute left-4 bottom-3 right-4 text-[10px] italic opacity-70">“{location.character}”</div>
    </div>
    {pending ? <div className="page-card !p-3 border-accent/30 space-y-2"><div className="text-[12px] text-accent">✨ 大遗迹正在等待选择</div><div className="text-[10px] text-brown-light/55">查看下方游戏原文里的选项与氧气消耗。远征中只能选择或返航。</div><div className="grid grid-cols-4 gap-1.5">{[1,2,3].map((n) => <button key={n} disabled={busy} onClick={() => run(`choose ${n}`)} className="rounded-xl bg-accent/10 py-2 text-[11px] text-accent">选 {n}</button>)}<button disabled={busy} onClick={() => run('surface')} className="rounded-xl bg-cream-dark/15 py-2 text-[11px] text-brown-light">返航</button></div></div> : <>
      <div className="page-card !p-3 space-y-2.5">
        <div className="flex items-center justify-between"><div className="text-[11px] text-brown">手动选点抛竿</div><select value={bait} onChange={(e) => setBait(e.target.value)} className="text-[10px] bg-transparent text-brown-light outline-none"><option value="">自动用最便宜的饵</option>{activeBaits.map((b: any) => <option key={b.id} value={b.id}>{b.name} ×{b.count}</option>)}</select></div>
        <label className="block space-y-1 text-[10px] text-brown-light/55">
          <div className="flex justify-between">
            <span>落漂距离：{castFeel < 35 ? '浅滩芦苇边' : castFeel < 75 ? '中流漩涡带' : '深水暗礁区'}</span>
            <span className="font-mono">{castFeel}%</span>
          </div>
          <input type="range" min={10} max={100} value={castFeel} onChange={(e) => setCastFeel(Number(e.target.value))} className="w-full accent-sky" />
        </label>
        <div className="grid grid-cols-3 gap-1.5"><button disabled={busy || baitCount <= 0} onClick={() => run(`cast${bait ? ` ${bait}` : ''}`)} className="rounded-xl bg-sky/12 py-2 text-[11px] text-sky disabled:opacity-35">抛竿 1 次</button><button disabled={busy || baitCount <= 0} onClick={() => run(`cast${bait ? ` ${bait}` : ''} 5 stop=new,rare,event`)} className="rounded-xl bg-sky/15 py-2 text-[11px] text-sky disabled:opacity-35">连钓 5 竿·遇奇停</button><button disabled={busy || baitCount <= 0} onClick={() => run(`cast${bait ? ` ${bait}` : ''} 10 stop=new,rare,event`)} className="rounded-xl bg-sky/20 py-2 text-[11px] text-sky disabled:opacity-35">远钓 10 竿</button></div>
      </div>
      <div className="page-card !p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] text-brown"><ShoppingBag size={12} /> 补给与点数</div>
        <div className="rounded-xl bg-mint/5 px-2.5 py-2"><Expl label="查看点数与救急鱼饵说明" text="点数不会随时间自动恢复；卖鱼或宝物、首次发现、宝箱和水域事件都能获得。你不想卖鱼也没关系：饵料为 0 时每天可免费领一次救急蚯蚓 ×3。" /></div>
        {game.freeBait > 0 && <div className="rounded-xl bg-sky/8 px-2.5 py-2 text-[9px] leading-relaxed text-sky">河神祝福：还可免耗饵 {game.freeBait} 竿。它不是饵料库存，手里仍要至少有 1 条饵才能抛竿。</div>}
        {baitCount === 0 && <button disabled={busy || !game.rationAvailable} onClick={() => run('ration')} className="w-full rounded-xl border border-mint/30 bg-mint/10 px-3 py-2.5 text-left disabled:opacity-45"><div className="text-[11px] text-mint">{game.rationAvailable ? '领取今日救急蚯蚓 ×3（免费）' : '今日救急饵已经领取过'}</div><div className="mt-0.5 text-[9px] text-brown-light/50">{game.rationAvailable ? '不扣点数，不用卖鱼；按台北时间每天一次。' : '明天会重新开放；也可以卖渔获或宝物换点数。'}</div></button>}
        <div className="grid grid-cols-2 gap-1.5">{game.baits.map((b: any) => <button key={b.id} disabled={busy || game.points < b.cost * 5} onClick={() => run(`buy ${b.id} 5`)} className="rounded-xl border border-cream-dark/25 px-2 py-2 text-left disabled:opacity-35"><div className="text-[10px] text-brown">{b.name} ×5</div><div className="text-[9px] text-brown-light/45">{b.cost * 5}点 · 现有{b.count}</div></button>)}<button disabled={busy || !game.oxygenAvailable || game.points < game.oxygenPack5Cost} onClick={() => run('buy oxygen 5')} className="rounded-xl border border-sky/20 px-2 py-2 text-left disabled:opacity-35"><div className="text-[10px] text-brown">氧气瓶 ×5</div><div className="text-[9px] text-brown-light/45">{game.oxygenAvailable ? `${game.oxygenPack5Cost}点 · 现有${game.oxygen}` : '拼出首张藏宝图后上架'}</div></button></div>
      </div>
      <button disabled={busy || game.oxygen <= 0} onClick={() => run('dive 8 stop=new,rare,event')} className="w-full rounded-2xl border border-sky/25 bg-sky/8 py-3 text-[11px] text-sky disabled:opacity-35"><Waves size={13} className="inline mr-1" />潜水远征 · 带8瓶内预算</button>
    </>}
    {autoNote && <div className="text-[10px] text-mint px-1">{autoNote}</div>}
    <OutputCard output={output} busy={busy} />
  </>;
}

function MapTab({ game, busy, run }: { game: any; busy: boolean; run: (s: string) => void }) {
  return <div className="space-y-2"><div className="page-card !p-3"><Expl label="查看地图、季节与潜水说明"><Compass size={13} className="inline mr-1 text-sky" />地图不是装饰：不同地点与季节拥有不同鱼群。锁住的水域会在点数够时由 <code>goto</code> 自动购买；当地藏宝图拼齐后才能潜入水下。</Expl></div>{game.locations.map((l: any, i: number) => { const seasonal = l.seasons.includes(game.season.id); return <button key={l.id} disabled={busy || l.current || !seasonal || (!l.unlocked && game.points < l.unlockCost)} onClick={() => run(`goto ${l.id}`)} className={`w-full page-card !p-3 text-left transition-all disabled:opacity-45 ${l.current ? 'ring-2 ring-sky/35' : ''}`}><div className="flex items-start gap-3"><div className="w-9 h-9 rounded-full bg-sky/10 flex items-center justify-center text-[12px] text-sky shrink-0">{String(i + 1).padStart(2, '0')}</div><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><span className="text-[12px] text-brown font-medium">{l.name}</span><span className="text-[9px] text-brown-light/40">{l.current ? '正在这里' : l.unlocked ? seasonal ? '已解锁' : '本季关闭' : `${l.unlockCost}点`}</span></div><div className="text-[10px] text-brown-light/50 leading-relaxed mt-1">{l.description}</div><div className="flex gap-2 mt-1.5 text-[9px]"><span className={l.diveUnlocked ? 'text-sky' : 'text-brown-light/35'}>🤿 {l.diveUnlocked ? '潜点已开' : `地图碎片 ${l.mapFragments}`}</span><span className="text-brown-light/35">季节 {l.seasons.map((s: string) => SEASON_NAME[s] || s).join('·')}</span></div></div></div></button>; })}</div>;
}

function BagTab({ game, busy, run }: { game: any; busy: boolean; run: (s: string) => void }) {
  const chests = game.pendingChests as any[];
  return <div className="space-y-3"><div className="flex items-center justify-between"><div className="text-[11px] text-brown">渔篓 · {game.catches.length}条</div>{game.catches.length > 0 && <button disabled={busy} onClick={() => run('sell all')} className="text-[10px] text-accent">全部卖出</button>}</div>{game.catches.length ? <div className="grid gap-1.5">{game.catches.slice().reverse().map((c: any) => { const r = RARITY[c.fish.rarity] || RARITY.common; return <div key={c.instance_id} className="page-card !p-3 flex items-center gap-3"><div className="text-xl">🐟</div><div className="min-w-0 flex-1"><div className="text-[11px] text-brown truncate">{r.emoji} {c.fish.name} · {c.size}{c.fish.unit}</div><div className="text-[9px]" style={{ color: r.color }}>{r.label} · {c.value}点</div></div><button disabled={busy} onClick={() => run(`sell ${c.instance_id}`)} className="text-[9px] text-brown-light/45">卖出</button></div>; })}</div> : <div className="page-card py-7 text-center text-[11px] text-brown-light/40">渔篓还是空的。</div>}
    {!!chests.length && <div className="space-y-1.5"><div className="text-[11px] text-brown">待开宝箱</div>{chests.map((c, i) => { const id = c.uid || c.chest_uid || c.id; return <button key={String(id || i)} disabled={busy || !id} onClick={() => run(`open ${id}`)} className="w-full page-card !p-3 text-left text-[11px] text-accent">🧰 宝箱 {String(id || i + 1)} · 点此开启</button>; })}</div>}
    {!!game.items.length && <div className="space-y-1.5"><div className="text-[11px] text-brown">宝物</div>{game.items.map((it: any) => <div key={it.id} className="page-card !p-3"><div className="text-[11px] text-brown">✨ {it.name} ×{it.count}</div><div className="text-[9px] text-brown-light/45 mt-1">{it.description}</div>{it.value > 0 && <button disabled={busy} onClick={() => run(`sell item ${it.id}`)} className="text-[9px] text-accent mt-1">卖出 · {it.value}点</button>}</div>)}</div>}
  </div>;
}

function DexTab({ game }: { game: any }) {
  const [filter, setFilter] = useState('all');
  const rows = useMemo(() => filter === 'all' ? game.encyclopedia : game.encyclopedia.filter((f: any) => f.rarity === filter), [game.encyclopedia, filter]);
  return <div className="space-y-3"><div className="flex gap-1.5 overflow-x-auto">{['all','common','uncommon','rare','epic','legendary','mythic'].map((r) => <button key={r} onClick={() => setFilter(r)} className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] ${filter === r ? 'bg-sky/15 text-sky' : 'bg-cream-dark/10 text-brown-light/45'}`}>{r === 'all' ? `已发现 ${game.encyclopedia.length}` : RARITY[r]?.label || r}</button>)}</div>{rows.length ? <div className="grid grid-cols-2 gap-2">{rows.map((f: any) => { const r = RARITY[f.rarity] || RARITY.common; return <div key={f.id} className="page-card !p-3"><div className="flex items-start justify-between"><div className="text-[12px] text-brown">{r.emoji} {f.name}</div><div className="text-[9px]" style={{ color: r.color }}>{r.label}</div></div><div className="text-[9px] text-brown-light/45 leading-relaxed mt-1.5 line-clamp-3">{f.description}</div><div className="text-[8px] text-brown-light/30 mt-2">见过{f.count}次 · 最大{f.max_size}{f.unit}{f.dive ? ' · 水下' : ''}</div></div>; })}</div> : <div className="page-card py-8 text-center text-[11px] text-brown-light/40">这一栏还没有发现。未知鱼不会提前剧透。</div>}</div>;
}

function OutputCard({ output, busy }: { output: string; busy: boolean }) {
  return <div className="page-card !p-3"><div className="flex items-center justify-between mb-2"><span className="text-[10px] tracking-[.15em] uppercase text-brown-light/40">Expedition Log</span>{busy && <span className="text-[9px] text-sky animate-pulse">水面正在回应…</span>}</div><pre className="whitespace-pre-wrap break-words font-sans text-[10px] leading-[1.65] text-brown-light/70 max-h-72 overflow-y-auto">{output || '水面还很安静。'}</pre></div>;
}
