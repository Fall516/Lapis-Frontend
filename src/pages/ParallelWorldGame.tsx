import { useEffect, useRef, useState } from 'react';
import {
  Orbit, Dices, Feather, Send, RotateCcw, Sparkles, GitBranch, Cpu, Users, ArrowLeft,
  Landmark, Swords, Radiation, GraduationCap, Crown, Wand2, Rocket, History, Check,
  Mountain, Compass, Search, Anchor, Cog, Moon, Ghost,
} from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { usePw, rewireConns, hasSavedGame, type PwMode, type PwChar, type Conn } from '../stores/parallelWorldStore';
import { WORLDS, rollWorld, makeCustomWorld, type World } from '../utils/parallelWorld';
import { systemGameConn } from '../utils/gameAi';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { GameCardPlay } from '../components/GameCardPlay';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';

// 平行时空 · 你和选定角色一起进入一个跨世界的跑团/文字冒险。
// 世界主题可选(预设 / 随机 roll / 自定义)，两种叙事模式(各走各通道 / 系统AI统一接管)。
// 通道解析复刻克苏鲁跑团：角色反应走各自通道，旁白/系统模式走系统AI(systemGameConn)，无连接一律本地兜底。

// 每个世界一套完整字面 class(让 Tailwind 收得到)——图标色/卡片渐变/选中描边/主题圆点。
const WORLD_STYLE: Record<string, { icon: string; grad: string; ring: string; dot: string; soft: string }> = {
  republic: { icon: 'text-maple', grad: 'from-maple/12 to-rose-warm/6', ring: 'ring-maple/50', dot: 'bg-maple', soft: 'bg-maple/8 border-maple/20' },
  cyber: { icon: 'text-sky', grad: 'from-sky/12 to-lavender/6', ring: 'ring-sky/50', dot: 'bg-sky', soft: 'bg-sky/8 border-sky/20' },
  wuxia: { icon: 'text-mint', grad: 'from-mint/12 to-sky/6', ring: 'ring-mint/50', dot: 'bg-mint', soft: 'bg-mint/8 border-mint/20' },
  wasteland: { icon: 'text-peach', grad: 'from-peach/12 to-autumn/8', ring: 'ring-peach/50', dot: 'bg-peach', soft: 'bg-peach/8 border-peach/20' },
  campus: { icon: 'text-rose-warm', grad: 'from-rose-warm/12 to-peach/6', ring: 'ring-rose-warm/50', dot: 'bg-rose-warm', soft: 'bg-rose-warm/8 border-rose-warm/20' },
  palace: { icon: 'text-gold', grad: 'from-gold/12 to-maple/6', ring: 'ring-gold/50', dot: 'bg-gold', soft: 'bg-gold/8 border-gold/20' },
  fantasy: { icon: 'text-lavender', grad: 'from-lavender/12 to-sky/6', ring: 'ring-lavender/50', dot: 'bg-lavender', soft: 'bg-lavender/8 border-lavender/20' },
  space: { icon: 'text-accent', grad: 'from-accent/12 to-lavender/8', ring: 'ring-accent/50', dot: 'bg-accent', soft: 'bg-accent/8 border-accent/20' },
  xianxia: { icon: 'text-lavender', grad: 'from-lavender/12 to-mint/6', ring: 'ring-lavender/50', dot: 'bg-lavender', soft: 'bg-lavender/8 border-lavender/20' },
  shanhai: { icon: 'text-gold', grad: 'from-gold/12 to-autumn/8', ring: 'ring-gold/50', dot: 'bg-gold', soft: 'bg-gold/8 border-gold/20' },
  detective: { icon: 'text-maple', grad: 'from-maple/12 to-sky/6', ring: 'ring-maple/50', dot: 'bg-maple', soft: 'bg-maple/8 border-maple/20' },
  ocean: { icon: 'text-sky', grad: 'from-sky/12 to-mint/6', ring: 'ring-sky/50', dot: 'bg-sky', soft: 'bg-sky/8 border-sky/20' },
  steam: { icon: 'text-peach', grad: 'from-peach/12 to-gold/6', ring: 'ring-peach/50', dot: 'bg-peach', soft: 'bg-peach/8 border-peach/20' },
  fairytale: { icon: 'text-rose-warm', grad: 'from-rose-warm/12 to-lavender/6', ring: 'ring-rose-warm/50', dot: 'bg-rose-warm', soft: 'bg-rose-warm/8 border-rose-warm/20' },
  urban: { icon: 'text-accent', grad: 'from-accent/12 to-sky/6', ring: 'ring-accent/50', dot: 'bg-accent', soft: 'bg-accent/8 border-accent/20' },
  custom: { icon: 'text-accent', grad: 'from-accent/12 to-gold/6', ring: 'ring-accent/50', dot: 'bg-accent', soft: 'bg-accent/8 border-accent/20' },
};
const styleOf = (id: string) => WORLD_STYLE[id] || WORLD_STYLE.custom;

const WORLD_ICON: Record<string, typeof Orbit> = {
  republic: Landmark, cyber: Cpu, wuxia: Swords, wasteland: Radiation,
  campus: GraduationCap, palace: Crown, fantasy: Wand2, space: Rocket, custom: Feather,
  xianxia: Mountain, shanhai: Compass, detective: Search, ocean: Anchor,
  steam: Cog, fairytale: Moon, urban: Ghost,
};
const IconOf = (id: string) => WORLD_ICON[id] || Feather;

export function ParallelWorldGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = usePw();

  // setup 本地选择
  const [sel, setSel] = useState<World | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const [mode, setMode] = useState<PwMode>('channels');
  const [castIds, setCastIds] = useState<string[]>([]);
  const [warn, setWarn] = useState('');

  const [input, setInput] = useState('');
  const [cardMode, setCardMode] = useState(false); // 游戏卡模式（酒馆卡）整套自成一体
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => usePw.getState().reset(), []); // 离开清对局（存档保留，可续）
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }); }, [st.log]);

  // 复刻 chatStore.resolveRoleConn：A(订阅)走桥接、B走中转站；无连接→undefined(兜底叙事)。
  const resolveConn = (r: any): Conn | undefined => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) {
        return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      }
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
    return undefined;
  };

  const sysReady = !!systemGameConn();
  const effWorld: World | null = customOpen ? (customText.trim() ? makeCustomWorld(customText) : null) : sel;
  const canStart = !!effWorld && castIds.length > 0 && !(mode === 'system' && !sysReady);

  const toggleCast = (id: string) => setCastIds((m) => (m.includes(id) ? m.filter((x) => x !== id) : m.length >= 4 ? m : [...m, id]));

  const start = () => {
    if (!effWorld) { setWarn('先挑一个世界'); return; }
    if (castIds.length === 0) { setWarn('至少拉一个角色一起玩'); return; }
    const narratorConn = systemGameConn() || undefined;
    if (mode === 'system' && !narratorConn) { setWarn('「系统AI接管」需要先到 设置→系统AI 配一条通道'); return; }
    const cast: PwChar[] = roles.filter((r) => castIds.includes(r.id)).map((r) => ({
      aiId: r.id, name: r.name, color: r.color, avatar: r.avatar, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 2200, { includeCreativeRules: true }), conn: resolveConn(r),
    }));
    st.begin(effWorld, mode, cast, narratorConn);
  };

  // 续上一局：恢复非通道状态 → 用当前角色重建通道塞回。
  const doResume = () => {
    if (!usePw.getState().resume()) return;
    const s = usePw.getState();
    const cast: PwChar[] = s.cast.map((m) => {
      const r = roles.find((x) => x.id === m.aiId);
      return r ? { ...m, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 2200, { includeCreativeRules: true }), conn: resolveConn(r) } : m;
    });
    rewireConns(cast, systemGameConn() || undefined);
  };

  const sendAct = () => { if (!input.trim() || st.thinking) return; st.act(input); setInput(''); };

  // ───────── 游戏卡模式（独立小天地，返回键回到这里的 setup）─────────
  if (cardMode) return <GameCardPlay onExit={() => setCardMode(false)} />;

  // ───────── setup ─────────
  if (st.phase === 'setup') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-6">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown flex items-center gap-1"><ArrowLeft size={13} /> 返回</button>

        <div className="space-y-1.5">
          <h2 className="page-title flex items-center gap-2"><Orbit size={20} className="text-accent" /> 平行时空</h2>
          <p className="text-[11px] text-brown-light/50 leading-relaxed">
            挑一个世界，和角色<b className="text-accent">一起</b>跌进去——你做选择、他们各自反应、世界随之演变，像一场跨世界的跑团。
          </p>
        </div>

        {/* 游戏卡模式入口：玩别的老师做的酒馆卡 */}
        <button onClick={() => setCardMode(true)}
          className="w-full flex items-center gap-3 rounded-2xl border border-gold/25 bg-gold/6 dark:bg-gold/10 backdrop-blur-md px-4 py-3 text-left active:opacity-75 transition-all">
          <span className="text-lg shrink-0">🎴</span>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] text-brown font-medium">游戏卡 · 玩别人做的卡</div>
            <div className="text-[10px] text-brown-light/45 truncate">导入酒馆(SillyTavern)角色/游戏卡 PNG，直接开一局</div>
          </div>
          <span className="text-[9px] text-gold/80 shrink-0">NEW</span>
        </button>

        {hasSavedGame() && (
          <button onClick={doResume}
            className="w-full flex items-center gap-3 rounded-2xl border border-accent/25 bg-accent/6 dark:bg-accent/10 backdrop-blur-md px-4 py-3 text-left active:opacity-75 transition-all">
            <History size={16} className="text-accent shrink-0" />
            <div className="min-w-0">
              <div className="text-[12px] text-brown font-medium">继续上一局</div>
              <div className="text-[10px] text-brown-light/45 truncate">回到你上次离开的那个平行时空</div>
            </div>
          </button>
        )}

        {/* 1. 选世界 */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center gap-1.5"><Sparkles size={13} className="text-accent/60" /> 选一个世界</div>
            <button onClick={() => { setSel(rollWorld(sel?.id)); setCustomOpen(false); }}
              className="flex items-center gap-1 text-[10.5px] text-accent/75 hover:text-accent active:scale-95 transition-all">
              <Dices size={13} /> 随机 roll
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {WORLDS.map((w) => {
              const s = styleOf(w.id); const WIcon = IconOf(w.id);
              const on = !customOpen && sel?.id === w.id;
              return (
                <button key={w.id} onClick={() => { setSel(w); setCustomOpen(false); setWarn(''); }}
                  className={`relative overflow-hidden text-left glass-v4 rounded-2xl p-3 transition-all active:scale-[0.98] ${on ? `ring-2 ${s.ring} ${s.soft}` : 'hover:ring-1 hover:ring-accent/30'}`}>
                  <div className={`absolute -right-4 -top-4 w-16 h-16 rounded-full bg-gradient-to-br ${s.grad} blur-md opacity-70`} />
                  <div className="relative">
                    <div className="flex items-center gap-2">
                      <div className={`w-8 h-8 rounded-xl bg-gradient-to-br ${s.grad} flex items-center justify-center`}><WIcon size={16} className={s.icon} /></div>
                      <div className="text-[13px] font-serif v4-ink font-medium">{w.name}</div>
                      <span className="ml-auto flex items-center gap-1 leading-none">
                        {on && <Check size={14} className={s.icon} strokeWidth={3} />}
                        <span className="text-base leading-none">{w.emoji}</span>
                      </span>
                    </div>
                    <div className={`text-[10px] mt-1.5 ${s.icon} opacity-80`}>{w.tagline}</div>
                    <div className="text-[10.5px] v4-sub leading-relaxed mt-1 line-clamp-2">{w.blurb}</div>
                  </div>
                </button>
              );
            })}

            {/* 自定义世界卡 */}
            <button onClick={() => { setCustomOpen(true); setSel(null); setWarn(''); }}
              className={`relative overflow-hidden text-left glass-v4 rounded-2xl p-3 transition-all active:scale-[0.98] ${customOpen ? 'ring-2 ring-accent/50 bg-accent/8 border border-accent/20' : 'hover:ring-1 hover:ring-accent/30'}`}>
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-accent/12 to-gold/6 flex items-center justify-center"><Feather size={16} className="text-accent" /></div>
                <div className="text-[13px] font-serif v4-ink font-medium">自定义</div>
                <span className="ml-auto flex items-center gap-1 leading-none">
                  {customOpen && <Check size={14} className="text-accent" strokeWidth={3} />}
                  <span className="text-base leading-none">✦</span>
                </span>
              </div>
              <div className="text-[10px] mt-1.5 text-accent/80">写下你想要的世界</div>
              <div className="text-[10.5px] v4-sub leading-relaxed mt-1 line-clamp-2">任何设定都行——古今、虚实、脑洞。</div>
            </button>
          </div>

          {customOpen && (
            <textarea value={customText} onChange={(e) => setCustomText(e.target.value)}
              placeholder="描述你想进入的世界：时代、地点、氛围、规则……例：一座悬在云海之上的浮空城，靠古代符文维系，最近符文开始失效。"
              rows={3}
              className="w-full rounded-2xl bg-cream-dark/12 dark:bg-[#221f1c] border border-accent/15 focus:border-accent/40 outline-none px-3.5 py-2.5 text-[12px] text-brown leading-relaxed resize-none" />
          )}
        </section>

        {/* 2. 选模式 */}
        <section className="space-y-2.5">
          <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center gap-1.5"><GitBranch size={13} className="text-accent/60" /> 角色怎么反应</div>
          <div className="grid grid-cols-2 gap-2.5">
            <ModeCard active={mode === 'channels'} onClick={() => { setMode('channels'); setWarn(''); }}
              icon={<GitBranch size={16} />} title="各走各的通道"
              desc="每个角色用自己的 LLM 通道反应，各自的人格最真。" foot="并行发起 · 保留独立存在感" tone="mint" />
            <ModeCard active={mode === 'system'} onClick={() => { setMode('system'); setWarn(''); }}
              icon={<Cpu size={16} />} title="系统AI接管"
              desc="所有角色的反应由系统AI统一生成，像一位掌控全场的旁白。" foot={sysReady ? '一次生成 · 省 token · 节奏统一' : '未配置系统AI · 不可用'} tone="accent" disabled={!sysReady} />
          </div>
          <Expl text={`世界的旁白与场景演变始终由系统AI来讲${sysReady ? '' : '（未配置系统AI时用本地氛围兜底）'}；角色的反应才按上面这个选择走。`} />
        </section>

        {/* 3. 选角色 */}
        <section className="space-y-2.5">
          <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center gap-1.5">
            <Users size={13} className="text-accent/60" /> 谁和你一起进去 <span className="text-[9px] text-brown-light/30">（至少1个 · 最多4个）</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {roles.map((r) => {
              const on = castIds.includes(r.id);
              const ready = !!resolveConn(r);
              return (
                <button key={r.id} onClick={() => toggleCast(r.id)}
                  className={`relative page-card flex flex-col items-center gap-1 py-2.5 transition-all active:scale-[0.98] ${on ? 'ring-2 ring-accent bg-accent/8' : 'hover:ring-1 hover:ring-accent/40'}`}>
                  {on && <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-accent flex items-center justify-center"><Check size={10} className="text-white" strokeWidth={3} /></span>}
                  <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={32} />
                  <div className="text-[10px] text-brown truncate max-w-full">{r.name}</div>
                  <div className={`text-[8px] ${on ? 'text-accent/80' : ready ? 'text-mint/70' : 'text-brown-light/30'}`}>{on ? '已入队' : ready ? '本人出演' : '氛围兜底'}</div>
                </button>
              );
            })}
          </div>
          {mode === 'system' && castIds.length > 0 && (
            <div className="text-[10px] text-brown-light/40">系统AI模式下不需要各角色的通道，没配通道的角色也能一起玩。</div>
          )}
        </section>

        {warn && <div className="text-[11px] text-maple text-center">{warn}</div>}

        <button onClick={start} disabled={!canStart}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-accent to-lavender text-cream text-sm font-medium shadow disabled:opacity-40 active:scale-[0.98] transition-all">
          进入{effWorld ? `《${effWorld.name}》` : '平行时空'}{castIds.length ? `（${castIds.length}位同行）` : ''}
        </button>
      </div>
    );
  }

  // ───────── ended ─────────
  if (st.phase === 'ended') {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 gap-4 text-center">
        <div className="text-3xl">🌌</div>
        <div className="text-sm text-brown font-medium">这段平行时空到此收束</div>
        {st.world && <div className="text-[12px] text-brown-light/55">《{st.world.name}》· 共 {st.log.filter((e) => e.role === 'you').length} 轮</div>}
        {st.cast.length > 0 && <div className="text-[11px] text-brown-light/45">同行：{st.cast.map((c) => c.name).join(' · ')}</div>}
        <button onClick={() => { st.reset(); onExit(); }} className="px-6 py-2.5 rounded-2xl bg-accent/12 text-accent text-sm font-medium">返回小游戏</button>
      </div>
    );
  }

  // ───────── playing ─────────
  const world = st.world!;
  const s = styleOf(world.id);
  const WIcon = IconOf(world.id);

  return (
    <div className="h-full flex flex-col p-4">
      {/* 顶栏 */}
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown flex items-center gap-1"><ArrowLeft size={13} /> 返回</button>
        <div className="flex items-center gap-1.5 text-[10px] text-brown-light/45">
          {st.mode === 'system' ? <><Cpu size={11} className="text-accent/60" /> 系统AI接管</> : <><GitBranch size={11} className="text-mint/70" /> 各走各通道</>}
        </div>
        <button onClick={() => st.end(true)} className="text-[11px] text-brown-light/40 hover:text-maple flex items-center gap-1"><RotateCcw size={11} /> 结束</button>
      </div>

      {/* 世界横幅 */}
      <div className={`shrink-0 mt-2.5 relative overflow-hidden glass-v4 rounded-2xl p-3`}>
        <div className={`absolute -right-6 -top-6 w-24 h-24 rounded-full bg-gradient-to-br ${s.grad} blur-lg opacity-60`} />
        <div className="relative flex items-center gap-2.5">
          <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${s.grad} flex items-center justify-center`}><WIcon size={17} className={s.icon} /></div>
          <div className="min-w-0">
            <div className="text-[13px] font-serif v4-ink font-medium flex items-center gap-1.5">{world.name} <span className="text-sm">{world.emoji}</span></div>
            <div className={`text-[10px] ${s.icon} opacity-80 truncate`}>{world.tagline}</div>
          </div>
          <div className="ml-auto flex -space-x-1.5">
            {st.cast.map((c) => <RoleAvatar key={c.aiId} name={c.name} color={c.color} avatar={c.avatar} size={22} className="ring-1 ring-cream dark:ring-[#1c1917]" />)}
          </div>
        </div>
      </div>

      {/* 叙事阅读器 */}
      <div ref={logRef} className="flex-1 overflow-y-auto mt-3 space-y-3 pr-0.5">
        {st.log.map((e) => {
          if (e.role === 'scene') return (
            <div key={e.id} className={`relative rounded-xl border ${s.soft} px-3.5 py-2.5`}>
              <div className={`absolute left-0 top-2.5 bottom-2.5 w-0.5 rounded-full ${s.dot} opacity-50`} />
              <div className="font-serif text-[12.5px] text-brown-light/85 leading-[1.75] whitespace-pre-wrap pl-1.5">
                {e.loading ? <span className="text-brown-light/40">世界在悄然演变…</span> : e.text}
              </div>
            </div>
          );
          if (e.role === 'you') return (
            <div key={e.id} className="flex justify-end"><div className="max-w-[82%] text-[12.5px] text-brown bg-accent/10 rounded-2xl rounded-br-md px-3 py-2 whitespace-pre-wrap">{e.text}</div></div>
          );
          // char
          return (
            <div key={e.id} className="flex gap-2">
              <RoleAvatar name={e.name || '角色'} color={e.color} avatar={e.avatar} size={24} className="mt-0.5 shrink-0" />
              <div className="max-w-[82%]">
                <div className="text-[9px] text-brown-light/40 mb-0.5">{e.name}</div>
                <div className="text-[12.5px] text-brown-light/85 leading-relaxed bg-cream-dark/15 dark:bg-[#221f1c] rounded-2xl rounded-tl-md px-3 py-2 whitespace-pre-wrap">
                  {e.loading ? <span className="text-brown-light/40">在酝酿反应…</span> : e.text}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {st.err && <div className="text-[11px] text-maple text-center py-1 shrink-0">{st.err}</div>}

      {/* 输入栏 */}
      <div className="shrink-0 mt-2 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) sendAct(); }}
          disabled={st.thinking} placeholder={st.thinking ? '世界正在推进…' : '描述你的行动 / 选择…（如：我拉住他，往巷子深处走）'}
          className="flex-1 px-4 py-3 rounded-2xl bg-cream-dark/15 dark:bg-[#221f1c] text-brown text-[13px] outline-none border border-transparent focus:border-accent/40 disabled:opacity-50" />
        <button onClick={sendAct} disabled={st.thinking || !input.trim()}
          className="px-4 rounded-2xl bg-gradient-to-r from-accent to-lavender text-cream text-sm font-medium disabled:opacity-35 shadow flex items-center gap-1">
          <Send size={15} />
        </button>
      </div>
    </div>
  );
}

function ModeCard({ active, onClick, icon, title, desc, foot, tone, disabled }: {
  active: boolean; onClick: () => void; icon: React.ReactNode; title: string; desc: string; foot: string; tone: 'mint' | 'accent'; disabled?: boolean;
}) {
  const ring = tone === 'mint' ? 'ring-mint/50' : 'ring-accent/50';
  const ic = tone === 'mint' ? 'text-mint' : 'text-accent';
  const grad = tone === 'mint' ? 'from-mint/12 to-sky/6' : 'from-accent/12 to-lavender/6';
  return (
    <button onClick={onClick} disabled={disabled}
      className={`text-left glass-v4 rounded-2xl p-3 transition-all active:scale-[0.98] disabled:opacity-45 ${active ? `ring-2 ${ring} ${tone === 'mint' ? 'bg-mint/8' : 'bg-accent/8'}` : 'hover:ring-1 hover:ring-accent/30'}`}>
      <div className="flex items-center gap-2">
        <div className={`w-8 h-8 rounded-xl bg-gradient-to-br ${grad} flex items-center justify-center ${ic}`}>{icon}</div>
        <div className="text-[12.5px] font-serif v4-ink font-medium">{title}</div>
        {active && <Check size={14} className={`ml-auto ${ic}`} strokeWidth={3} />}
      </div>
      <div className="text-[10.5px] v4-sub leading-relaxed mt-1.5">{desc}</div>
      <div className={`text-[9.5px] mt-1.5 ${ic} opacity-80`}>{foot}</div>
    </button>
  );
}
