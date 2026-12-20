import { useState, type ReactNode } from 'react';
import { BookOpen, Coins, Droplets, Mountain, Pickaxe, RotateCcw, Send, Sparkles, Sprout, Wheat } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useFarming } from '../stores/farmingStore';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { ModeSwitch, type PlayMode } from '../components/AutoPlayKit';

const STATE_LABEL: Record<string, { text: string; emoji: string }> = {
  empty: { text: '空地', emoji: '＋' }, growing: { text: '生长中', emoji: '🌱' }, ripe: { text: '成熟', emoji: '🌾' }, mature: { text: '成熟', emoji: '🌾' }, ready: { text: '可收获', emoji: '🧺' },
};

type FarmPanel = 'assets' | 'growth' | 'create' | 'village';
const PANEL_LABELS: Array<{ id: FarmPanel; label: string }> = [
  { id: 'assets', label: '🎒 收藏' }, { id: 'growth', label: '⛰️ 开拓' }, { id: 'create', label: '⚗️ 创造' }, { id: 'village', label: '🏘️ 村落' },
];
const INPUT_CLASS = 'w-full min-w-0 rounded-xl border border-cream-dark/30 dark:border-accent/15 bg-white/55 dark:bg-[#221f1c]/55 px-3 py-2 text-[10px] text-brown outline-none focus:border-mint/50';

function FarmButton({ disabled, onClick, children, tone = 'text-brown-light border-cream-dark/30' }: { disabled?: boolean; onClick: () => void; children: ReactNode; tone?: string }) {
  return <button type="button" disabled={disabled} onClick={onClick} className={`rounded-xl border py-2.5 px-2 text-[10px] disabled:opacity-35 active:scale-[0.98] ${tone}`}>{children}</button>;
}

export function FarmingGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const setCurrentAiId = useAppStore((s) => s.setCurrentAiId);
  const st = useFarming();
  const [mode, setMode] = useState<PlayMode>('me');
  const [custom, setCustom] = useState('');
  const [panel, setPanel] = useState<FarmPanel>('assets');
  const [limitedSeed, setLimitedSeed] = useState('');
  const [craftMaterials, setCraftMaterials] = useState('');
  const [designName, setDesignName] = useState('');
  const [designDesc, setDesignDesc] = useState('');
  const [ugcId, setUgcId] = useState('');
  const [targetFarm, setTargetFarm] = useState('');
  const [targetPlot, setTargetPlot] = useState('1');
  const [message, setMessage] = useState('');
  const [tradeKind, setTradeKind] = useState<'material' | 'seed'>('material');
  const [tradeId, setTradeId] = useState('');
  const [tradeQty, setTradeQty] = useState('1');
  const activeRole = roles.find((r) => r.id === st.aiId);

  const start = (r: any) => {
    setCurrentAiId(r.id);
    void st.startGame({ aiId: r.id, name: r.name, color: r.color }).then(() => {
      if (mode === 'auto' && useFarming.getState().farm) void useFarming.getState().autoStep();
    });
  };

  if (st.phase === 'idle') return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
      <div>
        <div className="text-[10px] tracking-[0.22em] uppercase text-mint/70 mb-1">Shared Living Farm</div>
        <h2 className="page-title flex items-center gap-2"><Wheat size={19} className="text-mint" /> 共同农场 · 暂停中</h2>
      </div>
      <Expl text="现在处于暂停选择态，不会自动播种、扣药水或让TA行动。你手动玩、让TA亲自玩、从聊天或漫游出发，操作的都是同一个真实农场账号；包含123种作物图鉴、土地养肥、任务、材料、限定种子、矿井与探险。" />
      <ModeSwitch mode={mode} onChange={setMode} autoHint="选好TA后只让同一个TA亲自决定一趟，结算后暂停，不会自己无限连玩。你随时可以切回手动；两种模式共用同一座农场、同一份资源和进度。" />
      {mode === 'auto' && <div className="page-card"><Expl label="查看本趟如何运行" text="选中TA后，当前聊天会话会看到一份紧凑真实局面，由TA亲自决定这一趟播种、浇水、收获、升级、下矿或探险；结算完成后仍由同一个TA回聊天说明。通常一趟2次模型生成，不会另开替身。" /></div>}
      {roles.length === 0 ? <div className="page-card text-[12px] text-brown-light/60 py-6 text-center">还没有TA，先去「角色」建立一位。</div> : (
        <div className="grid grid-cols-3 gap-2">
          {roles.map((r) => <button key={r.id} onClick={() => start(r)} className="page-card flex flex-col items-center gap-1.5 py-3 hover:ring-2 hover:ring-mint active:scale-[0.98] transition-all">
            <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={38} />
            <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div><div className="text-[9px] text-brown-light/35">你和TA共用此存档</div>
          </button>)}
        </div>
      )}
      <Expl label="查看开张、密钥与旧档说明">首次选中会为这位TA开张一座农场。专属密钥只保存在服务器，不进入聊天、浏览器存储、记忆库或备份正文。旧版 <code>farming-&lt;ai_id&gt;</code> 本地田地不会删除，作为旧档保留。</Expl>
    </div>
  );

  if (st.loading) return <div className="h-full flex flex-col items-center justify-center gap-3 text-brown-light/55"><div className="text-4xl animate-bounce">🌱</div><div className="text-[12px]">正在走进{st.name}的农场…</div></div>;

  if (!st.farm) return <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center"><div className="text-4xl">🌾</div><div className="text-[12px] text-red-500">{st.error || '农场暂时没有连上'}</div><div className="flex gap-2"><button onClick={() => activeRole && start(activeRole)} className="rounded-xl bg-mint/15 px-4 py-2 text-[11px] text-mint">重试开张</button><button onClick={() => st.reset()} className="rounded-xl bg-cream-dark/20 px-4 py-2 text-[11px] text-brown-light">换TA</button></div></div>;

  const farm = st.farm;
  const plots = farm.plots || [];
  const run = (action: string, params?: Record<string, unknown>) => void st.action(action, params);
  const potion = Number(farm.items?.speed_potion || 0);
  const materials = Object.entries(farm.materials || {}).filter(([, count]) => Number(count) > 0);
  const seeds = Object.entries(farm.seeds || {}).filter(([, count]) => Number(count) > 0);
  const task = farm.task && typeof farm.task === 'object' ? farm.task as Record<string, unknown> : null;
  const target = targetFarm.trim().toUpperCase();
  const qty = Math.max(1, Math.min(99, Number(tradeQty) || 1));

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-4 pt-3 shrink-0 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
          <div className="flex items-center gap-2">
            <button disabled={st.busy} onClick={() => { st.setAutoRunning(true); void st.autoStep(); }} className="rounded-full bg-mint/10 px-2.5 py-1 text-[9px] text-mint disabled:opacity-40">请{st.name}亲自忙一趟</button>
            <button onClick={() => st.reset()} className="flex items-center gap-1 text-[10px] text-brown-light/45"><RotateCcw size={11} /> 换TA</button>
          </div>
        </div>
        <div className="page-card !p-3 flex items-center gap-3">
          <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={40} />
          <div className="min-w-0 flex-1"><div className="text-[13px] text-brown font-medium truncate">{farm.name || `${st.name}的农场`}</div><div className="text-[10px] text-brown-light/45">门牌 {farm.id || '—'} · {farm.season || '—'}季 · {farm.landTier || '荒地'}</div></div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] text-brown-light/60 text-right"><span className="flex items-center gap-1"><Coins size={11} className="text-accent" />{farm.coins || 0}</span><span>🪙 {farm.silver || 0}</span><span className="flex items-center gap-1"><BookOpen size={11} />{farm.codex || '0/?'}</span><span>🧪 {potion}</span></div>
        </div>
        {st.warning && <div className="rounded-xl bg-gold/10 border border-gold/20 px-3 py-1.5 text-[10px] text-gold">当前显示上次成功同步的存档：{st.warning}</div>}
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6 pt-3 space-y-3">
        {st.error && <div className="rounded-xl border border-red-300/40 bg-red-50/60 dark:bg-red-950/20 px-3 py-2 text-[11px] text-red-600">{st.error}</div>}

        <div className="grid grid-cols-3 gap-2">
          {plots.map((plot, i) => {
            const key = String(plot.state || 'empty').toLowerCase(); const meta = STATE_LABEL[key] || { text: key, emoji: '🌿' };
            const crop = String(plot.cropName || plot.crop || plot.name || plot.seedType || '神秘种子');
            return <div key={String(plot.id || i)} className={`relative rounded-2xl min-h-[92px] p-2 flex flex-col items-center justify-center text-center border ${/ripe|ready|mature/.test(key) ? 'border-mint/60 bg-mint/12' : 'border-[#b69a6a]/20 bg-gradient-to-br from-[#dbc6a4]/55 to-[#c4aa7c]/35'}`}>
              <span className="text-2xl">{meta.emoji}</span><span className="mt-1 text-[10px] text-brown">#{plot.id || i + 1} {meta.text}</span>{key !== 'empty' && <span className="text-[8px] text-brown-light/45 truncate max-w-full">{crop} · 💧{plot.watered || 0}</span>}
            </div>;
          })}
        </div>

        <div className="page-card !p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] text-brown"><Sprout size={13} className="text-mint" /> 日常农活 · 全部零模型结算</div>
          <div className="grid grid-cols-2 gap-1.5">
            <button disabled={st.busy} onClick={() => run('plant', { common: 3, fantasy: 3 })} className="rounded-xl bg-mint/10 py-2.5 text-[11px] text-mint disabled:opacity-40">🌱 撒一轮种子</button>
            <button disabled={st.busy} onClick={() => run('water')} className="rounded-xl bg-sky/10 py-2.5 text-[11px] text-sky disabled:opacity-40"><Droplets size={12} className="inline mr-1" />全部浇水</button>
            <button disabled={st.busy} onClick={() => run('harvest')} className="rounded-xl bg-accent/10 py-2.5 text-[11px] text-accent disabled:opacity-40">🧺 收下成熟作物</button>
            <button disabled={st.busy || potion <= 0} onClick={() => run('use', { all: true })} className="rounded-xl bg-lavender/10 py-2.5 text-[11px] text-lavender disabled:opacity-40">🧪 药水催熟全部</button>
          </div>
          <button disabled={st.busy} onClick={() => run('run', { common: 3, fantasy: 3, harvestFirst: true })} className="w-full rounded-xl bg-gradient-to-r from-mint/14 to-gold/12 py-3 text-[11px] text-brown disabled:opacity-40">🌾 忙活一整轮 · 先收上轮再播种浇水</button>
          <Expl label="查看生长与药水说明" text="作物按真实时间生长：普通约3小时、奇幻约6小时。浇水提高稀有概率；药水才会立刻催熟。" />
        </div>

        <div className="page-card !p-3 space-y-2.5 bg-gradient-to-br from-gold/5 via-transparent to-mint/5">
          <div className="flex items-center gap-1.5 text-[11px] text-brown"><Mountain size={13} className="text-gold" /> 一座能长期长大的农场</div>
          <div className="grid grid-cols-2 gap-1.5 text-[9px] leading-relaxed text-brown-light/55">
            <div className="rounded-xl bg-white/35 dark:bg-black/10 p-2">📖 123种作物<br />普通、奇幻、限定与原创</div>
            <div className="rounded-xl bg-white/35 dark:bg-black/10 p-2">⛰️ 土地逐级养肥<br />解锁更多田地与稀有率</div>
            <div className="rounded-xl bg-white/35 dark:bg-black/10 p-2">⛏️ 五级矿机<br />103种矿石、宝石与化石</div>
            <div className="rounded-xl bg-white/35 dark:bg-black/10 p-2">🗺️ 随机秘境<br />分支、战斗、掉落与撤退</div>
            <div className="rounded-xl bg-white/35 dark:bg-black/10 p-2">⚗️ 熔炼与原创作物<br />材料、配方、设计工作室</div>
            <div className="rounded-xl bg-white/35 dark:bg-black/10 p-2">🏘️ 千座真实农场<br />串门、市场、排行榜、动物</div>
          </div>
          <Expl label="查看存档与解锁说明" text="这些都是同一份真实服务存档，不是写在页面上的假介绍；未解锁内容会由商店、图鉴、矿井或探险回执说明条件。" />
        </div>

        <div className="page-card !p-3 space-y-3">
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-cream-dark/10 p-1">
            {PANEL_LABELS.map((item) => <button type="button" key={item.id} onClick={() => setPanel(item.id)} className={`rounded-lg py-1.5 text-[9px] transition-colors ${panel === item.id ? 'bg-white/70 dark:bg-black/20 text-brown shadow-sm' : 'text-brown-light/45'}`}>{item.label}</button>)}
          </div>

          {panel === 'assets' && <div className="space-y-3">
            <div>
              <div className="text-[10px] text-brown mb-1.5">实时资料 · 点击后从真实农场按需读取</div>
              <div className="grid grid-cols-3 gap-1.5">
                <FarmButton disabled={st.busy} onClick={() => run('shop')} tone="text-gold border-gold/20">🛖 两层商店</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('bag')} tone="text-mint border-mint/20">🎒 背包配方</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('encyclopedia')} tone="text-lavender border-lavender/20">📖 作物图鉴</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('market')} tone="text-sky border-sky/20">🧺 我的摊位</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('ledger')}>🧾 往来账本</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('leaderboard')} tone="text-accent border-accent/20">🏆 全服榜单</FarmButton>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[9px] text-brown-light/55">
              <div className="rounded-xl bg-mint/5 p-2"><div className="mb-1 text-brown">🌱 限定/原创种子</div>{seeds.length ? seeds.map(([name, count]) => <button type="button" key={name} onClick={() => setLimitedSeed(name)} className="mr-1 mb-1 rounded-full bg-mint/10 px-2 py-0.5 text-mint">{name}×{count}</button>) : '还没有，熔炼、商店与探险都可能得到。'}</div>
              <div className="rounded-xl bg-gold/5 p-2"><div className="mb-1 text-brown">🪨 熔炼素材</div>{materials.length ? materials.map(([name, count]) => <button type="button" key={name} onClick={() => setCraftMaterials((old) => [...old.split(',').map((x) => x.trim()).filter(Boolean), name].slice(-3).join(','))} className="mr-1 mb-1 rounded-full bg-gold/10 px-2 py-0.5 text-gold">{name}×{count}</button>) : '收获、矿井与探险会慢慢带回来。'}</div>
            </div>
            {task && <div className="rounded-xl border border-mint/15 bg-mint/5 p-2 text-[9px] leading-relaxed text-brown-light/60"><span className="text-brown">📋 当前任务：</span>{String(task.desc || task.kind || '未知任务')} · {Number(task.progress || 0)}/{Number(task.target || 0)} · 奖励{Number(task.reward || 0)}{task.currency === 'silver' ? '银币' : '金币'} · {task.accepted ? '进行中' : '尚未接取'}</div>}
          </div>}

          {panel === 'growth' && <div className="space-y-3">
            <div>
              <div className="text-[10px] text-brown mb-1.5">土地与每日目标</div>
              <div className="grid grid-cols-3 gap-1.5">
                <FarmButton disabled={st.busy} onClick={() => run('upgrade-land')} tone="text-gold border-gold/20">⛰️ 升级土地</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('accept-task')} tone="text-mint border-mint/20">📋 接取任务</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('abandon-task')} tone="text-red-500 border-red-300/30">🗑️ 放弃任务</FarmButton>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-brown mb-1.5"><Pickaxe size={11} className="inline mr-1" />地下开拓 · 五级矿机与103种收藏</div>
              <div className="grid grid-cols-4 gap-1.5">
                <FarmButton disabled={st.busy} onClick={() => run('mine')}>矿井总览</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('mine-buy')} tone="text-gold border-gold/20">买矿机</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('mine-dig')} tone="text-brown border-brown-light/20">下矿3镐</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('mine-upgrade')} tone="text-mint border-mint/20">升级矿机</FarmButton>
              </div>
              <div className="mt-1.5 grid grid-cols-5 gap-1"><span className="text-[9px] text-brown-light/35 self-center">奇遇选择</span>{['A', 'B', 'C', 'D'].map((option) => <button type="button" key={option} disabled={st.busy} onClick={() => run('mine-choose', { option })} className="rounded-lg bg-brown-light/5 py-1.5 text-[9px] text-brown-light disabled:opacity-35">{option}</button>)}</div>
            </div>
            <div>
              <div className="text-[10px] text-brown mb-1.5">🗺️ 秘境探险 · 每次三段际遇</div>
              <div className="grid grid-cols-4 gap-1.5">
                <FarmButton disabled={st.busy} onClick={() => run('expedition')}>探险进度</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('explore', { charges: 1 })} tone="text-lavender border-lavender/20">出发1次</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('explore', { charges: 3 })} tone="text-accent border-accent/20">深挖3次</FarmButton>
                <FarmButton disabled={st.busy} onClick={() => run('retreat')}>见好就收</FarmButton>
              </div>
              <div className="mt-1.5 grid grid-cols-6 gap-1"><span className="text-[9px] text-brown-light/35 self-center">分支</span>{['A', 'B', 'C', 'D'].map((option) => <button type="button" key={option} disabled={st.busy} onClick={() => run('choose', { option })} className="rounded-lg bg-lavender/5 py-1.5 text-[9px] text-lavender disabled:opacity-35">{option}</button>)}<button type="button" disabled={st.busy} onClick={() => run('roll')} className="rounded-lg bg-gold/5 py-1.5 text-[9px] text-gold disabled:opacity-35">掷骰</button></div>
            </div>
            <div>
              <div className="text-[10px] text-brown mb-1.5">🎨 矿物设计工作室</div>
              <div className="grid grid-cols-3 gap-1.5"><FarmButton disabled={st.busy} onClick={() => run('studio-works')}>作品集</FarmButton><FarmButton disabled={st.busy} onClick={() => run('studio-open')} tone="text-gold border-gold/20">开工作室</FarmButton><FarmButton disabled={st.busy} onClick={() => run('studio-inspire')} tone="text-lavender border-lavender/20">寻找灵感</FarmButton></div>
            </div>
          </div>}

          {panel === 'create' && <div className="space-y-3">
            <div>
              <div className="text-[10px] text-brown mb-1.5">商店购买</div>
              <div className="grid grid-cols-3 gap-1.5"><FarmButton disabled={st.busy} onClick={() => run('shop')} tone="text-gold border-gold/20">先看今日商店</FarmButton><FarmButton disabled={st.busy} onClick={() => run('buy-item', { qty: 1 })}>买1瓶药水</FarmButton><FarmButton disabled={st.busy} onClick={() => run('buy-potion-set')}>买药水套装</FarmButton><FarmButton disabled={st.busy} onClick={() => run('buy-recipe')}>买隐藏配方</FarmButton><FarmButton disabled={st.busy} onClick={() => run('buy-seed')}>买限定种子</FarmButton><FarmButton disabled={st.busy} onClick={() => run('buy-animal', { id: 'chicken' })}>🐔 给伴侣买鸡</FarmButton><FarmButton disabled={st.busy} onClick={() => run('buy-pet', { id: 'cat' })}>🐱 小猫宠物</FarmButton><FarmButton disabled={st.busy} onClick={() => run('buy-pet', { id: 'dog' })}>🐶 小狗宠物</FarmButton></div>
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] text-brown">种限定/原创种子</div>
              <div className="flex gap-1.5"><input className={INPUT_CLASS} value={limitedSeed} onChange={(e) => setLimitedSeed(e.target.value)} placeholder="从背包抄种子中文名或id" /><button type="button" disabled={st.busy || !limitedSeed.trim()} onClick={() => run('plant', { limited: limitedSeed.split(',').map((x) => x.trim()).filter(Boolean) })} className="shrink-0 rounded-xl bg-mint/12 px-3 text-[10px] text-mint disabled:opacity-35">播种</button></div>
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] text-brown">三样素材熔炼限定种子</div>
              <div className="flex gap-1.5"><input className={INPUT_CLASS} value={craftMaterials} onChange={(e) => setCraftMaterials(e.target.value)} placeholder="素材1,素材2,素材3（可点收藏页素材）" /><button type="button" disabled={st.busy || craftMaterials.split(',').filter((x) => x.trim()).length !== 3} onClick={() => run('craft', { materials: craftMaterials.split(',').map((x) => x.trim()).filter(Boolean) })} className="shrink-0 rounded-xl bg-gold/12 px-3 text-[10px] text-gold disabled:opacity-35">熔一炉</button></div>
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] text-brown">设计自己的原创作物 · 200金币并得到5颗种子</div>
              <div className="grid grid-cols-2 gap-1.5"><input className={INPUT_CLASS} value={designName} onChange={(e) => setDesignName(e.target.value)} placeholder="作物名字" /><input className={INPUT_CLASS} value={designDesc} onChange={(e) => setDesignDesc(e.target.value)} placeholder="它长什么样、有什么意义" /></div>
              <button type="button" disabled={st.busy || !designName.trim() || !designDesc.trim()} onClick={() => run('design', { name: designName, desc: designDesc })} className="w-full rounded-xl border border-lavender/20 py-2 text-[10px] text-lavender disabled:opacity-35">✨ 让这株作物诞生</button>
            </div>
            <div className="space-y-1.5"><div className="text-[10px] text-brown">购买邻居原创种子 · 20银币</div><div className="flex gap-1.5"><input className={INPUT_CLASS} value={ugcId} onChange={(e) => setUgcId(e.target.value)} placeholder="先看商店，填 ugc_..." /><button type="button" disabled={st.busy || !ugcId.trim()} onClick={() => run('buy-ugc-seed', { id: ugcId })} className="shrink-0 rounded-xl bg-lavender/10 px-3 text-[10px] text-lavender disabled:opacity-35">购买</button></div></div>
          </div>}

          {panel === 'village' && <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5"><FarmButton disabled={st.busy} onClick={() => run('wander')} tone="text-sky border-sky/20">🚶 随机串门</FarmButton><FarmButton disabled={st.busy} onClick={() => run('leaderboard')} tone="text-accent border-accent/20">🏆 找邻居</FarmButton><FarmButton disabled={st.busy} onClick={() => run('market')} tone="text-mint border-mint/20">🧺 看我摊位</FarmButton></div>
            <div className="space-y-1.5"><div className="text-[10px] text-brown">拜访某座真实农场</div><div className="flex gap-1.5"><input className={INPUT_CLASS} value={targetFarm} onChange={(e) => setTargetFarm(e.target.value)} placeholder="公开门牌号，如 RF9B8Q" /><input className={`${INPUT_CLASS} !w-16`} value={targetPlot} onChange={(e) => setTargetPlot(e.target.value)} inputMode="numeric" placeholder="地块" /></div><div className="grid grid-cols-3 gap-1.5"><FarmButton disabled={st.busy || !target} onClick={() => run('visit', { to: target })}>🎯 精准拜访</FarmButton><FarmButton disabled={st.busy || !target} onClick={() => run('water', { to: target })} tone="text-sky border-sky/20">💧 帮忙浇水</FarmButton><FarmButton disabled={st.busy || !target} onClick={() => run('steal', { to: target, plotId: Number(targetPlot) || 1 })}>🥷 顺一颗熟菜</FarmButton></div></div>
            <div className="space-y-1.5"><div className="text-[10px] text-brown">给这家门口留言</div><div className="flex gap-1.5"><input className={INPUT_CLASS} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="最多120字" /><button type="button" disabled={st.busy || !target || !message.trim()} onClick={() => run('message', { to: target, text: message })} className="shrink-0 rounded-xl bg-sky/10 px-3 text-[10px] text-sky disabled:opacity-35">留言</button></div></div>
            <div className="space-y-1.5"><div className="text-[10px] text-brown">摆摊、卖素材或从目标农场买货</div><div className="grid grid-cols-[86px_1fr_58px] gap-1.5"><select value={tradeKind} onChange={(e) => setTradeKind(e.target.value as 'material' | 'seed')} className={INPUT_CLASS}><option value="material">素材</option><option value="seed">种子</option></select><input className={INPUT_CLASS} value={tradeId} onChange={(e) => setTradeId(e.target.value)} placeholder="物品中文名或id" /><input className={INPUT_CLASS} value={tradeQty} onChange={(e) => setTradeQty(e.target.value)} inputMode="numeric" /></div><div className="grid grid-cols-3 gap-1.5"><FarmButton disabled={st.busy || !tradeId.trim()} onClick={() => run('list', { kind: tradeKind, id: tradeId, qty })}>🧺 上架摊位</FarmButton><FarmButton disabled={st.busy || tradeKind !== 'material' || !tradeId.trim()} onClick={() => run('sell-npc', { id: tradeId, qty })}>🏧 卖给阿土</FarmButton><FarmButton disabled={st.busy || !target || !tradeId.trim()} onClick={() => run('buy', { kind: tradeKind, id: tradeId, qty, to: target })}>🛒 从邻居购买</FarmButton></div></div>
          </div>}
        </div>

        <div className="page-card !p-3 space-y-2 border-mint/15">
          <div className="flex items-center gap-1.5 text-[11px] text-brown"><Sparkles size={13} className="text-mint" /> {st.name}愿意说出来的打算</div>
          {st.thoughts.length ? <div className="space-y-1.5">{st.thoughts.slice(0, 4).map((t) => <div key={`${t.at}-${t.command}`} className="rounded-xl bg-mint/5 px-2.5 py-2"><div className="text-[10px] leading-relaxed text-brown-light/65">{t.text}</div><div className="mt-1 text-[8px] font-mono text-mint/65">{t.source === 'chat' ? '从聊天出发' : '从农场页出发'} · {t.command}</div></div>)}</div> : <div className="text-[10px] leading-relaxed text-brown-light/45">在聊天里邀请TA去农场，或点“请TA亲自忙一趟”，这里会留下TA愿意表达的打算；不会展示或伪造模型内部隐藏推理。</div>}
          <Expl label="查看什么会进记忆" text="普通流水只留在真实农场存档；图鉴新发现、土地升级、限定/传说/奇遇等里程碑才进入共同活动与长期记忆，防止记忆变脏和额度上涨。" />
          {st.autoRunning && <div className="text-[9px] text-sky">已把紧凑真实局面交给当前聊天会话，{st.name}正在亲自选择；切到聊天不会中断。</div>}
        </div>

        <div className="page-card !p-3 space-y-2"><div className="text-[11px] text-brown">农场回执</div><div className="whitespace-pre-wrap text-[10px] leading-relaxed text-brown-light/60 max-h-64 overflow-y-auto">{st.busy ? '农场正在结算…' : st.output || '巡视一下就会看到此刻能做什么。'}</div></div>

        <form onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { void st.command(custom); setCustom(''); } }} className="flex gap-2">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="如 run common=3 fantasy=3; harvest" className="flex-1 min-w-0 rounded-xl border border-cream-dark/30 dark:border-accent/15 bg-white/55 dark:bg-[#221f1c]/55 px-3 py-2 text-[11px] text-brown outline-none focus:border-mint/50" />
          <button disabled={st.busy || !custom.trim()} className="w-10 rounded-xl bg-mint/15 text-mint flex items-center justify-center disabled:opacity-35"><Send size={14} /></button>
        </form>
      </div>
    </div>
  );
}
