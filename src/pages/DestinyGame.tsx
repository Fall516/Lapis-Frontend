import { useEffect, useState } from 'react';
import { Sparkles, RotateCcw, Settings2, X, Plus } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useDestiny, type DestinyRole } from '../stores/destinyStore';
import { DIM_META, type DimKey } from '../utils/destinyCards';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { sessionEcho } from '../utils/gameMilestone';

export function DestinyGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useDestiny();
  const activeRole = roles.find((r) => r.id === st.aiId);
  const [editing, setEditing] = useState(false);

  useEffect(() => () => useDestiny.getState().reset(), []);

  const resolveConn = (r: any): DestinyRole['conn'] => {
    if (r.transportMode === 'A') {
      if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
      return undefined;
    }
    const c = apiConnections.find((x) => x.id === r.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
    return undefined;
  };
  // 四六九〇批：开场带上一场一取的往局回忆（冻结进本场，「再抽一次」同线程沿用；失败=空开场照常）
  const start = async (r: any) => { const echo = await sessionEcho(r.id).catch(() => ''); st.startGame({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 2200, { includeCreativeRules: true }), conn: resolveConn(r), echo: echo || undefined }); };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Sparkles size={18} className="text-accent" /> 命运牌阵 · 谁来讲</h2>
        <Expl text="抽四张牌——时空坐标·母题·身份·变数，TA 会把它们串成一个故事/穿越的开场，你俩接着往下走。这是「让 TA 当讲故事的人」的文字游戏。牌库可以自己改（点右上角齿轮）。任何角色都能玩。" />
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

  const draw = st.draw;

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-4 pt-3 shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <div className="flex items-center gap-3">
          <button onClick={() => setEditing(true)} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-accent"><Settings2 size={13} /> 牌库</button>
          <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-accent"><RotateCcw size={12} /> 换人</button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {/* 四张牌 */}
        <div className="grid grid-cols-2 gap-2.5 mt-3">
          {DIM_META.map((dim) => {
            const val = draw ? draw[dim.key] : '';
            const flipped = !!val && !st.drawing;
            return (
              <div key={dim.key} className="rounded-2xl aspect-[3/2] relative overflow-hidden flex flex-col items-center justify-center p-2 text-center transition-all"
                style={{ background: flipped ? `linear-gradient(150deg,${dim.color}22,${dim.color}11)` : 'linear-gradient(150deg,#c9b48f,#b19a6f)', border: `1px solid ${flipped ? dim.color + '55' : 'transparent'}` }}>
                {st.drawing ? (
                  <span className="text-2xl animate-pulse">🎴</span>
                ) : flipped ? (
                  <>
                    <div className="flex items-center gap-1 text-[9px] font-medium mb-1" style={{ color: dim.color }}>{dim.emoji} {dim.label}</div>
                    <div className="text-[12.5px] text-brown font-medium leading-snug">{val}</div>
                  </>
                ) : (
                  <>
                    <span className="text-2xl opacity-60">{dim.emoji}</span>
                    <div className="text-[9px] text-[#6b5836]/70 mt-1">{dim.label}</div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* 抽牌 */}
        <button onClick={() => st.shuffle()} disabled={st.drawing || st.thinking} className="w-full mt-3 py-3 rounded-2xl bg-gradient-to-r from-accent to-[#b06fa0] text-cream text-sm font-medium shadow active:scale-[0.99] disabled:opacity-60 transition-all">
          {st.drawing ? '洗牌中…' : draw ? '🎴 重抽一阵' : '🎴 抽牌·翻开命运'}
        </button>

        {/* TA 的解读(故事开场) */}
        {(st.reading || st.thinking) && (
          <div className="mt-4 rounded-2xl border border-accent/20 bg-white/55 dark:bg-[#1c1a17]/45 backdrop-blur-sm px-4 py-3.5">
            <div className="flex items-center gap-2 mb-2">
              <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={24} />
              <span className="text-[11px] text-brown-light/50">{st.name} 讲起这个故事</span>
            </div>
            {st.thinking ? (
              <div className="text-[12px] text-brown-light/40 animate-pulse">TA 正在把牌串成故事…</div>
            ) : (
              <p className="font-serif text-[13.5px] text-brown/85 leading-[1.85] whitespace-pre-wrap">{st.reading}</p>
            )}
          </div>
        )}
        {!draw && !st.drawing && <div className="text-center text-[11px] text-brown-light/35 mt-6">翻开四张牌，看看命运给你们什么故事～</div>}
      </div>

      {editing && <PoolEditor onClose={() => setEditing(false)} />}
    </div>
  );
}

function PoolEditor({ onClose }: { onClose: () => void }) {
  const st = useDestiny();
  const [dim, setDim] = useState<DimKey>('spacetime');
  const [text, setText] = useState('');
  // 恢复默认走"两步确认"（第一次点变红提示、3秒不点自动还原），去掉原生 confirm——守项目弹窗规矩
  const [resetArm, setResetArm] = useState(false);
  useEffect(() => {
    if (!resetArm) return;
    const t = window.setTimeout(() => setResetArm(false), 3000);
    return () => window.clearTimeout(t);
  }, [resetArm]);
  const meta = DIM_META.find((d) => d.key === dim)!;
  const list = st.pools[dim];

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center pgy-overlay" onClick={onClose}>
      <div className="absolute inset-0" />
      <div className="relative w-full max-w-md m-0 sm:m-5 modal-sheet backdrop-blur-xl rounded-t-3xl sm:rounded-2xl p-4 border modal-line max-h-[82vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3 shrink-0">
          <div className="text-[13px] text-brown font-medium">自定义牌库</div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => { if (resetArm) { st.resetPools(); setResetArm(false); } else { setResetArm(true); } }}
              className={`text-[11px] transition-colors ${resetArm ? 'text-rose-warm font-medium' : 'text-brown-light/45 hover:text-rose-warm'}`}
            >
              {resetArm ? '再点一次确认覆盖你加的牌' : '恢复默认'}
            </button>
            <button onClick={onClose} className="p-2 -m-1 text-brown-light/40 hover:text-brown active:scale-95 transition-all"><X size={16} /></button>
          </div>
        </div>

        {/* 维度切换 */}
        <div className="flex gap-1.5 mb-3 shrink-0">
          {DIM_META.map((d) => (
            <button key={d.key} onClick={() => setDim(d.key)} className={`flex-1 py-1.5 rounded-xl text-[10.5px] transition-colors ${dim === d.key ? 'text-white' : 'text-brown-light/55 bg-cream-dark/20'}`} style={dim === d.key ? { background: d.color } : undefined}>
              {d.emoji} {d.label}
            </button>
          ))}
        </div>
        <div className="text-[10px] text-brown-light/40 mb-2 shrink-0">{meta.hint} · 共 {list.length} 张</div>

        {/* 列表 */}
        <div className="flex-1 overflow-y-auto space-y-1.5 mb-3">
          {list.map((c, i) => (
            <div key={i} className="flex items-center gap-2 bg-white/50 dark:bg-[#221f1c]/50 rounded-xl px-3 py-2">
              <span className="flex-1 text-[12px] text-brown">{c}</span>
              <button onClick={() => st.removeCard(dim, i)} className="p-2 -m-1.5 text-brown-light/30 hover:text-rose-warm active:scale-95 transition-all shrink-0"><X size={13} /></button>
            </div>
          ))}
          {list.length === 0 && <div className="text-center text-[11px] text-brown-light/40 py-4">这维度空了，加几张吧</div>}
        </div>

        {/* 添加 */}
        <div className="flex gap-2 shrink-0">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && text.trim()) { st.addCard(dim, text); setText(''); } }}
            placeholder={`加一张「${meta.label}」牌…`} className="flex-1 bg-white/70 dark:bg-[#1c1a17]/60 rounded-xl px-3 py-2 text-[12px] text-brown border border-cream-dark/25 dark:border-accent/10 focus:outline-none focus:border-accent/40" />
          <button onClick={() => { if (text.trim()) { st.addCard(dim, text); setText(''); } }} disabled={!text.trim()} className="p-2.5 rounded-xl bg-accent text-white disabled:opacity-40 shrink-0"><Plus size={15} /></button>
        </div>
      </div>
    </div>
  );
}
