import { useEffect, useRef, useState } from 'react';
import { Puzzle, Dices, Heart, Sparkles, Theater, Shell, MessageSquare, Zap, HelpCircle, Leaf, RefreshCw, Plus, Spade, Hash, Club, Grid3x3, Fish, Sprout, Layers, Briefcase, UtensilsCrossed, FlaskConical, Castle, Skull, Orbit, Check, ArrowLeft, AlertTriangle } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { useAppStore } from '../stores/appStore';
import { useChatStore, resolveRoleConn } from '../stores/chatStore';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { QAPage } from './QAPage';
import { DoudizhuGame } from './DoudizhuGame';
import { GuessNumberGame } from './GuessNumberGame';
import { BlackjackGame } from './BlackjackGame';
import { GomokuGame } from './GomokuGame';
import { FishingGame } from './FishingGame';
import { FarmingGame } from './FarmingGame';
import { useFishing } from '../stores/fishingStore';
import { useFarming } from '../stores/farmingStore';
import { DestinyGame } from './DestinyGame';
import { OfficeGame } from './OfficeGame';
import { CookingGame } from './CookingGame';
import { EcosystemGame } from './EcosystemGame';
import { TowerDefGame } from './TowerDefGame';
import { CocGame } from './CocGame';
import { ParallelWorldGame } from './ParallelWorldGame';
import { ArcadeProfileCard } from '../components/ArcadeProfileCard';
import { useArcade } from '../stores/arcadeStore';
// 二一七一批·进行中小点：四家有存档游戏的查询口（这些 store 本就随上面四个页面组件进本 chunk，零体积增量）
// 二三四三批：斗地主续局上线，小点补上第五家；二三四四批：塔防第六家
import { hasSavedGame } from '../stores/parallelWorldStore';
import { hasSavedCocGame } from '../stores/cocStore';
import { hasSavedCardGame, useGameCards } from '../stores/gameCardStore';
import { savedEcoSnapshot } from '../stores/ecosystemStore';
import { savedDdzSnapshot } from '../stores/doudizhuStore';
import { savedTdSnapshot } from '../stores/towerDefStore';

type Game = 'menu' | 'truth-dare' | 'fortune' | 'dice' | 'scenario' | 'turtle-soup' | 'word-chain' | 'quickfire' | 'qa' | 'doudizhu' | 'guess-number' | 'blackjack' | 'gomoku' | 'fishing' | 'farming' | 'destiny' | 'office' | 'cooking' | 'ecosystem' | 'towerdef' | 'coc' | 'parallel';
let retainedGame: Game = 'menu';

export function GamesPage() {
  const [game, setGame] = useState<Game>(() => {
    // 五六五〇批：空柜回抽奖屋时先回到大厅，否则可能还停在钓鱼/农场子页，卡片和屋都不在。
    try {
      if (sessionStorage.getItem('pgy-open-gacha-shop')) {
        retainedGame = 'menu';
        return 'menu';
      }
    } catch { /* 读不到走下面旧口径 */ }
    return (retainedGame === 'fishing' || retainedGame === 'farming') ? 'menu' : retainedGame;
  });
  const chooseGame = (next: Game) => {
    // 钓鱼/农场都是共同账号：重新点进页面只回到暂停选择态，不重开/删除后端存档，也不自动扣资源。
    if (next === 'fishing') useFishing.getState().reset();
    if (next === 'farming') useFarming.getState().reset();
    retainedGame = next; setGame(next);
  };
  // 选角色：游戏发给选中的角色(而不是老写死的默认name)。选了就把它设为当前聊天角色，走正常路由(带记忆/通道)。
  const { viewAiId } = useRoleView('games');
  const setCurrentAiId = useAppStore((s) => s.setCurrentAiId);
  const roles = useAppStore((s) => s.roles);
  const gameRole = roles.find((r) => r.id === viewAiId);
  const sendGame = (text: string, gameKey: string) => {
    const aiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : useAppStore.getState().currentAiId;
    if (aiId) useArcade.getState().recordPlay(aiId, gameKey);
    if (viewAiId && viewAiId !== '__all__') setCurrentAiId(viewAiId);
    useChatStore.getState().sendMessage(text);
  };
  // 五七二〇批：情景扮演/海龟汤/成语接龙/快问快答本来就在聊天里演，发完题必须把人带过去。
  // 真心话/运势/骰子仍留在本页点按钮，不走这条。跳转零 fetch 零新消息。抽奖屋钥匙一字不改。
  const goChatForChatGame = () => {
    const st = useAppStore.getState();
    const aiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : st.currentAiId;
    if (aiId) st.setCurrentAiId(aiId);
    st.setPage('chat');
  };
  const [tdResult, setTdResult] = useState<{ type: string; text: string } | null>(null);
  const [tdPick, setTdPick] = useState<'truth' | 'dare' | null>(null);
  const [fortune, setFortune] = useState<{ text: string; emoji: string } | null>(null);
  const [diceResult, setDiceResult] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const effAiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : useAppStore.getState().currentAiId;
  const handleRefresh = () => {
    setRefreshing(true);
    window.dispatchEvent(new Event('viz-refresh'));
    setTimeout(() => setRefreshing(false), 350);
  };
  const drawTD = (type: 'truth' | 'dare') => {
    setTdPick(type);
    sendGame(`[游戏]随机出一个情侣${type === 'truth' ? '真心话' : '大冒险'}题目，一句话，不要前言。`, 'truth-dare');
    setTdResult({ type: type === 'truth' ? '真心话' : '大冒险', text: 'TA正在想题目...' });
  };

  const drawFortune = () => {
    sendGame('[游戏]今日恋爱运势签，emoji+一句话，不要前言。', 'fortune');
    setFortune({ text: 'TA正在抽签...', emoji: '🔮' });
  };

  const rollDice = () => {
    setRolling(true);
    setDiceResult(null);
    sendGame('[游戏]随机甜蜜骰子任务（亲密动作/撒娇/情话），一句话。', 'dice');
    setTimeout(() => {
      setDiceResult('TA正在掷骰子...');
      setRolling(false);
    }, 800);
  };

  const startScenario = () => {
    setGame('scenario');
    sendGame('[游戏]设计情景角色扮演小剧场：给场景设定+分配角色+开场白。有剧情张力，直接开始。', 'scenario');
    goChatForChatGame();
  };

  const startTurtleSoup = () => {
    setGame('turtle-soup');
    sendGame('[游戏]出一道海龟汤：给汤面（简短悬念故事），User用是/不是/不相关来猜汤底。先给汤面。', 'turtle-soup');
    goChatForChatGame();
  };

  const startWordChain = () => {
    setGame('word-chain');
    sendGame('[游戏]成语接龙！你先出词，谐音算，接不上输，输了要惩罚。要有气氛。', 'word-chain');
    goChatForChatGame();
  };

  const startQuickfire = () => {
    setGame('quickfire');
    sendGame('[游戏]快问快答10题，关于我们/脑筋急转弯/二选一，直接问第一题。', 'quickfire');
    goChatForChatGame();
  };

  const games = [
    { id: 'truth-dare' as const, icon: Heart, title: '真心话大冒险', desc: 'TA随机出题', gradient: 'from-rose-warm/10 to-rose-deep/6', iconColor: 'text-rose-warm', onClick: () => setGame('truth-dare') },
    { id: 'fortune' as const, icon: Sparkles, title: '今日运势', desc: 'TA抽签', gradient: 'from-lavender/10 to-lavender-light/12', iconColor: 'text-lavender', onClick: () => setGame('fortune') },
    { id: 'dice' as const, icon: Dices, title: '骰子任务', desc: '随机甜蜜指令', gradient: 'from-sky/10 to-mint/6', iconColor: 'text-sky', onClick: () => setGame('dice') },
    {
      id: 'qa' as const, icon: HelpCircle, title: '今日问答', desc: '两人各自回答',
      gradient: 'from-peach/10 to-autumn/6', iconColor: 'text-peach',
      onClick: () => {
        if (effAiId) useArcade.getState().recordPlay(effAiId, 'qa');
        setGame('qa');
      },
    },
    { id: 'scenario' as const, icon: Theater, title: '情景扮演', desc: 'TA设计小剧场', gradient: 'from-peach/12 to-gold/8', iconColor: 'text-peach', onClick: startScenario },
    { id: 'turtle-soup' as const, icon: Shell, title: '海龟汤', desc: '情境推理猜谜', gradient: 'from-mint/10 to-sky/6', iconColor: 'text-mint', onClick: startTurtleSoup },
    { id: 'word-chain' as const, icon: MessageSquare, title: '成语接龙', desc: '谐音也算', gradient: 'from-lavender-light/15 to-lavender/8', iconColor: 'text-lavender', onClick: startWordChain },
    { id: 'quickfire' as const, icon: Zap, title: '快问快答', desc: '10个问题不许想太久', gradient: 'from-rose-warm/8 to-peach/8', iconColor: 'text-rose-warm', onClick: startQuickfire },
    { id: 'doudizhu' as const, icon: Spade, title: '斗地主', desc: '和两个角色开一局', gradient: 'from-gold/12 to-accent/8', iconColor: 'text-gold', onClick: () => setGame('doudizhu') },
    { id: 'guess-number' as const, icon: Hash, title: '猜数字', desc: '和TA猜 1A2B', gradient: 'from-mint/12 to-sky/8', iconColor: 'text-mint', onClick: () => setGame('guess-number') },
    { id: 'blackjack' as const, icon: Club, title: '21点', desc: 'TA当庄家发牌', gradient: 'from-rose-warm/12 to-maple/8', iconColor: 'text-rose-warm', onClick: () => setGame('blackjack') },
    { id: 'gomoku' as const, icon: Grid3x3, title: '五子棋', desc: '和TA下一盘', gradient: 'from-brown-light/12 to-accent/8', iconColor: 'text-brown', onClick: () => setGame('gomoku') },
    { id: 'fishing' as const, icon: Fish, title: '一起钓鱼', desc: '十一片水域·潜水遗迹·AI同行', gradient: 'from-sky/12 to-mint/8', iconColor: 'text-sky', onClick: () => chooseGame('fishing') },
    { id: 'farming' as const, icon: Sprout, title: 'TA的真实农场', desc: '123种作物·土地·矿井·探险', gradient: 'from-mint/12 to-sky/8', iconColor: 'text-mint', onClick: () => chooseGame('farming') },
    { id: 'destiny' as const, icon: Layers, title: '命运牌阵', desc: 'TA讲一个故事开场', gradient: 'from-accent/12 to-rose-warm/8', iconColor: 'text-accent', onClick: () => setGame('destiny') },
    { id: 'office' as const, icon: Briefcase, title: '互联网打工人', desc: '陪TA上班摸鱼', gradient: 'from-brown-light/12 to-sky/8', iconColor: 'text-brown', onClick: () => setGame('office') },
    { id: 'cooking' as const, icon: UtensilsCrossed, title: '上桌吃饭', desc: '一起做饭TA尝', gradient: 'from-maple/12 to-rose-warm/8', iconColor: 'text-maple', onClick: () => setGame('cooking') },
    { id: 'ecosystem' as const, icon: FlaskConical, title: '瓶中生态', desc: '投放物种看演化', gradient: 'from-mint/12 to-sky/8', iconColor: 'text-mint', onClick: () => setGame('ecosystem') },
    { id: 'towerdef' as const, icon: Castle, title: '字里塔防', desc: '造塔守基地', gradient: 'from-accent/12 to-maple/8', iconColor: 'text-accent', onClick: () => setGame('towerdef') },
    { id: 'coc' as const, icon: Skull, title: '克苏鲁跑团', desc: 'TA当KP一起跑团', gradient: 'from-brown/12 to-accent/8', iconColor: 'text-accent', onClick: () => setGame('coc') },
    { id: 'parallel' as const, icon: Orbit, title: '平行时空', desc: '选个世界和TA快穿', gradient: 'from-lavender/12 to-sky/8', iconColor: 'text-lavender', onClick: () => setGame('parallel') },
  ];

  // 三四三批·小游戏入口长按排序：只保存入口 id，不碰游戏/农场/钓鱼真实存档。
  // 每次加载都和当前完整清单对账，因此以后新增游戏会自动补在末尾，旧游戏也不会被旧排序吞掉。
  const [gameOrder, setGameOrder] = useState<string[]>(() => {
    const ids = games.map((g) => g.id);
    try {
      const saved = JSON.parse(localStorage.getItem('pgy-game-order-v1') || '[]');
      const known = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string' && ids.some((knownId) => knownId === id)) : [];
      return [...new Set([...known, ...ids])];
    } catch {
      return ids;
    }
  });
  const [dragGameId, setDragGameId] = useState<string | null>(null);
  const gameRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pressRef = useRef<{ id: string; x: number; y: number; pointerId: number; timer: number | null; active: boolean } | null>(null);
  const suppressClickUntil = useRef(0);

  useEffect(() => {
    try { localStorage.setItem('pgy-game-order-v1', JSON.stringify(gameOrder)); } catch { /* 隐私模式不影响本次排序 */ }
  }, [gameOrder]);

  const orderedGames = [...games].sort((a, b) => gameOrder.indexOf(a.id) - gameOrder.indexOf(b.id));
  const clearPress = () => {
    if (pressRef.current?.timer != null) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  };
  const handleGamePointerDown = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearPress();
    const press = { id, x: e.clientX, y: e.clientY, pointerId: e.pointerId, timer: null as number | null, active: false };
    press.timer = window.setTimeout(() => {
      press.timer = null;
      press.active = true;
      setDragGameId(id);
      try { navigator.vibrate?.(18); } catch { /* 不支持震动就算了 */ }
    }, 420);
    pressRef.current = press;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 老浏览器继续靠普通pointer事件 */ }
  };
  const handleGamePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    if (!press.active) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) clearPress();
      return;
    }
    e.preventDefault();
    const over = Object.entries(gameRefs.current).find(([, el]) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    })?.[0];
    if (!over || over === press.id) return;
    setGameOrder((prev) => {
      const next = [...prev];
      const from = next.indexOf(press.id);
      const to = next.indexOf(over);
      if (from < 0 || to < 0 || from === to) return prev;
      next.splice(from, 1);
      next.splice(to, 0, press.id);
      return next;
    });
  };
  const handleGamePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const wasActive = !!pressRef.current?.active;
    if (wasActive) suppressClickUntil.current = Date.now() + 700;
    clearPress();
    setDragGameId(null);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  if (game === 'qa') {
    return <QAPage />;
  }
  if (game === 'doudizhu') {
    return <DoudizhuGame onExit={() => setGame('menu')} />;
  }
  if (game === 'guess-number') {
    return <GuessNumberGame onExit={() => setGame('menu')} />;
  }
  if (game === 'blackjack') {
    return <BlackjackGame onExit={() => setGame('menu')} />;
  }
  if (game === 'gomoku') {
    return <GomokuGame onExit={() => setGame('menu')} />;
  }
  if (game === 'fishing') {
    return <FishingGame onExit={() => chooseGame('menu')} />;
  }
  if (game === 'farming') {
    return <FarmingGame onExit={() => chooseGame('menu')} />;
  }
  if (game === 'destiny') {
    return <DestinyGame onExit={() => setGame('menu')} />;
  }
  if (game === 'office') {
    return <OfficeGame onExit={() => setGame('menu')} />;
  }
  if (game === 'cooking') {
    return <CookingGame onExit={() => setGame('menu')} />;
  }
  if (game === 'ecosystem') {
    return <EcosystemGame onExit={() => setGame('menu')} />;
  }
  if (game === 'towerdef') {
    return <TowerDefGame onExit={() => setGame('menu')} />;
  }
  if (game === 'coc') {
    return <CocGame onExit={() => setGame('menu')} />;
  }
  if (game === 'parallel') {
    return <ParallelWorldGame onExit={() => setGame('menu')} />;
  }

  // 二一七一批：磁贴右上角「进行中」小点——2051/2052 之后四家游戏都有存档，但续局入口都藏在
  // 各自页面里，菜单看不出哪局没打完。只读四家现成查询口，纯显示层零新调用；游戏卡归平行时空
  // 磁贴（它的入口在那页里）；生态瓶要求角色仍在（角色删了续瓶卡不显示，点也白点）。
  // 刻意静态圆点不加动画（避让二一二〇批 prefers-reduced-motion 装饰动画收口车道）。
  const resumeDots: Partial<Record<Game, string>> = (() => {
    if (game !== 'menu') return {};
    try {
      const dots: Partial<Record<Game, string>> = {};
      if (hasSavedCocGame()) dots.coc = '跑团有没打完的一局，进去可以继续';
      const savedCardGame = hasSavedCardGame(useGameCards.getState().cards);
      if (hasSavedGame()) dots.parallel = '平行时空有没玩完的一局，进去可以继续';
      else if (savedCardGame) dots.parallel = `游戏卡《${savedCardGame.name}》有没玩完的一局，进去可以继续`;
      const eco = savedEcoSnapshot();
      if (eco && roles.some((r) => r.id === eco.aiId)) dots.ecosystem = `瓶中生态第 ${eco.pond.tick} 回合还在等你`;
      // 斗地主：两个对手都还在才亮（少一个就续不了，亮了也白亮）
      const ddz = savedDdzSnapshot();
      if (ddz && [ddz.players[1], ddz.players[2]].every((p) => roles.some((r) => r.id === p.aiId))) dots.doudizhu = '斗地主有没打完的一局，进去可以接着打';
      const td = savedTdSnapshot();
      if (td && roles.some((r) => r.id === td.aiId)) dots.towerdef = `字里塔防守到第 ${td.wave} 波，进去接着守`;
      return dots;
    } catch { return {}; }
  })();

  if (game === 'menu') {
    return (
      <div className="h-full overflow-y-auto px-5 pt-3 pb-5 space-y-5">
        {/* 一一四〇批：旧 SubPageHeader 平头 + 单独提示条，合并成一张编辑刊头（金焦点=游戏数，副题收编提示语） */}
        <EditorialHeader
          kicker="Arcade"
          title="小游戏"
          subtitle={`和「${gameRole?.name || '当前角色'}」玩，点开后去聊天页看 TA 的回应`}
          focusValue={games.length}
          focusLabel="games"
          controls={
            <>
              <RoleViewPicker pageKey="games" includeAll={false} />
              <GenerateOnceButton moduleKey="games" aiId={effAiId} onDone={handleRefresh} title="让 TA 想一个小游戏" />
              <button onClick={handleRefresh} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all">
                <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              </button>
              <button onClick={() => sendGame('[游戏]想一个适合我们玩的小游戏或互动题，直接发出来。', 'custom')} title="手动添加/自定义玩法" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 active:scale-95 transition-all">
                <Plus size={14} />
              </button>
            </>
          }
        />

        {/* 搭子没配通道的提前预警（2026-07-11 第五十批）：以前发出去才在聊天页报错，游戏界面停在"TA正在想…"像卡死。
            口径=聊天同一个 resolveRoleConn；纯 CLI name(A且没选订阅模型)例外——那条路不走 relay 也能回。 */}
        {gameRole && !resolveRoleConn(gameRole) && !(gameRole.id === 'companion' && gameRole.transportMode === 'A') && (
          <div className="flex items-start gap-2 text-[11px] text-rose-warm/85 bg-rose-warm/8 border border-rose-warm/20 rounded-xl py-2 px-3 leading-relaxed">
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="text-left">「{gameRole.name}」还没配好通道——现在点游戏 TA 答不了（界面会一直停在"正在想…"）。先到「角色」页给 TA 选订阅+模型或绑一条 API 连接。</span>
          </div>
        )}

        {/* 「游戏人生」当唯一概览（原来上面还叠了张 games 概览摘要卡，和它重复、摘要文字又常空 → 按用户要求去掉，只留游戏人生）*/}
        <div className="page-card" style={{ borderRadius: '1.25rem' }}>
          <ArcadeProfileCard aiId={effAiId} bare />
        </div>

        <div className="text-[10px] text-center text-brown-light/35">长按任意小游戏，可拖动调整顺序</div>
        <div className="grid grid-cols-2 gap-3">
          {orderedGames.map((g) => {
            const Icon = g.icon;
            return (
              <button
                key={g.id}
                ref={(el) => { gameRefs.current[g.id] = el; }}
                onPointerDown={(e) => handleGamePointerDown(e, g.id)}
                onPointerMove={handleGamePointerMove}
                onPointerUp={handleGamePointerEnd}
                onPointerCancel={handleGamePointerEnd}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => {
                  if (Date.now() < suppressClickUntil.current) { e.preventDefault(); e.stopPropagation(); return; }
                  g.onClick();
                }}
                style={{ touchAction: dragGameId ? 'none' : 'pan-y', WebkitUserSelect: 'none', userSelect: 'none' }}
                className={`page-card relative flex flex-col items-center gap-3 py-5 hover:shadow-md transition-all active:scale-[0.98] text-center ${dragGameId === g.id ? 'ring-2 ring-accent/45 scale-[1.03] shadow-lg z-10 opacity-90' : ''}`}
              >
                {resumeDots[g.id] && (
                  <>
                    <span aria-hidden="true" title={resumeDots[g.id]} className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-accent/75 ring-2 ring-cream dark:ring-[#1c1917]" />
                    <span className="sr-only">（{resumeDots[g.id]}）</span>
                  </>
                )}
                <div className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${g.gradient} flex items-center justify-center`}>
                  <Icon size={18} className={g.iconColor} />
                </div>
                <div>
                  <div className="text-xs font-medium text-brown">{g.title}</div>
                  <div className="text-[10px] text-brown-light/40 mt-0.5">{g.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const currentGame = games.find((g) => g.id === game);
  const CurrentIcon = currentGame?.icon || Puzzle;

  return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      {/* 一一四〇批：文字返回键换全站统一的 ArrowLeft 图标返回键 */}
      <button
        onClick={() => { setGame('menu'); setTdResult(null); setTdPick(null); setFortune(null); setDiceResult(null); }}
        className="p-1 -ml-1 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all"
        aria-label="返回小游戏菜单"
      >
        <ArrowLeft size={18} />
      </button>

      {game === 'truth-dare' && (
        <div className="space-y-4">
          <h2 className="page-title flex items-center gap-2.5">
            <Heart size={20} className="text-rose-warm" />
            真心话大冒险
          </h2>
          <div className="flex gap-3">
            <button
              onClick={() => drawTD('truth')}
              className={`flex-1 py-4 rounded-2xl text-sm font-medium active:scale-[0.98] transition-all shadow-sm flex items-center justify-center gap-1.5 ${tdPick === 'truth' ? 'bg-rose-warm/15 text-rose-warm ring-2 ring-rose-warm' : 'bg-gradient-to-br from-rose-warm/10 to-rose-warm/5 text-rose-warm hover:from-rose-warm/15 hover:to-rose-warm/10'}`}
            >
              {tdPick === 'truth' && <Check size={15} />}
              真心话
            </button>
            <button
              onClick={() => drawTD('dare')}
              className={`flex-1 py-4 rounded-2xl text-sm font-medium active:scale-[0.98] transition-all shadow-sm flex items-center justify-center gap-1.5 ${tdPick === 'dare' ? 'bg-sky/15 text-sky ring-2 ring-sky' : 'bg-gradient-to-br from-sky/10 to-sky/5 text-sky hover:from-sky/15 hover:to-sky/10'}`}
            >
              {tdPick === 'dare' && <Check size={15} />}
              大冒险
            </button>
          </div>
          {tdResult && (
            <div className="page-card text-center space-y-3 py-6">
              <div className={`text-xs font-medium ${tdResult.type === '真心话' ? 'text-rose-warm' : 'text-sky'}`}>
                {tdResult.type}
              </div>
              <div className="text-sm text-brown leading-relaxed px-2">{tdResult.text}</div>
              <div className="text-[10px] text-brown-light/30">TA实时出题</div>
            </div>
          )}
        </div>
      )}

      {game === 'fortune' && (
        <div className="space-y-4">
          <h2 className="page-title flex items-center gap-2.5">
            <Sparkles size={20} className="text-lavender" />
            今日运势
          </h2>
          <button
            onClick={drawFortune}
            className="w-full py-4 bg-gradient-to-r from-lavender/10 to-lavender-light/15 text-lavender rounded-2xl text-sm font-medium hover:from-lavender/15 hover:to-lavender-light/20 active:scale-[0.98] transition-all shadow-sm"
          >
            {fortune ? '再抽一签' : '抽签'}
          </button>
          {fortune && (
            <div className="page-card text-center space-y-4 py-8 relative overflow-hidden">
              <Leaf size={24} className="absolute top-2 right-3 text-lavender/8 animate-leaf" />
              <div className="text-4xl">{fortune.emoji}</div>
              <div className="font-serif text-sm text-brown leading-relaxed px-4">{fortune.text}</div>
              <div className="text-[10px] text-brown-light/30">TA为你抽的签</div>
            </div>
          )}
        </div>
      )}

      {game === 'dice' && (
        <div className="space-y-4">
          <h2 className="page-title flex items-center gap-2.5">
            <Dices size={20} className="text-sky" />
            骰子任务
          </h2>
          <button
            onClick={rollDice}
            disabled={rolling}
            className="w-full py-4 bg-gradient-to-r from-sky/10 to-mint/10 text-sky rounded-2xl text-sm font-medium hover:from-sky/15 hover:to-mint/15 transition-all disabled:opacity-50 shadow-sm"
          >
            {rolling ? '掷骰子中...' : '掷骰子'}
          </button>
          {diceResult && !rolling && (
            <div className="page-card text-center space-y-4 py-8">
              <Dices size={34} className="mx-auto text-sky animate-float" />
              <div className="font-serif text-lg text-brown">{diceResult}</div>
              <div className="text-[10px] text-brown-light/30">TA说的算</div>
            </div>
          )}
        </div>
      )}

      {(game === 'scenario' || game === 'turtle-soup' || game === 'word-chain' || game === 'quickfire') && (
        <div className="space-y-4">
          <h2 className="page-title flex items-center gap-2.5">
            <CurrentIcon size={20} className={currentGame?.iconColor || 'text-sky'} />
            {currentGame?.title}
          </h2>
          <div className="page-card text-center space-y-3 py-8">
            <Sparkles size={24} className="mx-auto text-lavender animate-pulse-soft" />
            <div className="font-serif text-sm text-brown">
              TA正在准备，
              <button type="button" onClick={goChatForChatGame} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">去聊天</button>
              看吧
            </div>
            <div className="text-[10px] text-brown-light/30 leading-relaxed">
              {game === 'scenario' && 'TA会设计一个小剧场，直接在聊天里和你演'}
              {game === 'turtle-soup' && 'TA会出一道海龟汤，你在聊天里问是或不是来推理'}
              {game === 'word-chain' && 'TA会先出一个词，你在聊天里接龙'}
              {game === 'quickfire' && 'TA会连续问你10个问题，在聊天里快速回答'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
