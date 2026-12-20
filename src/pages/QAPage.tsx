import { useState, useEffect, useRef } from 'react';
import { bjDayKey } from '../utils/bjTime.ts';
import { HelpCircle, Plus, Loader2, Eye, EyeOff, RefreshCw, Shuffle, X } from 'lucide-react';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { SectionLabel } from '../components/SectionLabel';
import { EmptyState } from '../components/EmptyState';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { boardMemory } from '../utils/memoryService';
import { useAppStore } from '../stores/appStore';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { EditorialHeader } from '../components/EditorialHeader';
import { ModuleSummary } from '../components/ModuleSummary';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { useSaveFlash } from '../utils/useSaveFlash';

interface QA {
  id: number;
  question: string;
  answer_companion: string | null;
  answer_user: string | null;
  date: string;
  asked_by: string;
  created_at: string;
}

const SAMPLE_QUESTIONS = [
  '今天最开心的一件事是什么',
  '如果能去任何地方旅行，想去哪里',
  '最近在想什么',
  '用一个颜色形容今天的心情',
  '最近有没有学到什么新东西',
  '如果明天是世界末日，今天要做什么',
  '最近最想吃什么',
  '用三个词形容对方',
];

export function QAPage() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const userProfile = useAppStore((s) => s.userProfile);
  const { aiFilter, viewAiId, roles } = useRoleView('qa');
  const cacheKey = `qa-questions-${viewAiId}`;
  const cachedQA = useRef(getCache<QA[]>(cacheKey));
  const firstLoad = useRef(true);
  const qFlash = useSaveFlash(); // 八九五批：保存失败可见化（提问/提交答案各一枚）
  const ansFlash = useSaveFlash();
  const [questions, setQuestions] = useState<QA[]>(() => cachedQA.current ?? []);
  const [loading, setLoading] = useState(!cachedQA.current);
  const [refreshing, setRefreshing] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [newQ, setNewQ] = useState('');
  const [myAnswer, setMyAnswer] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [askErr, setAskErr] = useState('');
  const [ansErr, setAnsErr] = useState('');
  const [posting, setPosting] = useState(false); // 九九三批：异步写库加载态
  const [answering, setAnswering] = useState(false);
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;

  const load = async () => {
    const key = cacheKey;
    let q = supabase.from('daily_qa').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q
      .order('created_at', { ascending: false })
      .limit(30);
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setQuestions(data);
    }
    if (keyRef.current === key) setLoading(false);
  };

  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      if (cachedQA.current) return;
    } else {
      // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，不再挂着上一位的等网络
      const cached = getCache<QA[]>(cacheKey);
      setQuestions(cached ?? []);
      setLoading(cached === null);
    }
    load();
  }, [viewAiId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const addQuestion = async (q?: string) => {
    const question = q || newQ.trim();
    if (!question || posting) return;
    setAskErr('');
    setPosting(true); // 九九三批：写库期间转圈+防双击（随机抽题共用这个态）
    try {
      const { data: ins, error } = await supabase.from('daily_qa').insert({
        question,
        answer_user: myAnswer.trim() || null,
        asked_by: 'user',
        date: bjDayKey(),
        ai_id: aiFilter || currentAiId,
      }).select('id');
      // 二九六批·失败保留你写的问题/答案别清空；八九五批·失败亮出来；九三三批·补一行原因
      if (error) { setAskErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); qFlash.flashFail(); return; }
      boardMemory(aiFilter || currentAiId, 'daily_qa', (ins as any)?.[0]?.id, { question });
      setNewQ('');
      setMyAnswer('');
      setShowNew(false);
      await load();
    } finally { setPosting(false); }
  };

  const randomQuestion = () => {
    const q = SAMPLE_QUESTIONS[Math.floor(Math.random() * SAMPLE_QUESTIONS.length)];
    addQuestion(q);
  };

  const submitAnswer = async (id: number) => {
    if (!editText.trim() || answering) return;
    const answer = editText.trim();
    setAnsErr('');
    setAnswering(true); // 九九三批：写库期间转圈+防双击
    try {
      const { error } = await supabase.from('daily_qa').update({ answer_user: answer }).eq('id', id);
      // 三〇二批·答案没存上就别关编辑器别假成功；八九五批·失败亮出来；九三三批·补一行原因
      if (error) { setAnsErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); ansFlash.flashFail(); return; }
      // 体检M1补漏：用户作答以前零记忆——答完顺手记一条"问题+答案"，让TA聊天时知道你答了什么。
      // source_id 带 :answer 后缀，和提问那条(board:daily_qa:<id>)分开，各自幂等。
      if (!error) {
        const q = questions.find((x) => x.id === id);
        boardMemory((q as any)?.ai_id || aiFilter || currentAiId, 'daily_qa', `${id}:answer`, {
          question: q?.question,
          content: `${userProfile.name || 'User'}答：${answer}`,
        });
      }
      setEditingId(null);
      setEditText('');
      await load();
    } finally { setAnswering(false); }
  };

  const deleteQ = async (id: number) => {
    await supabase.from('daily_qa').delete().eq('id', id);
    await load();
  };

  const bothAnswered = (q: QA) => q.answer_companion && q.answer_user;

  const meName = userProfile.name || 'User';
  const roleName = roles.find((r) => r.id === (aiFilter || currentAiId))?.name || '角色';
  const answeredCount = questions.filter((q) => bothAnswered(q)).length;

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="animate-spin text-peach" size={24} />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Daily Q&amp;A"
        title="今日问答"
        icon={<HelpCircle size={22} className="text-peach shrink-0" strokeWidth={1.8} />}
        subtitle="提问题，各自作答，看看默契"
        focusValue={answeredCount}
        focusLabel="in sync"
        controls={<>
          <RoleViewPicker pageKey="qa" />
          <GenerateOnceButton moduleKey="qa" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={load} title="让 TA 问一个问题" />
          <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
          <button
            onClick={randomQuestion}
            disabled={posting}
            title="随机抽一道题"
            className="p-2 rounded-xl text-brown-light/40 hover:text-peach hover:bg-peach/5 active:scale-95 transition-all disabled:opacity-40"
          >
            {posting ? <Loader2 size={15} className="animate-spin" /> : <Shuffle size={15} />}
          </button>
          <button
            onClick={() => setShowNew(!showNew)}
            className="p-2 rounded-xl text-brown-light/40 hover:text-peach hover:bg-peach/5 active:scale-95 transition-all"
          >
            {showNew ? <X size={16} /> : <Plus size={16} />}
          </button>
        </>}
      />

      <ModuleSummary
        module="qa"
        moduleName="问答"
        aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : undefined}
        generatePrompt="[指令-生成摘要]读取daily_qa全部记录。统计已回答/未回答的数量。100字内概括问答的主要话题。列出最近5条问题简要。估算token数(每对约40tokens)。UPSERT到module_summaries(module='qa')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {/* ══ 出题 · 去盒子的下划线式表单（栏目眉 + hairline）══ */}
      {showNew && (
        <section className="space-y-3.5 animate-fade-in frost-lite">
          {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif">向 {roleName} 抛出一问</span>}>Ask Something</SectionLabel>
          <input
            value={newQ}
            onChange={(e) => setNewQ(e.target.value)}
            placeholder="今天想问的问题…"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[15px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          <textarea
            value={myAnswer}
            onChange={(e) => setMyAnswer(e.target.value)}
            placeholder="你的答案（选填，可以之后再答）"
            rows={3}
            className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 border-none resize-none focus:outline-none leading-[1.85]"
          />
          {askErr && <div className="text-[11px] text-rose-warm/85 font-serif">{askErr}</div>}
          <button
            onClick={() => addQuestion()}
            disabled={!newQ.trim() || posting}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${qFlash.failed ? qFlash.failClass : ''}`}
          >
            {posting ? <Loader2 size={14} className="animate-spin inline" /> : qFlash.failed ? '没存上，再点一次' : '提问'}
          </button>
        </section>
      )}

      {questions.length === 0 ? (
        <EmptyState en="No Questions" zh="还没有问答，出一道题开始吧" />
      ) : (
        /* ══ 访谈正文 · 杂志问答页：Q 字标 + 悬挂缩进的答，组间 hairline ══ */
        <section className="frost-lite">
          <SectionLabel className="mb-1" right={<span className="text-[10px] text-brown-light/40 font-serif">{meName} × {roleName} · 最近 {questions.length} 问</span>}>The Interview</SectionLabel>

          <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
            {questions.map((q) => {
              const both = bothAnswered(q);
              return (
                <article key={q.id} className="py-5">
                  {/* 问题行：衬线大 Q 字标 + 斜体问句，悬挂对齐 */}
                  <div className="flex items-start gap-3">
                    <span className="font-display text-[1.55rem] leading-none text-accent/60 dark:text-accent/50 select-none mt-[1px] w-6 text-center shrink-0" aria-hidden>Q</span>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-serif italic text-[15.5px] text-brown leading-[1.7]">{q.question}</h3>
                      <div className="text-[9px] text-brown-light/35 tracking-[0.16em] uppercase font-display mt-1.5 flex items-center gap-1.5 flex-wrap">
                        <span>{q.asked_by === 'user' ? meName : (roles.find((r) => r.id === q.asked_by)?.name || '角色')} 提问 · {q.date}</span>
                        {both && (
                          <span className="inline-flex items-center gap-1 text-accent-dim dark:text-accent">
                            <Eye size={10} /> 双方已作答
                          </span>
                        )}
                      </div>
                    </div>
                    <TwoTapDelete onConfirm={() => deleteQ(q.id)} title="删除这条问答" armedTitle="再点一次，问和答一起删" />
                  </div>

                  {/* 答句 · 悬挂缩进跟在问句下，一问一答成组 */}
                  <div className="mt-3.5 pl-9 space-y-4">
                    {/* User的回答 */}
                    <div>
                      <div className="text-[10px] tracking-[0.16em] uppercase font-display text-rose-warm/80 mb-1">{meName}</div>
                      {q.answer_user ? (
                        <p className="font-serif text-[13px] text-brown/90 leading-[1.8] whitespace-pre-wrap">
                          {both ? q.answer_user : <span className="text-brown-light/45">已回答 ✓</span>}
                        </p>
                      ) : editingId === q.id ? (
                        <div className="space-y-2">
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            placeholder="写下你的答案…"
                            rows={2}
                            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-1.5 font-serif text-[13px] text-brown placeholder-brown-light/30 outline-none resize-none leading-[1.8] focus:border-accent/40 transition-colors"
                            autoFocus
                          />
                          {ansErr && <div className="text-[11px] text-rose-warm/85 font-serif">{ansErr}</div>}
                          <button
                            onClick={() => submitAnswer(q.id)}
                            disabled={answering}
                            className={`text-[12px] p-2 -m-1.5 hover:opacity-80 active:scale-95 transition disabled:opacity-40 ${ansFlash.failed ? 'text-rose-warm' : 'text-accent-dim dark:text-accent'}`}
                          >
                            {answering ? <Loader2 size={13} className="animate-spin" /> : ansFlash.failed ? '没存上，再点一次' : '提交答案'}
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => { setEditingId(q.id); setEditText(''); setAnsErr(''); }}
                          className="font-serif text-[12.5px] text-brown-light/40 italic hover:text-brown-light/70 transition-colors"
                        >
                          点击写下你的答案…
                        </button>
                      )}
                    </div>

                    {/* TA 的回答 —— 未双答前保持神秘 */}
                    <div>
                      <div className="text-[10px] tracking-[0.16em] uppercase font-display text-lavender mb-1">{roleName}</div>
                      {q.answer_companion ? (
                        both ? (
                          <p className="font-serif text-[13px] text-brown/90 leading-[1.8] whitespace-pre-wrap">{q.answer_companion}</p>
                        ) : (
                          <p className="font-serif text-[12.5px] text-brown-light/40 flex items-center gap-1.5">
                            <EyeOff size={12} /> 已回答，等你也答上就揭晓
                          </p>
                        )
                      ) : (
                        <p className="font-serif text-[12.5px] text-brown-light/35 italic">等 TA 回答…</p>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
