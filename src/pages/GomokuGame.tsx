import { useEffect, useState } from 'react';
import { Grid3x3, RotateCcw, Undo2 } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useGomoku, type GoRole } from '../stores/gomokuStore';
import { SIZE, HUMAN, AI } from '../utils/gomoku';
import { RoleAvatar } from '../components/RoleAvatar';
import { Expl } from '../components/Expl';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { bucketEcho } from '../utils/gameMilestone';

export function GomokuGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useGomoku();
  const [firstMover, setFirstMover] = useState<'human' | 'ai'>('human');
  const [relaxed, setRelaxed] = useState(false);
  const activeRole = roles.find((r) => r.id === st.aiId);

  useEffect(() => () => useGomoku.getState().reset(), []);

  const resolveConn = (r: any): GoRole['conn'] => {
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
    const echo = await bucketEcho('gomoku', r.id).catch(() => '');
    st.startGame({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: resolveConn(r), echo: echo || undefined, firstMover, relaxed });
  };

  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Grid3x3 size={18} className="text-brown" /> 五子棋 · 和谁下</h2>
        <Expl text="支持自选先手与棋风难度；对局支持悔棋，胜负结果会自动记入你们刚发生的事，回聊天TA也记得这盘棋。" />
        <div className="grid grid-cols-2 gap-2 text-[11px] border-b border-brown-light/15 pb-3">
          <div className="flex gap-2">
            <button type="button" onClick={() => setFirstMover('human')} className={`flex-1 py-1.5 border-b-2 ${firstMover === 'human' ? 'border-accent text-brown font-medium' : 'border-transparent text-brown-light/45'}`}>我先手</button>
            <button type="button" onClick={() => setFirstMover('ai')} className={`flex-1 py-1.5 border-b-2 ${firstMover === 'ai' ? 'border-accent text-brown font-medium' : 'border-transparent text-brown-light/45'}`}>TA先手</button>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setRelaxed(false)} className={`flex-1 py-1.5 border-b-2 ${!relaxed ? 'border-mint text-brown font-medium' : 'border-transparent text-brown-light/45'}`}>认真博弈</button>
            <button type="button" onClick={() => setRelaxed(true)} className={`flex-1 py-1.5 border-b-2 ${relaxed ? 'border-mint text-brown font-medium' : 'border-transparent text-brown-light/45'}`}>轻松让子</button>
          </div>
        </div>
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

  const statusText = st.phase === 'over'
    ? (st.winner === HUMAN ? '你赢了' : st.winner === AI ? `${st.name} 赢了` : '平局')
    : st.phase === 'ai' ? `${st.name} 落子中…` : '轮到你（黑子）';

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <div className="flex items-center gap-3">
          <span className="text-[10.5px] font-mono text-brown-light/40">第 {st.moves.length} 手</span>
          <button type="button" disabled={st.phase !== 'human' || st.moves.length < 2} onClick={() => st.undoMove()} className="flex items-center gap-1 text-[11px] text-brown-light/55 hover:text-accent disabled:opacity-30"><Undo2 size={12} /> 悔棋</button>
          <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-accent"><RotateCcw size={12} /> 换人/重开</button>
        </div>
      </div>

      <div className="flex items-center justify-center gap-2 mt-3 shrink-0">
        <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={24} />
        <span className="text-[12px] text-brown">{statusText}</span>
        {(st.say || st.thinking) && st.phase === 'over' && <span className="text-[11px] text-accent bg-accent/8 rounded-lg px-2 py-0.5 max-w-[45%] truncate">{st.thinking ? '…' : `“${st.say}”`}</span>}
      </div>

      {/* 棋盘 */}
      <div className="flex-1 flex items-center justify-center min-h-0 py-3">
        <div
          className="w-full max-w-[380px] aspect-square rounded-lg p-1.5 shadow-inner"
          style={{ background: 'linear-gradient(135deg,#e8d3a8,#dcc190)', display: 'grid', gridTemplateColumns: `repeat(${SIZE}, 1fr)`, gap: '1px' }}
        >
          {st.board.map((v, i) => (
            <button
              key={i}
              onClick={() => st.placeHuman(i)}
              disabled={st.phase !== 'human' || v !== 0}
              className="relative flex items-center justify-center"
              style={{ aspectRatio: '1' }}
            >
              {/* 交叉线感：用细边框格 */}
              <span className="absolute inset-0 border-[0.5px] border-[#b89968]/40" />
              {v !== 0 && (
                <span
                  className={`relative w-[78%] h-[78%] rounded-full ${st.winLine.includes(i) ? 'ring-2 ring-mint scale-105' : i === st.last ? 'ring-2 ring-rose-warm/70' : ''}`}
                  style={v === HUMAN
                    ? { background: 'radial-gradient(circle at 35% 30%, #555, #111)' }
                    : { background: 'radial-gradient(circle at 35% 30%, #fff, #cdb)', border: '1px solid #a99' }}
                />
              )}
            </button>
          ))}
        </div>
      </div>

      {st.phase === 'over' && (
        <button onClick={() => st.reset()} className="shrink-0 w-full py-3 rounded-2xl bg-gradient-to-r from-accent to-[#b58c50] text-cream text-sm font-medium shadow">再来一盘</button>
      )}
    </div>
  );
}
