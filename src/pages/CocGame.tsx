import { useEffect, useRef, useState } from 'react';
import { Skull, VenetianMask, Dices, Brain, Send, RotateCcw, Sparkles, Scroll, Heart, Cpu, Users, FileText, Check, History } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useCoc, SCENARIOS, SYSTEM_KP_ID, systemKpConn, actIndexOf, ACT_TITLES, hasSavedCocGame, rewireCocConns, type KpRole, type Scenario, type Companion } from '../stores/cocStore';
import { genInvestigator, OCCUPATIONS, ATTR_KEYS, SKILL_ORDER } from '../utils/coc';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { conversationKeyFor, useChatStore } from '../stores/chatStore';
import { buildRecentGameCardChatContext } from '../utils/gameCardContinuity';

// 克苏鲁的呼唤 · 守密人跑团：你当调查员，选一个角色**或系统AI**当守密人(KP)，还能拉几个角色一起当调查员(AI队友)。
// 骰子全由 App 掷(coc.ts)——你和 AI 队友的检定都是 App 掷的；KP 只把结果演成剧情，队友只宣言行动。
// 讲义(书信/剪报)会被抽成实物卡收藏；剧情按四幕推进(引入→调查→深入→高潮)。
export function CocGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useCoc();

  // setup 阶段的本地选择
  const [kpId, setKpId] = useState<string | null>(null);
  const [mateIds, setMateIds] = useState<string[]>([]);
  const [scen, setScen] = useState<Scenario>(SCENARIOS[0]);
  const [inv, setInv] = useState(() => genInvestigator());
  const [occ, setOcc] = useState<string>('');

  const [input, setInput] = useState('');
  const [showSkills, setShowSkills] = useState(false);
  const [showSan, setShowSan] = useState(false);
  const [showHandouts, setShowHandouts] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => useCoc.getState().reset(), []); // 离开清对局
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }); }, [st.log]);

  // 复刻 chatStore.resolveRoleConn：A(订阅)走桥接、B走中转站；纯 CLI 无连接→兜底叙事。
  const resolveConn = (r: any): KpRole['conn'] => {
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

  const regen = (o?: string) => setInv(genInvestigator(o ? { occupation: o } : undefined));
  const sysReady = !!systemKpConn();

  const toggleMate = (id: string) => setMateIds((m) => (m.includes(id) ? m.filter((x) => x !== id) : m.length >= 3 ? m : [...m, id]));

  const begin = () => {
    const profile = useAppStore.getState().userProfile;
    const chatMessages = useChatStore.getState().messages;
    const userName = profile?.name?.trim() || 'ta';
    let kp: KpRole | null = null;
    if (kpId === SYSTEM_KP_ID) {
      kp = { aiId: SYSTEM_KP_ID, name: '系统AI', conn: systemKpConn() };
    } else {
      const r = roles.find((x) => x.id === kpId);
      if (r) kp = { aiId: r.id, name: r.name, color: r.color, avatar: r.avatar, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 2400, { includeCreativeRules: true }), conn: resolveConn(r) };
    }
    if (!kp) return;
    // AI 队友：每人由 App 发一张随机调查员卡，行动宣言走各自角色通道
    const companions: Companion[] = mateIds
      .filter((id) => id !== kpId)
      .map((id) => roles.find((r) => r.id === id))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .map((r) => ({
        aiId: r.id, name: r.name, color: r.color, avatar: r.avatar,
        persona: buildRoleIdentityForFeature(r, profile, 1800, { includeCreativeRules: true }),
        chatContext: buildRecentGameCardChatContext(chatMessages, r.id, userName, r.name),
        conversationKey: conversationKeyFor(r.id, null),
        conn: resolveConn(r), inv: genInvestigator(),
      }));
    st.begin(kp, scen, inv, companions);
  };

  // 九七一批·继续上一局：store 恢复进度后，按当前角色表重建 KP/队友的通道与人设(存档不带 apiKey)。
  // 角色已删或通道没配 → conn 空，走氛围兜底叙事，进度照样能玩能看。
  const doResume = () => {
    if (!useCoc.getState().resume()) return;
    const s = useCoc.getState();
    const profile = useAppStore.getState().userProfile;
    const chatMessages = useChatStore.getState().messages;
    const userName = profile?.name?.trim() || 'ta';
    let kp = s.kp!;
    if (kp.aiId === SYSTEM_KP_ID) {
      kp = { ...kp, conn: systemKpConn() };
    } else {
      const r = roles.find((x) => x.id === kp.aiId);
      if (r) kp = { ...kp, persona: buildRoleIdentityForFeature(r, profile, 2400, { includeCreativeRules: true }), conn: resolveConn(r) };
    }
    const companions = s.companions.map((c) => {
      const r = roles.find((x) => x.id === c.aiId);
      return r ? {
        ...c,
        persona: buildRoleIdentityForFeature(r, profile, 1800, { includeCreativeRules: true }),
        chatContext: Object.prototype.hasOwnProperty.call(c, 'chatContext')
          ? c.chatContext
          : buildRecentGameCardChatContext(chatMessages, r.id, userName, r.name),
        conversationKey: conversationKeyFor(r.id, null),
        conn: resolveConn(r),
      } : c;
    });
    rewireCocConns(kp, companions);
  };

  const sendAct = () => { if (!input.trim()) return; st.act(input); setInput(''); };

  // 理智检定预设（诱因 · 成功损失 / 失败损失）
  const SAN_PRESETS = [
    { reason: '目睹惊悚场面', s: '0', f: '1d4' },
    { reason: '看到血腥尸体', s: '1', f: '1d3' },
    { reason: '遭遇怪异生物', s: '1', f: '1d6' },
    { reason: '直面不可名状之物', s: '1d6', f: '1d20' },
  ];

  // ───────── setup ─────────
  if (st.phase === 'setup') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-5">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Skull size={18} className="text-accent" /> 克苏鲁跑团 · 布置一局</h2>
        {/* 一一五〇批：开局玩法简介收进可折叠（文案未动） */}
        <Expl summary="怎么玩">
          你当<b>调查员</b>，选一个角色或系统AI当<b className="text-accent">守密人(KP)</b>，还可以拉别的角色<b>一起当调查员</b>。<b>所有骰子由 App 掷</b>——谁都骰不了假。
        </Expl>

        {hasSavedCocGame() && (
          <button onClick={doResume}
            className="w-full flex items-center gap-3 rounded-2xl border border-accent/25 bg-accent/6 dark:bg-accent/10 backdrop-blur-md px-4 py-3 text-left active:opacity-75 transition-all">
            <History size={16} className="text-accent shrink-0" />
            <div className="min-w-0">
              <div className="text-[12px] text-brown font-medium">继续上一局</div>
              <div className="text-[10px] text-brown-light/45 truncate">回到你上次离开的那张跑团桌——调查员卡、讲义、幕进度都在</div>
            </div>
          </button>
        )}

        {/* 1. 选 KP（角色 或 系统AI） */}
        <div className="space-y-2">
          <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center gap-1.5"><VenetianMask size={13} className="text-accent/60" /> 谁来当守密人</div>
          <div className="grid grid-cols-4 gap-2">
            {roles.map((r) => {
              const ready = !!resolveConn(r);
              return (
                <button key={r.id} onClick={() => { setKpId(r.id); setMateIds((m) => m.filter((x) => x !== r.id)); }}
                  className={`relative page-card flex flex-col items-center gap-1 py-2.5 transition-all active:scale-[0.98] ${kpId === r.id ? 'ring-2 ring-accent bg-accent/8' : 'hover:ring-1 hover:ring-accent/40'}`}>
                  {kpId === r.id && <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-accent flex items-center justify-center"><Check size={10} className="text-white" strokeWidth={3} /></span>}
                  <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={32} />
                  <div className="text-[10px] text-brown truncate max-w-full">{r.name}</div>
                  <div className={`text-[8px] ${kpId === r.id ? 'text-accent/80' : ready ? 'text-mint/70' : 'text-brown-light/30'}`}>{kpId === r.id ? '已选主持' : ready ? '本人主持' : '氛围兜底'}</div>
                </button>
              );
            })}
            {/* 系统AI 当 KP：走 设置→系统AI 那条通道，主持不占任何角色的口吻 */}
            <button onClick={() => setKpId(SYSTEM_KP_ID)}
              className={`relative page-card flex flex-col items-center gap-1 py-2.5 transition-all active:scale-[0.98] ${kpId === SYSTEM_KP_ID ? 'ring-2 ring-accent bg-accent/8' : 'hover:ring-1 hover:ring-accent/40'}`}>
              {kpId === SYSTEM_KP_ID && <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-accent flex items-center justify-center"><Check size={10} className="text-white" strokeWidth={3} /></span>}
              <div className="w-8 h-8 rounded-full bg-cream-dark/25 dark:bg-[#252220] flex items-center justify-center text-brown-light/60"><Cpu size={16} /></div>
              <div className="text-[10px] text-brown truncate max-w-full">系统AI</div>
              <div className={`text-[8px] ${kpId === SYSTEM_KP_ID ? 'text-accent/80' : sysReady ? 'text-mint/70' : 'text-brown-light/30'}`}>{kpId === SYSTEM_KP_ID ? '已选主持' : sysReady ? '中立主持' : '未配置·兜底'}</div>
            </button>
          </div>
        </div>

        {/* 2. 拉角色一起当调查员（可选，最多3个） */}
        {roles.filter((r) => r.id !== kpId).length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center gap-1.5"><Users size={13} className="text-accent/60" /> 谁一起当调查员 <span className="text-[9px] text-brown-light/30">（可不选 · 最多3个）</span></div>
            {/* 一一五〇批：队友机制小注改可折叠，约束数字留在标签上 */}
            <Expl text="各发一张卡，自己宣言自己检定" />
            <div className="grid grid-cols-4 gap-2">
              {roles.filter((r) => r.id !== kpId).map((r) => {
                const on = mateIds.includes(r.id);
                const ready = !!resolveConn(r);
                return (
                  <button key={r.id} onClick={() => toggleMate(r.id)}
                    className={`relative page-card flex flex-col items-center gap-1 py-2.5 transition-all active:scale-[0.98] ${on ? 'ring-2 ring-mint bg-mint/8' : 'hover:ring-1 hover:ring-mint/40'}`}>
                    {on && <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-mint flex items-center justify-center"><Check size={10} className="text-white" strokeWidth={3} /></span>}
                    <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={32} />
                    <div className="text-[10px] text-brown truncate max-w-full">{r.name}</div>
                    <div className={`text-[8px] ${ready ? 'text-mint/70' : 'text-brown-light/30'}`}>{on ? '已入队' : ready ? '本人宣言' : '兜底宣言'}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. 选剧本 */}
        <div className="space-y-2">
          <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center gap-1.5"><Scroll size={13} className="text-accent/60" /> 剧本 <span className="text-[9px] text-brown-light/30">（四幕推进：引入→调查→深入→高潮）</span></div>
          <div className="flex flex-wrap gap-2">
            {SCENARIOS.map((s) => (
              <button key={s.title} onClick={() => setScen(s)}
                className={`px-3 py-1.5 rounded-full text-[11px] border transition-colors ${scen.title === s.title ? 'bg-accent/12 border-accent/40 text-accent' : 'border-cream-dark/25 dark:border-accent/10 text-brown-light/55'}`}>
                {s.title}
              </button>
            ))}
          </div>
          <div className="text-[10px] text-brown-light/40 leading-relaxed bg-cream-dark/12 dark:bg-[#221f1c] rounded-xl px-3 py-2">{scen.seed}</div>
        </div>

        {/* 4. 调查员卡 */}
        <div className="space-y-2">
          <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center justify-between">
            <span>你的调查员</span>
            <span className="flex items-center gap-2">
              <select value={occ} onChange={(e) => { setOcc(e.target.value); regen(e.target.value); }}
                className="bg-transparent text-[10px] text-brown-light/60 border border-cream-dark/25 dark:border-accent/10 rounded-lg px-1.5 py-0.5 outline-none">
                <option value="">随机职业</option>
                {OCCUPATIONS.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
              </select>
              <button onClick={() => regen(occ)} className="flex items-center gap-1 text-[10px] text-accent/70 hover:text-accent"><Sparkles size={11} /> 重掷</button>
            </span>
          </div>
          <div className="page-card space-y-2.5 py-3">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-accent/12 flex items-center justify-center text-accent"><Skull size={16} /></div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] text-brown font-medium">{inv.name}</div>
                <div className="text-[10px] text-brown-light/45">{inv.occupation} · {inv.age}岁 · 伤害加值 {inv.db}</div>
              </div>
              <div className="flex gap-2 text-[10px]">
                <span className="text-mint">SAN {inv.san}</span>
                <span className="text-rose-warm">HP {inv.hp}</span>
                <span className="text-gold">幸运 {inv.luck}</span>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {ATTR_KEYS.map((k) => (
                <div key={k} className="text-center bg-cream-dark/12 dark:bg-[#221f1c] rounded-lg py-1">
                  <div className="text-[8px] text-brown-light/40">{k}</div>
                  <div className="text-[12px] text-brown font-semibold">{inv.attrs[k]}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <button onClick={begin} disabled={!kpId}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-accent to-maple text-cream text-sm font-medium shadow disabled:opacity-40 active:scale-[0.98] transition-all">
          开始跑团{mateIds.length > 0 ? `（${mateIds.length + 1} 名调查员）` : ''}
        </button>
      </div>
    );
  }

  // ───────── ended ─────────
  if (st.phase === 'ended') {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 gap-4 text-center">
        <div className="text-3xl">🕯️</div>
        <div className="text-sm text-brown font-medium">这一局到此为止</div>
        {st.inv && <div className="text-[12px] text-brown-light/55">调查员 {st.inv.name} 最终 SAN {st.inv.san}/{st.inv.sanMax} · HP {st.inv.hp}/{st.inv.hpMax}</div>}
        {st.companions.length > 0 && <div className="text-[11px] text-brown-light/45">同行：{st.companions.map((c) => `${c.inv.name}(${c.name})`).join(' · ')}</div>}
        {st.handouts.length > 0 && <div className="text-[10px] text-brown-light/40">这一局收集了 {st.handouts.length} 份讲义</div>}
        <button onClick={() => { st.reset(); onExit(); }} className="px-6 py-2.5 rounded-2xl bg-accent/12 text-accent text-sm font-medium">返回小游戏</button>
      </div>
    );
  }

  // ───────── playing ─────────
  const kp = st.kp!;
  const cur = st.inv!;
  const isSysKp = kp.aiId === SYSTEM_KP_ID;
  const kpRole = isSysKp ? undefined : roles.find((r) => r.id === kp.aiId);
  const sanPct = Math.round((cur.san / cur.sanMax) * 100);
  const hpPct = Math.round((cur.hp / cur.hpMax) * 100);
  const availSkills = SKILL_ORDER.filter((s) => cur.skills[s] != null);
  const actIdx = actIndexOf(st.turns);

  const kpAvatar = (size: number, cls = '') => isSysKp
    ? <div className={`rounded-full bg-cream-dark/25 dark:bg-[#252220] flex items-center justify-center text-brown-light/60 shrink-0 ${cls}`} style={{ width: size, height: size }}><Cpu size={Math.round(size * 0.5)} /></div>
    : <RoleAvatar name={kp.name} color={kp.color} avatar={kpRole?.avatar} size={size} className={cls} />;

  return (
    <div className="h-full flex flex-col p-4">
      {/* 顶栏 */}
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <div className="flex items-center gap-2 text-[11px] text-brown-light/50">
          <Scroll size={12} className="text-accent/50" /> {st.scenario?.title}
          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-accent/10 text-accent/80 border border-accent/15">第{['一', '二', '三', '四'][actIdx]}幕·{ACT_TITLES[actIdx]}</span>
        </div>
        <button onClick={() => st.end(true)} className="text-[11px] text-brown-light/40 hover:text-maple flex items-center gap-1"><RotateCcw size={11} /> 结束</button>
      </div>

      {/* KP + 状态条 */}
      <div className="flex items-center gap-2.5 mt-2.5 shrink-0">
        {kpAvatar(36, 'shadow')}
        <div className="flex-1 min-w-0">
          <div className="text-[12px] font-medium text-brown flex items-center gap-1"><VenetianMask size={11} className="text-accent/60" /> {kp.name} <span className="text-[9px] text-brown-light/35">守密人</span></div>
          <div className="text-[10px] text-brown-light/45 truncate">调查员 {cur.name} · {cur.occupation}</div>
        </div>
        {st.handouts.length > 0 && (
          <button onClick={() => setShowHandouts((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] border ${showHandouts ? 'bg-accent/12 border-accent/40 text-accent' : 'border-cream-dark/25 dark:border-accent/10 text-brown-light/50'}`}>
            <FileText size={11} /> 讲义 {st.handouts.length}
          </button>
        )}
      </div>

      {/* AI 队友一览 */}
      {st.companions.length > 0 && (
        <div className="flex gap-2 mt-2 shrink-0 overflow-x-auto">
          {st.companions.map((c) => (
            <div key={c.aiId} className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-cream-dark/12 dark:bg-[#221f1c] shrink-0">
              <RoleAvatar name={c.name} color={c.color} avatar={c.avatar} size={18} />
              <div className="text-[9px] text-brown-light/60">{c.inv.name}<span className="text-brown-light/35">·{c.inv.occupation}</span></div>
              <span className="text-[8px] text-mint/70">SAN {c.inv.san}</span>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 mt-2 shrink-0">
        <StatBar icon={<Brain size={11} className="text-mint" />} label="理智" val={cur.san} max={cur.sanMax} pct={sanPct} color="bg-mint" />
        <StatBar icon={<Heart size={11} className="text-rose-warm" />} label="生命" val={cur.hp} max={cur.hpMax} pct={hpPct} color="bg-rose-warm" />
      </div>

      {/* 讲义收藏面板（细线边框半透明模糊卡） */}
      {showHandouts && (
        <div className="shrink-0 mt-2 max-h-44 overflow-y-auto rounded-2xl border border-cream-dark/30 dark:border-accent/15 bg-cream/70 dark:bg-[#1c1917]/70 backdrop-blur-md p-3 space-y-2">
          <div className="text-[10px] text-brown-light/45">收集到的讲义</div>
          {st.handouts.map((h) => (
            <div key={h.id} className="rounded-xl border border-accent/15 bg-accent/5 px-3 py-2">
              <div className="text-[10.5px] text-accent/80 mb-0.5">📜 {h.title}</div>
              <div className="text-[11px] text-brown-light/75 leading-relaxed whitespace-pre-wrap">{h.text}</div>
            </div>
          ))}
        </div>
      )}

      {/* 叙事日志 */}
      <div ref={logRef} className="flex-1 overflow-y-auto mt-3 space-y-2.5 pr-0.5">
        {st.log.map((e) => {
          if (e.role === 'dice') return (
            <div key={e.id} className="text-center"><span className="inline-block text-[10.5px] text-accent/80 bg-accent/8 border border-accent/15 rounded-full px-3 py-1">{e.text}</span></div>
          );
          if (e.role === 'you') return (
            <div key={e.id} className="flex justify-end"><div className="max-w-[82%] text-[12.5px] text-brown bg-accent/10 rounded-2xl rounded-br-md px-3 py-2">{e.text}</div></div>
          );
          if (e.role === 'handout') return (
            <div key={e.id} className="mx-4 rounded-xl border border-accent/20 bg-accent/6 dark:bg-accent/8 backdrop-blur-sm px-3 py-2.5">
              <div className="text-[10px] text-accent/75 mb-1">📜 讲义 · {e.name || '无名'}</div>
              <div className="text-[11.5px] text-brown-light/80 leading-relaxed whitespace-pre-wrap italic">{e.text}</div>
            </div>
          );
          if (e.role === 'mate') return (
            <div key={e.id} className="flex gap-2">
              <RoleAvatar name={e.name || '队友'} color={e.color} avatar={e.avatar} size={24} className="mt-0.5 shrink-0" />
              <div className="max-w-[82%]">
                <div className="text-[9px] text-brown-light/40 mb-0.5">{e.name}</div>
                <div className="text-[12px] text-brown-light/80 leading-relaxed bg-mint/8 border border-mint/15 rounded-2xl rounded-tl-md px-3 py-2 whitespace-pre-wrap">
                  {e.loading ? <span className="text-brown-light/40">在酝酿行动…</span> : e.text}
                </div>
              </div>
            </div>
          );
          return (
            <div key={e.id} className="flex gap-2">
              {kpAvatar(24, 'mt-0.5 shrink-0')}
              <div className="max-w-[82%] text-[12.5px] text-brown-light/85 leading-relaxed bg-cream-dark/15 dark:bg-[#221f1c] rounded-2xl rounded-tl-md px-3 py-2 whitespace-pre-wrap">
                {e.loading ? <span className="text-brown-light/40">守密人在酝酿…</span> : e.text}
              </div>
            </div>
          );
        })}
      </div>

      {st.err && <div className="text-[11px] text-maple text-center py-1 shrink-0">{st.err}</div>}

      {/* 技能检定面板 */}
      {showSkills && (
        <div className="shrink-0 mt-2 page-card py-2.5 max-h-40 overflow-y-auto">
          <div className="text-[10px] text-brown-light/45 mb-1.5">点一个技能检定（App 掷 D100）</div>
          <div className="grid grid-cols-3 gap-1.5">
            {availSkills.map((s) => (
              <button key={s} disabled={st.thinking} onClick={() => { st.roll(s); setShowSkills(false); }}
                className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-cream-dark/15 dark:bg-[#221f1c] text-[10.5px] text-brown disabled:opacity-40 active:scale-95">
                <span className="truncate">{s}</span><span className="text-accent/70 ml-1">{cur.skills[s]}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 理智检定面板 */}
      {showSan && (
        <div className="shrink-0 mt-2 page-card py-2.5">
          <div className="text-[10px] text-brown-light/45 mb-1.5">选一种冲击（理智检定 · 成功/失败损失）</div>
          <div className="grid grid-cols-2 gap-1.5">
            {SAN_PRESETS.map((p) => (
              <button key={p.reason} disabled={st.thinking} onClick={() => { st.sanRoll(p.s, p.f, p.reason); setShowSan(false); }}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-mint/8 border border-mint/20 text-[10.5px] text-brown disabled:opacity-40 active:scale-95">
                <span className="truncate">{p.reason}</span><span className="text-mint/70 ml-1">{p.s}/{p.f}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 操作栏 */}
      <div className="shrink-0 mt-2 space-y-2">
        <div className="flex gap-2">
          <button onClick={() => { setShowSkills((v) => !v); setShowSan(false); }} disabled={st.thinking}
            className={`flex items-center gap-1 px-3 py-2 rounded-xl text-[11px] disabled:opacity-40 ${showSkills ? 'bg-accent text-white' : 'bg-cream-dark/20 dark:bg-[#252220] text-brown-light/60'}`}>
            <Dices size={13} /> 技能检定
          </button>
          <button onClick={() => { setShowSan((v) => !v); setShowSkills(false); }} disabled={st.thinking}
            className={`flex items-center gap-1 px-3 py-2 rounded-xl text-[11px] disabled:opacity-40 ${showSan ? 'bg-mint text-white' : 'bg-cream-dark/20 dark:bg-[#252220] text-brown-light/60'}`}>
            <Brain size={13} /> 理智检定
          </button>
        </div>
        <div className="flex gap-2">
          <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) sendAct(); }}
            disabled={st.thinking} placeholder="描述你的行动…（如：我举起手电走近书架）"
            className="flex-1 px-4 py-3 rounded-2xl bg-cream-dark/15 dark:bg-[#221f1c] text-brown text-[13px] outline-none border border-transparent focus:border-accent/40 disabled:opacity-50" />
          <button onClick={sendAct} disabled={st.thinking || !input.trim()}
            className="px-4 rounded-2xl bg-gradient-to-r from-accent to-maple text-cream text-sm font-medium disabled:opacity-35 shadow flex items-center gap-1">
            <Send size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

function StatBar({ icon, label, val, max, pct, color }: { icon: React.ReactNode; label: string; val: number; max: number; pct: number; color: string }) {
  return (
    <div className="bg-cream-dark/12 dark:bg-[#221f1c] rounded-xl px-2.5 py-1.5">
      <div className="flex items-center justify-between text-[10px] text-brown-light/50 mb-1">
        <span className="flex items-center gap-1">{icon} {label}</span>
        <span className="text-brown">{val}/{max}</span>
      </div>
      <div className="h-1.5 rounded-full bg-cream-dark/30 dark:bg-black/30 overflow-hidden">
        <div className={`h-full ${color} transition-all`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
    </div>
  );
}
