import { useState, useEffect, useRef } from 'react';
import { PenLine, Plus, Eye, EyeOff, Trash2, Loader2, RefreshCw, ArrowLeft } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { boardMemory } from '../utils/memoryService';
import { useAppStore } from '../stores/appStore';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { ModuleSummary } from '../components/ModuleSummary';
import { useSaveFlash } from '../utils/useSaveFlash';

interface Poem {
  id: number;
  ai_id?: string | null;
  theme: string;
  poem_companion: string | null;
  poem_user: string | null;
  revealed: boolean;
  created_at: string;
}

export function PoemPage() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const { aiFilter, viewAiId } = useRoleView('poem');
  const [poems, setPoems] = useState<Poem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [theme, setTheme] = useState('');
  const [myPoem, setMyPoem] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const poemFlash = useSaveFlash(); // 八九五批：保存失败可见化
  const effAiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId;
  const [poemErr, setPoemErr] = useState('');
  const [editErr, setEditErr] = useState('');
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(viewAiId);
  keyRef.current = viewAiId;

  const load = async () => {
    const key = viewAiId;
    let q = supabase.from('blind_poems').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q.order('created_at', { ascending: false });
    if (keyRef.current !== key) return;
    if (data) setPoems(data);
    setLoading(false);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    window.dispatchEvent(new Event('viz-refresh'));
    setTimeout(() => setRefreshing(false), 350);
  };

  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
    } else {
      // 九三三批·换角色串台修：本页没做本地缓存，切角色先清屏进加载态，不再挂着上一位的诗
      setPoems([]);
      setLoading(true);
    }
    load();
  }, [viewAiId]);

  const createPoem = async () => {
    if (!theme.trim()) return;
    setPoemErr('');
    const { data: ins, error } = await supabase.from('blind_poems').insert({
      theme: theme.trim(),
      poem_user: myPoem.trim() || null,
      ai_id: aiFilter || currentAiId,
    }).select('id').single();
    // 二九六批·失败保留你写的主题/诗别清空；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setPoemErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); poemFlash.flashFail(); return; }
    // 二七四批·断链A1修：写首诗顺手记一条记忆,聊天里TA就知道你们那首诗(零token/幂等,同其它板块)
    boardMemory(aiFilter || currentAiId, 'blind_poems', (ins as any)?.id, { theme: theme.trim(), content: myPoem.trim() });
    setTheme('');
    setMyPoem('');
    setShowNew(false);
    await load();
  };

  const submitMyPoem = async (id: number) => {
    if (!editText.trim()) return;
    setEditErr('');
    // 九三三批·修静默失败：以前不看 error，网络一抖你的诗凭空没了还关了编辑框。现在失败保留原文并说原因。
    const { error } = await supabase.from('blind_poems').update({ poem_user: editText.trim() }).eq('id', id);
    if (error) { setEditErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); poemFlash.flashFail(); return; }
    setEditingId(null);
    setEditText('');
    await load();
  };

  const reveal = async (id: number) => {
    await supabase.from('blind_poems').update({ revealed: true }).eq('id', id);
    await load();
  };

  const deletePoem = async (id: number) => {
    await supabase.from('blind_poems').delete().eq('id', id);
    await load();
  };

  const canReveal = (p: Poem) => p.poem_companion && p.poem_user && !p.revealed;

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="animate-spin text-lavender" size={24} />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      {/* 一三七批·C7编辑感刊头（照 redesign-playbook：kicker/衬线hero/唯一金焦点=待揭晓数；动作行独立在上） */}
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => useAppStore.getState().goBack()} className="p-1.5 -ml-1 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all shrink-0" title="返回">
          <ArrowLeft size={18} />
        </button>
        <div className="flex items-center gap-1.5">
          <RoleViewPicker pageKey="poem" />
          <GenerateOnceButton moduleKey="poem" aiId={effAiId} onDone={handleRefresh} title="让 TA 写一首" />
          <button onClick={handleRefresh} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all">
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => setShowNew(!showNew)} title="手动添加" className="p-2 rounded-xl bg-white shadow-sm text-brown-light/40 active:scale-95 hover:text-accent transition-all">
            <Plus size={16} />
          </button>
        </div>
      </div>
      <div className="flex items-end justify-between pt-0.5">
        <div className="min-w-0">
          <div className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.28em] uppercase font-display">Blind Verses</div>
          <h1 className="font-display text-[2rem] hero-title tracking-[0.04em] leading-none mt-1.5 flex items-center gap-2.5">
            <PenLine size={20} className="text-brown-light/45" strokeWidth={1.3} />
            双盲诗
          </h1>
          <p className="font-serif text-[11px] text-brown-light/45 mt-1.5 truncate">同一个主题，各写一首，写完揭晓</p>
        </div>
        <div className="text-right shrink-0 pl-3">
          <div className="font-display text-[2.1rem] v4-gold leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{poems.filter((p) => !p.revealed).length}</div>
          <div className="text-[9px] text-brown-light/40 tracking-[0.22em] uppercase mt-1">unrevealed</div>
        </div>
      </div>

      <ModuleSummary
        module="poem"
        moduleName="双盲诗"
        aiId={effAiId}
        generatePrompt={`[指令-生成摘要]读取 blind_poems(ai_id='${effAiId}') 的主题、双方诗文、revealed 状态。150字内概括双盲诗的主题气质、揭晓进度和最近作品。stats统计已揭晓/待揭晓/创作中数量。latest_items列出最近5个主题。UPSERT到module_summaries(ai_id='${effAiId}', module='poem')。`}
      />

      {showNew && (
        <div className="bg-white rounded-2xl p-4 shadow-sm space-y-3">
          <input
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            placeholder="今天的主题是..."
            className="w-full px-3 py-2 rounded-xl bg-cream/50 text-sm text-brown outline-none"
          />
          <textarea
            value={myPoem}
            onChange={(e) => setMyPoem(e.target.value)}
            placeholder="你的诗（选填，可以之后再写）"
            rows={4}
            className="w-full px-3 py-2 rounded-xl bg-cream/50 text-sm text-brown outline-none resize-none"
          />
          {poemErr && <div className="text-[11px] text-rose-warm/85 font-serif">{poemErr}</div>}
          <button
            onClick={createPoem}
            disabled={!theme.trim()}
            className={`w-full py-2.5 bg-lavender text-white rounded-xl text-sm font-medium disabled:opacity-50 ${poemFlash.failed ? poemFlash.failClass : ''}`}
          >
            {poemFlash.failed ? '没存上，再点一次' : '开始'}
          </button>
        </div>
      )}

      {poems.length === 0 ? (
        <div className="text-center py-8 text-brown-light/40 text-sm">
          还没有双盲诗
        </div>
      ) : (
        <div className="space-y-3">
          {poems.map((poem) => (
            <div key={poem.id} className="bg-white rounded-2xl p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-sm font-medium text-brown">主题：{poem.theme}</div>
                  <div className="text-[10px] text-brown-light/40 mt-0.5">
                    {new Date(poem.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                  </div>
                </div>
                <button
                  onClick={() => deletePoem(poem.id)}
                  className="p-1.5 rounded-lg text-brown-light/30 hover:text-rose-warm transition-colors"
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* User的诗 */}
                <div className="space-y-1">
                  <div className="text-[10px] font-medium text-brown-light/50">User</div>
                  {poem.poem_user ? (
                    <div className="bg-cream/50 rounded-xl p-3 text-xs text-brown whitespace-pre-wrap min-h-[60px]">
                      {poem.revealed || !poem.poem_companion ? poem.poem_user : '已写好 ✓'}
                    </div>
                  ) : editingId === poem.id ? (
                    <div className="space-y-2">
                      <textarea
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        placeholder="写你的诗..."
                        rows={3}
                        className="w-full px-3 py-2 rounded-xl bg-cream/50 text-xs text-brown outline-none resize-none"
                      />
                      {editErr && <div className="text-[11px] text-rose-warm/85 font-serif">{editErr}</div>}
                      <button
                        onClick={() => submitMyPoem(poem.id)}
                        className={`w-full py-1.5 text-white rounded-lg text-xs ${poemFlash.failed ? 'bg-rose-warm' : 'bg-lavender'}`}
                      >
                        {poemFlash.failed ? '没存上，再点一次' : '提交'}
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => { setEditingId(poem.id); setEditText(''); setEditErr(''); }}
                      className="w-full bg-cream/50 rounded-xl p-3 text-xs text-brown-light/40 min-h-[60px] flex items-center justify-center hover:bg-cream transition-colors"
                    >
                      点击写诗
                    </button>
                  )}
                </div>

                {/* name的诗 */}
                <div className="space-y-1">
                  <div className="text-[10px] font-medium text-brown-light/50">{roles.find((role) => role.id === (poem.ai_id || 'companion'))?.name || '角色'}</div>
                  <div className="bg-cream/50 rounded-xl p-3 text-xs text-brown whitespace-pre-wrap min-h-[60px]">
                    {poem.poem_companion ? (
                      poem.revealed ? poem.poem_companion : (
                        <span className="text-brown-light/40 flex items-center gap-1">
                          <EyeOff size={12} /> 已写好，等揭晓
                        </span>
                      )
                    ) : (
                      <span className="text-brown-light/40">等 TA 写...</span>
                    )}
                  </div>
                </div>
              </div>

              {canReveal(poem) && (
                <button
                  onClick={() => reveal(poem.id)}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-lavender/10 text-lavender rounded-xl text-sm font-medium hover:bg-lavender/20 transition-colors"
                >
                  <Eye size={16} />
                  揭晓
                </button>
              )}

              {poem.revealed && (
                <div className="text-center text-[10px] text-lavender/60">已揭晓</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
