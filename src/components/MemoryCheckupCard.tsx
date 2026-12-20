import { useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Play, Loader2 } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { runMemoryCheckup, type CheckupResult } from '../stores/chatStore';

// 记忆体检（第九十九批·收官规划阶段一）：10问命中率抽查做成一个按钮。
// 抽10条记忆→系统AI替你出10个日常问法的问题→每问跑一遍聊天真实同款检索线→给出命中率仪表。
// 结果存本地(按角色)，下次打开还能看上次的分数——记忆好不好看数字，不靠感觉。
export function MemoryCheckupCard() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const role = roles.find((r) => r.id === currentAiId);
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState<CheckupResult | null>(() => {
    try { return JSON.parse(localStorage.getItem(`memory-checkup:${useAppStore.getState().currentAiId}`) || 'null'); } catch { return null; }
  });
  const [showItems, setShowItems] = useState(false);

  const loadLast = (aiId: string) => {
    try { setResult(JSON.parse(localStorage.getItem(`memory-checkup:${aiId}`) || 'null')); } catch { setResult(null); }
  };

  const run = async () => {
    if (!role || running) return;
    setRunning(true); setErr(''); setStage('准备中…');
    try {
      const r = await runMemoryCheckup(role.id, (_done, _total, s) => setStage(s));
      if ('error' in r) setErr(r.error);
      else { setResult(r); setShowItems(true); }
    } catch (e: any) { setErr(String(e?.message || e || '体检没跑成')); }
    setRunning(false); setStage('');
  };

  const pct = result && result.total ? Math.round((result.hits / result.total) * 100) : null;
  const tone = pct === null ? '' : pct >= 80 ? 'text-mint' : pct >= 50 ? 'text-gold' : 'text-maple';
  const verdict = pct === null ? '' : pct >= 80 ? '记性很好' : pct >= 50 ? '还行，有几条想不起来' : '不太妙，检索该调调了';

  return (
    <div className="rounded-2xl bg-white/55 dark:bg-[#1c1a17]/50 border border-cream-dark/25 dark:border-accent/12 backdrop-blur-sm">
      <button onClick={() => { setOpen(!open); if (!open && role) loadLast(role.id); }} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[12.5px] text-brown">
        <Activity size={14} className="text-gold" />
        记忆体检（10问抽查）
        {pct !== null && <span className={`text-[10px] px-1.5 py-0.5 rounded-full bg-cream-dark/15 dark:bg-white/[0.06] ${tone}`}>{result!.hits}/{result!.total}</span>}
        {open ? <ChevronUp size={14} className="ml-auto text-brown-light/30" /> : <ChevronDown size={14} className="ml-auto text-brown-light/30" />}
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 space-y-3">
          <p className="text-[10px] text-brown-light/45 leading-relaxed">
            从 {role?.name || 'TA'} 的记忆里抽 10 条，替你出 10 个平时会问的问题，每个问题都走一遍<b>和聊天完全相同</b>的找记忆流程，看 TA 能不能想起来。跑一次约半分钟、花一点系统AI的小钱；只读记忆库，不会改动任何东西。核心记忆(随身带的)不用考，考的是"翻记忆"的本事。
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={run} disabled={running || !role} className="px-3 py-1.5 rounded-xl text-[11px] bg-accent/10 text-accent disabled:opacity-40 flex items-center gap-1.5">
              {running ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
              {running ? (stage || '体检中…') : `给 ${role?.name || '当前角色'} 做一次体检`}
            </button>
            {result && !running && (
              <span className="text-[9.5px] text-brown-light/35">
                上次：{new Date(result.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
          {err && <div className="text-[10.5px] text-maple">{err}</div>}
          {result && (
            <div className="space-y-2">
              <div className="flex items-baseline gap-2.5">
                <span className={`font-display text-[1.6rem] leading-none ${tone}`} style={{ fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
                <span className="text-[11px] text-brown-light/55">{result.hits}/{result.total} 问想起来了 · {verdict}{result.note ? ` · ${result.note}` : ''}</span>
              </div>
              <div className="h-[5px] rounded-full bg-brown-light/12 overflow-hidden">
                <div className={`h-full rounded-full transition-all ${pct! >= 80 ? 'bg-mint/70' : pct! >= 50 ? 'bg-gold/70' : 'bg-maple/70'}`} style={{ width: `${pct}%` }} />
              </div>
              <button onClick={() => setShowItems((v) => !v)} className="text-[10px] text-brown-light/40 flex items-center gap-1">
                {showItems ? <ChevronUp size={10} /> : <ChevronDown size={10} />} 每一问的明细
              </button>
              {showItems && result.items.map((it, i) => (
                <div key={i} className="rounded-xl bg-cream-dark/8 dark:bg-white/[0.04] px-2.5 py-2 text-[10.5px] leading-relaxed">
                  <div className="text-brown/85">{it.hit ? '✓' : '✗'} 问：{it.question}</div>
                  <div className="text-brown-light/45 truncate">考的记忆：{it.expected}</div>
                  <div className={it.hit ? 'text-mint/80' : 'text-maple/80'}>{it.via}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
