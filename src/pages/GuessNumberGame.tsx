import { useEffect, useMemo, useState } from 'react';
import { Hash, RotateCcw, Send, Flag } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useGuessNumber, type GnRole } from '../stores/guessNumberStore';
import { GN_LEN } from '../utils/guessNumber';
import { RoleAvatar } from '../components/RoleAvatar';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { sessionEcho } from '../utils/gameMilestone';

// 和某个角色玩猜数字：角色心里想个 GN_LEN 位不重复的数字，你来猜，几A几B 由算法判、角色说反应话。
// 任何角色都能玩(含纯订阅name)：有可用连接→角色本人的口吻反应；没有→暖心兜底话。
export function GuessNumberGame({ onExit }: { onExit: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const st = useGuessNumber();
  const activeRole = roles.find((r) => r.id === st.aiId);
  const [input, setInput] = useState('');

  useEffect(() => () => useGuessNumber.getState().reset(), []); // 离开清对局

  // 复刻 chatStore.resolveRoleConn：A(订阅)走桥接、B走中转站连接；纯 CLI 无连接→兜底话。
  const resolveConn = (r: any): GnRole['conn'] => {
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

  // 四六九〇批：开局带上一局一取的往局回忆（冻结进本局线程，字节稳定；失败=空开局照常）
  const start = async (r: any) => {
    const echo = await sessionEcho(r.id).catch(() => '');
    st.startGame({ aiId: r.id, name: r.name, color: r.color, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }), conn: resolveConn(r), echo: echo || undefined });
    setInput('');
  };

  const submit = () => { if (!input.trim()) return; useGuessNumber.getState().submit(input); setInput(''); };

  // 猜过的位置反馈色：位置对(A)绿、数字对位置错(B)黄，方便一眼看进度。
  const rows = st.guesses;
  const guessed = useMemo(() => rows.map((r) => ({ ...r })), [rows]);

  // ── 选角色 ──
  if (st.phase === 'idle') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <h2 className="page-title flex items-center gap-2"><Hash size={18} className="text-mint" /> 猜数字 · 和谁玩</h2>
        <div className="text-[11px] text-brown-light/45 leading-relaxed">
          TA 会想一个 <b>{GN_LEN} 位、各不相同</b>的数字让你猜。每猜一次告诉你 <b>几A几B</b>：<b className="text-mint">A</b>=数字对且位置也对，<b className="text-gold">B</b>=数字对但位置不对。对错全由算法判，TA 只管说反应话。
        </div>
        {roles.length === 0 ? (
          <div className="page-card text-[12px] text-brown-light/60 py-6 text-center">还没有角色，先去「角色」建一个吧。</div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {roles.map((r) => (
              <button key={r.id} onClick={() => start(r)}
                className="page-card flex flex-col items-center gap-1.5 py-3 transition-all hover:ring-2 hover:ring-mint active:scale-[0.98]">
                <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={36} />
                <div className="text-[11px] text-brown truncate max-w-full">{r.name}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const won = st.phase === 'won';
  const guessedRight = won && !st.gaveUp;

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown">← 返回</button>
        <button onClick={() => st.reset()} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-mint"><RotateCcw size={12} /> 换个人/重开</button>
      </div>

      {/* 角色 + 开场白 */}
      <div className="flex items-center gap-2.5 mt-3 shrink-0">
        <RoleAvatar name={st.name} color={st.color} avatar={activeRole?.avatar} size={40} className="shadow" />
        <div>
          <div className="text-[13px] font-medium text-brown">{st.name}</div>
          <div className="text-[10px] text-brown-light/45">想好一个 {GN_LEN} 位不重复的数字啦，猜猜看～</div>
        </div>
      </div>

      {/* 猜测历史 */}
      <div className="flex-1 overflow-y-auto mt-3 space-y-2 pr-0.5">
        {guessed.length === 0 && (
          <div className="text-center text-[11px] text-brown-light/35 py-8">在下面输入 {GN_LEN} 个不重复的数字，开始猜吧</div>
        )}
        {guessed.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <div className="text-[10px] text-brown-light/30 w-5 text-right">{i + 1}</div>
            {/* 数字块保持中性——只用总的 A/B 反馈，不逐位泄露答案 */}
            <div className="flex gap-1">
              {r.guess.map((d, j) => (
                <div key={j} className="w-7 h-8 rounded-md flex items-center justify-center text-[14px] font-bold border bg-white/85 dark:bg-[#221f1c] border-cream-dark/40 text-brown">{d}</div>
              ))}
            </div>
            <div className="flex items-center gap-1 text-[12px] font-semibold">
              <span className="text-mint">{r.a}A</span>
              <span className="text-gold">{r.b}B</span>
            </div>
            {(r.say || r.sayLoading) && (
              <div className="text-[10px] text-brown-light/60 bg-cream-dark/15 dark:bg-[#221f1c] rounded-lg px-2 py-1 max-w-[42%] truncate">
                {r.sayLoading ? '…' : `“${r.say}”`}
              </div>
            )}
          </div>
        ))}
      </div>

      {st.err && <div className="text-[11px] text-maple text-center py-1 shrink-0">{st.err}</div>}

      {/* 结算 或 输入区 */}
      {won ? (
        <div className="page-card text-center space-y-2.5 py-5 mt-2 shrink-0">
          <div className="text-2xl">{guessedRight ? '🎉' : '🙈'}</div>
          <div className="text-sm font-medium text-brown">
            {guessedRight ? `${st.guesses.length} 次猜中！` : '答案揭晓'}
          </div>
          <div className="flex items-center justify-center gap-1.5">
            {st.secret.map((d, i) => (
              <div key={i} className="w-8 h-9 rounded-md flex items-center justify-center text-[16px] font-bold bg-mint/12 border border-mint/40 text-mint">{d}</div>
            ))}
          </div>
          <button onClick={() => st.reset()} className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-mint to-sky text-cream text-sm font-medium shadow">再来一局</button>
        </div>
      ) : (
        <div className="shrink-0 mt-2 space-y-2">
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value.replace(/[^\d]/g, '').slice(0, GN_LEN))}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); }}
              inputMode="numeric"
              placeholder={`${GN_LEN} 个不重复的数字`}
              className="flex-1 px-4 py-3 rounded-2xl bg-cream-dark/15 dark:bg-[#221f1c] text-brown text-[15px] tracking-[0.3em] outline-none border border-transparent focus:border-mint/50"
            />
            <button onClick={submit} disabled={input.length !== GN_LEN}
              className="px-5 rounded-2xl bg-gradient-to-r from-mint to-sky text-cream text-sm font-medium disabled:opacity-35 shadow flex items-center gap-1">
              <Send size={15} /> 猜
            </button>
          </div>
          <button onClick={() => st.giveUp()} className="w-full py-2 text-[11px] text-brown-light/40 hover:text-maple flex items-center justify-center gap-1">
            <Flag size={11} /> 认输 · 看答案
          </button>
        </div>
      )}
    </div>
  );
}
