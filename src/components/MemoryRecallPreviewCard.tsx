import { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, ScanSearch, Send } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { runRecallPreview, type RecallPreviewResult } from '../stores/chatStore';

// 记忆召回预演（第一八四〇批）：输入名字/事情，把「TA这轮真会收到的资料包」摊开看。
// 与体检卡（九十九批·抽样打分）互补——这里是指定话题的透视镜：几条、哪条是定义、
// 哪条是降位后仍保底的失忆日记、哪条直接命中（每条整条送达，不截半条）。零LLM调用零额度、只读不写。
export function MemoryRecallPreviewCard() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const role = roles.find((r) => r.id === currentAiId);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<RecallPreviewResult | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  const run = async () => {
    if (!role || running || !input.trim()) return;
    setRunning(true); setErr(''); setExpanded(null);
    try {
      const r = await runRecallPreview(role.id, input);
      if ('error' in r) { setErr(r.error); setResult(null); }
      else setResult(r);
    } catch (e: any) { setErr(String(e?.message || e || '预演没跑成')); }
    setRunning(false);
  };

  return (
    <div className="rounded-2xl bg-white/55 dark:bg-[#1c1a17]/50 border border-cream-dark/25 dark:border-accent/12 backdrop-blur-sm">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[12.5px] text-brown">
        <ScanSearch size={14} className="text-gold" />
        召回预演（问TA之前先看看资料包）
        {open ? <ChevronUp size={14} className="ml-auto text-brown-light/30" /> : <ChevronDown size={14} className="ml-auto text-brown-light/30" />}
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 space-y-3">
          <p className="text-[10px] text-brown-light/45 leading-relaxed">
            输入一个名字或一件事（像平时那样问也行，比如「还记得海港书店吗」），这里会走一遍<b>和聊天完全相同</b>的找记忆流程，把 {role?.name || 'TA'} 那一轮真会拿到的资料包原样摊开——不发消息、不花任何额度、不改动任何东西。TA 答得含糊时，先来这儿看看是资料没找回来，还是找回来了没答好。
          </p>
          <div className="flex items-center gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void run(); }}
              placeholder="名字 / 事情 / 平时的问法…"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl text-[11px] bg-cream-dark/10 dark:bg-white/[0.05] text-brown placeholder:text-brown-light/35 outline-none focus:ring-1 focus:ring-accent/30"
            />
            <button onClick={run} disabled={running || !role || !input.trim()} className="px-3 py-1.5 rounded-xl text-[11px] bg-accent/10 text-accent disabled:opacity-40 flex items-center gap-1.5 shrink-0">
              {running ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />}
              {running ? '找记忆中…' : '预演'}
            </button>
          </div>
          {err && <div className="text-[10.5px] text-maple">{err}</div>}
          {result && (
            <div className="space-y-2">
              <div className="text-[10.5px] text-brown-light/55 leading-relaxed">
                {result.lines.length ? (
                  <>会带上 <b className="text-brown">{result.lines.length}</b> 条资料、共 {result.totalChars} 字
                    {result.recallWide ? '（识别为追忆点名，预算放宽到9条、每条整条）' : '（日常轮口径：最多6条、每条整条）'}
                    {result.namedRecall && ' · 会套「明确记录」外框'}
                    {result.ombreTried && ` · Ombre候选${result.ombreGot}条`}
                    {result.qtext !== result.input && <> · 实际检索句：「{result.qtext.slice(0, 40)}」</>}
                  </>
                ) : (
                  <>什么都没找到——库里可能真没有这个话题的记忆，或者换个说法再试试（比如带上「记得」两个字）。</>
                )}
              </div>
              {result.lines.map((l, i) => (
                <div key={i} className="rounded-xl bg-cream-dark/8 dark:bg-white/[0.04] px-2.5 py-2 text-[10.5px] leading-relaxed">
                  <div className="flex items-center gap-1 flex-wrap mb-1">
                    {l.directHit && <span className="text-[9px] px-1.5 py-px rounded-full bg-mint/12 text-mint">直接命中</span>}
                    {l.definitional && <span className="text-[9px] px-1.5 py-px rounded-full bg-gold/12 text-gold">定义</span>}
                    {l.failureNote && <span className="text-[9px] px-1.5 py-px rounded-full bg-maple/12 text-maple">失忆日记·待确认</span>}
                    {l.fromOmbre && <span className="text-[9px] px-1.5 py-px rounded-full bg-cream-dark/15 dark:bg-white/[0.06] text-brown-light/55">Ombre</span>}
                    <span className="text-[9px] text-brown-light/35 ml-auto">{l.text.length}字{l.hot ? '·命中' : ''}</span>
                  </div>
                  <div className="text-brown/85 whitespace-pre-wrap break-words">{expanded === i ? l.full : l.text}</div>
                  {l.full.length > l.text.length && (
                    <button onClick={() => setExpanded(expanded === i ? null : i)} className="mt-1 text-[9.5px] text-brown-light/40">
                      {expanded === i ? '收起，只看会注入的部分' : `这条原文共${l.full.length}字，点开看全文`}
                    </button>
                  )}
                </div>
              ))}
              <p className="text-[9px] text-brown-light/35 leading-relaxed">
                预演=动态检索这一路。正式聊天还会另带：随身核心记忆、功能/牵挂/纪念日等旁路材料；8轮内刚发过的相同资料会自动省略（点名追问除外）。
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
