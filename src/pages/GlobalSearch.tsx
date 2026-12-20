import { findFeatures, setDiarySearchTarget, diarySearchVisible, readSearchGroup } from '../utils/featureSearch';
import { useRef, useState } from 'react';
import { bjDayKey } from '../utils/bjTime.ts';
import { Search, MessageCircle, Brain, BookOpen, Sparkles, Bookmark, Moon, HeartHandshake, HelpCircle, BookMarked, ListTodo, Music2, Loader2, X, ExternalLink } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { cacheSearchMessages, cacheGetMessagesAround } from '../utils/cache';
import { SubPageHeader } from '../components/SubPageHeader';
import { SearchField } from '../components/SearchField';
import { RolePickerModal } from '../components/RolePickerModal';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { semanticMemorySearch } from '../utils/memorySemanticSearch';

// 全局搜索：一个框搜遍 本地聊天记录 + 记忆库 + 日记 + 碎碎念 + 收藏（顺手带上 梦境/牵挂/问答/共读/待办/点歌）。
// 搜索本身零 LLM：本地记录直接过滤，云表 ilike 查询、各表带上限(20~50 条)绝不一次拉全库。
// 按角色过滤(默认当前角色，可切"全部")；结果分组显示(来源+日期+命中片段高亮)；点结果跳对应板块页。
// 二六四〇批：聊天组命中改为点开先「现场回看」（IDB近邻直读前后几条，命中高亮）——以前直接跳聊天页
// 贴底，几个月前的命中根本看不见；「去聊天页」按钮保留原跳转。其他组行为一字不变。
// 九三一批：聊天组改搜 IndexedDB 全量历史（内存 st.messages 只载最近一小页，以前老聊天全搜不到——
// 会话内搜索二〇三批就已走全量流式扫，这里对齐同一口径）；补上 问答/共读/待办/点歌 四组云表。
// doi加密手记特意**不进**全局搜索（页面有密码锁，搜索结果不能成为绕锁的侧门）；
// 人格空间带锁日记存 companion_memory，随"记忆库"组可见——与记忆中心的可见性同一口径，不在这里单独开侧门也不单独收紧。
// 八八三批：记忆库组可选接入「按意思找」（默认关=旧行为一字不变）——复用记忆中心八八〇批同一条语义线
// （/api/embed 免费bge-m3 + match_role_memory RPC + 0.40地板，零订阅额度零写入），语义命中按 id 去重后
// 缀在字面命中之后（追加封顶20条）带 ≈N%相近 徽标；语义线失败静默回退纯字面+一行小字，绝不卡搜索。

const ALL_ROLES = '__all__';

interface Hit {
  id: string;
  text: string;      // 命中片段(已截好)
  date: string;      // 显示日期
  who?: string;      // "全部角色"视图下标注这条属于谁
  sim?: number;      // 语义相似度(0~1)：仅「按意思找」找回来的记忆命中带，用来渲染 ≈N%相近 徽标
  go: () => void;
  // 二六四〇批：聊天命中带上原消息→点击先就地回看现场（前后几条），聊天页跳转挪进回看层。
  // 以前 go() 只是打开聊天页贴底——三个月前的命中根本看不见，搜到了等于没搜到。
  ctxMsg?: any;
}

interface GroupResult { key: string; label: string; icon: any; hits: Hit[] }

// 片段：围着第一处命中截前后各 ~56 字，长文不糊屏。
function snippetAround(text: string, q: string, span = 56): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  const i = t.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return t.slice(0, span * 2);
  const start = Math.max(0, i - span);
  const end = Math.min(t.length, i + q.length + span);
  return (start > 0 ? '…' : '') + t.slice(start, end) + (end < t.length ? '…' : '');
}

// 命中高亮：把片段里每处命中裹上茶金底色（不区分大小写）。
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const lq = q.toLowerCase();
  const parts: React.ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i <= text.length) {
    const j = lower.indexOf(lq, i);
    if (j < 0) { parts.push(text.slice(i)); break; }
    if (j > i) parts.push(text.slice(i, j));
    parts.push(<span key={k++} className="text-accent bg-accent/12 rounded-[3px] px-[1px]">{text.slice(j, j + q.length)}</span>);
    i = j + q.length;
  }
  return <>{parts}</>;
}

const fmtIso = (iso: string) => { const s = String(iso || ''); const t = Date.parse(s); return s.length > 10 && !isNaN(t) ? bjDayKey(t) : s.slice(0, 10); }; // 带时刻的ISO按北京日显示，纯日期串原样
const fmtTs = (ts: number) => bjDayKey(ts);

export function GlobalSearch() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [viewAi, setViewAi] = useState(currentAiId);
  const [showPick, setShowPick] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [failedGroups, setFailedGroups] = useState<string[]>([]);
  const searchSeq = useRef(0);
  const featureHits = findFeatures(query);
  const [searched, setSearched] = useState('');   // 已搜过的词(高亮/空态文案用)
  const [groups, setGroups] = useState<GroupResult[]>([]);
  // 八八三批·按意思找：默认关（默认行为=旧版纯字面一字不变），开关记住上次选择；与记忆中心开关各自独立。
  const [semOn, setSemOn] = useState(() => { try { return localStorage.getItem('xy-globalsearch-semantic-v1') === '1'; } catch { return false; } });
  const [semFail, setSemFail] = useState(false);
  // 二六四〇批·现场回看：点聊天命中先看前后几条（IDB近邻直读，零请求），看完再决定去不去聊天页。
  const [ctx, setCtx] = useState<{ center: any; msgs: any[]; go: () => void } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const role = roles.find((r) => r.id === viewAi);
  const roleName = (aiId: string) => roles.find((r) => r.id === aiId)?.name || (aiId === 'user' ? '我' : aiId);

  const openCtx = async (m: any, goFn: () => void) => {
    setCtx({ center: m, msgs: [], go: goFn });
    try {
      const around = await cacheGetMessagesAround<any>(m.timestamp, m.roomId ? { roomId: m.roomId } : { aiId: m.aiId || 'companion' }, 4);
      // 极端情况（IDB刚清过库）近邻可能连命中自己都找不回，至少把命中本条摆出来。
      setCtx((c) => (c && c.center.id === m.id ? { ...c, msgs: around.length ? around : [m] } : c));
    } catch {
      setCtx((c) => (c && c.center.id === m.id ? { ...c, msgs: [m] } : c));
    }
  };

  const retryCache = useRef<{ key: string; results: Awaited<ReturnType<typeof readSearchGroup>>[]; semantic: ReturnType<typeof semanticMemorySearch> | null } | null>(null);

  const changeQuery = (value: string) => {
    setQuery(value);
    if (!value.trim()) {
      ++searchSeq.current; retryCache.current = null;
      setBusy(false); setGroups([]); setFailedGroups([]); setSearched(''); setSemFail(false);
    }
  };

  const runSearch = async (aiOverride?: string, semOverride?: boolean, retryFailed = false) => {
    const q = query.trim();
    const seq = ++searchSeq.current;
    if (!q) { setBusy(false); setGroups([]); setFailedGroups([]); setSearched(''); return; }
    const vAi = aiOverride ?? viewAi;
    const sem = semOverride ?? semOn;
    const cacheKey = JSON.stringify([q, vAi, sem]);
    const cached = retryFailed && retryCache.current?.key === cacheKey ? retryCache.current : null;
    setBusy(true);
    setFailedGroups([]);
    if (!cached) setGroups([]);
    try {
    setSearched(q);
    setSemFail(false);
    const aiF = vAi === ALL_ROLES ? null : vAi;
    const app = useAppStore.getState();
    const st = useChatStore.getState();
    const lq = q.toLowerCase();
    // 八八三批：语义线与下面的字面查询并行跑；失败/太短返回 null 时只回退，绝不拖垮字面结果。
    const semanticPromise = cached ? cached.semantic : sem
      ? semanticMemorySearch(aiF ? [aiF] : [...new Set([currentAiId, ...roles.map((r) => r.id)])].filter(Boolean), q)
      : null;

    // ① 聊天记录（零请求零LLM；群聊消息也搜，点了跳进那个群）。
    // 九三一批：改走 IndexedDB 全量历史流式扫（cacheSearchMessages，二〇三批基建）——
    // 内存 st.messages 只载最近一小页，以前只过滤它=翻不出老聊天。unscoped 扫描后按角色
    // 后过滤（保留旧口径：单聊+TA在群里的发言都算TA的记录）；按角色看时命中不足再补扫一页，
    // 最多两页有界防长史扫死；IDB 读不了时退回内存态老路兜底。
    const roleHit = (m: any) => !aiF || (m.aiId || 'companion') === aiF;
    let chatRaw: any[];
    try {
      const first = await cacheSearchMessages<any>(q, {}, { limit: 200 });
      chatRaw = first.hits;
      if (!first.done && first.nextBeforeTs != null && chatRaw.filter(roleHit).length < 50) {
        const second = await cacheSearchMessages<any>(q, {}, { limit: 200, beforeTs: first.nextBeforeTs });
        chatRaw = chatRaw.concat(second.hits);
      }
    } catch {
      chatRaw = st.messages.filter((m) => m.content && m.content.toLowerCase().includes(lq));
    }
    const chatHits: Hit[] = chatRaw
      .filter((m) => m.content && roleHit(m))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 50)
      .map((m) => ({
        id: `chat-${m.id}`,
        text: snippetAround(m.content, q),
        date: fmtTs(m.timestamp),
        who: m.role === 'user' ? (app.userProfile?.name || '我') : roleName(m.aiId || 'companion'),
        ctxMsg: m,
        go: () => {
          if (m.roomId) app.setCurrentRoom(m.roomId);
          else { app.setCurrentRoom(null); app.setCurrentAiId(m.aiId || 'companion'); }
          app.setPage('chat');
        },
      }));

    // ② 收藏（本地 store 直接过滤）
    const collHits: Hit[] = (app.collectedMsgs || [])
      .filter((c) => c.content.toLowerCase().includes(lq) && (!aiF || c.aiId === aiF))
      .slice(0, 30)
      .map((c) => ({
        id: `coll-${c.id}`,
        text: snippetAround(c.content, q),
        date: fmtTs(c.timestamp),
        who: c.name || roleName(c.aiId),
        go: () => app.setPage('collections'),
      }));

    // ③~⑦ 云表 ilike（各表带上限，别一次拉全库）
    const withAi = (qq: any) => (aiF ? qq.eq('ai_id', aiF) : qq);
    const like = `%${q}%`;
    // .or() 语法里逗号/括号是分隔符，塞进去会碎——只对日记标题+正文这一处用，先把这几个字符换成空格。
    const safeOr = q.replace(/[,()]/g, ' ').trim();
    const errors: string[] = [];
    const labels = ['记忆', '日记', '碎碎念', '梦境', '牵挂', '问答', '读书笔记', '书目', '待办', '点歌'];
    const [memRes, diaryRes, mumRes, dreamRes, concernRes, qaRes, noteRes, bookRes, todoRes, songRes] = await Promise.all([
      withAi(supabase.from('companion_memory').select('id, ai_id, category, content, created_at').eq('archived', false).ilike('content', like)).order('created_at', { ascending: false }).limit(30),
      safeOr
        ? withAi(supabase.from('diary_entries').select('id, ai_id, title, content, is_locked, created_at').or('is_locked.is.null,is_locked.eq.false').or(`title.ilike.%${safeOr}%,content.ilike.%${safeOr}%`)).order('created_at', { ascending: false }).limit(20)
        : Promise.resolve({ data: [] as any[] }),
      withAi(supabase.from('mumble_entries').select('id, ai_id, content, created_at').ilike('content', like)).order('created_at', { ascending: false }).limit(20),
      withAi(supabase.from('dream_records').select('id, ai_id, content, created_at').ilike('content', like)).order('created_at', { ascending: false }).limit(20),
      withAi(supabase.from('concerns').select('id, ai_id, content, created_at').ilike('content', like)).order('created_at', { ascending: false }).limit(20),
      // 九三一批·补四组：问答(问题+两侧回答)、共读(读书笔记+书目)、待办、点歌
      safeOr
        ? withAi(supabase.from('daily_qa').select('id, ai_id, question, answer_companion, answer_user, created_at').or(`question.ilike.%${safeOr}%,answer_companion.ilike.%${safeOr}%,answer_user.ilike.%${safeOr}%`)).order('created_at', { ascending: false }).limit(20)
        : Promise.resolve({ data: [] as any[] }),
      withAi(supabase.from('reading_notes').select('id, ai_id, content, page_ref, created_at').ilike('content', like)).order('created_at', { ascending: false }).limit(20),
      safeOr
        ? withAi(supabase.from('shared_reading').select('id, ai_id, book_title, author, created_at').or(`book_title.ilike.%${safeOr}%,author.ilike.%${safeOr}%`)).order('created_at', { ascending: false }).limit(10)
        : Promise.resolve({ data: [] as any[] }),
      withAi(supabase.from('todo_items').select('id, ai_id, text, created_at').ilike('text', like)).order('created_at', { ascending: false }).limit(20),
      safeOr
        ? withAi(supabase.from('song_requests').select('id, ai_id, title, artist, note, created_at').or(`title.ilike.%${safeOr}%,artist.ilike.%${safeOr}%,note.ilike.%${safeOr}%`)).order('created_at', { ascending: false }).limit(20)
        : Promise.resolve({ data: [] as any[] }),
    ].map(async (request, index) => {
      const previous = cached?.results[index];
      const result = previous && !previous.error ? previous : await readSearchGroup(request);
      if (result.error) errors.push(labels[index]);
      return result;
    }));
    if (seq !== searchSeq.current) return;
    retryCache.current = { key: cacheKey, results: [memRes, diaryRes, mumRes, dreamRes, concernRes, qaRes, noteRes, bookRes, todoRes, songRes], semantic: semanticPromise };
    setFailedGroups(errors);

    const memHits: Hit[] = ((memRes as any).data || []).map((m: any) => ({
      id: `mem-${m.id}`, text: snippetAround(m.content || '', q), date: fmtIso(m.created_at), who: aiF ? undefined : roleName(m.ai_id),
      go: () => app.setPage('memory'),
    }));
    // 八八三批：语义命中按 id 去重后缀接在字面命中之后（字面在前=用户就是打的这几个字），追加封顶20条防糊屏。
    if (semanticPromise) {
      const semRows = await semanticPromise;
      if (seq !== searchSeq.current) return;
      if (semRows === null) setSemFail(true);
      else {
        const seen = new Set(((memRes as any).data || []).map((m: any) => Number(m.id)));
        for (const r of semRows.filter((x) => !x.archived && !seen.has(x.id)).slice(0, 20)) {
          memHits.push({
            id: `mem-${r.id}`, text: snippetAround(r.content || '', q), date: fmtIso(r.created_at),
            who: aiF ? undefined : roleName(r.ai_id), sim: r.similarity, go: () => app.setPage('memory'),
          });
        }
      }
    }
    const diaryHits: Hit[] = ((diaryRes as any).data || []).filter(diarySearchVisible).map((d: any) => ({
      id: `diary-${d.id}`, text: snippetAround([d.title, d.content].filter(Boolean).join('：'), q), date: fmtIso(d.created_at), who: aiF ? undefined : roleName(d.ai_id),
      go: () => { setDiarySearchTarget(d.ai_id, Number(d.id)); app.setPageRoleView('diary', d.ai_id); app.setPage('diary'); },
    }));
    const mumHits: Hit[] = ((mumRes as any).data || []).map((m: any) => ({
      id: `mum-${m.id}`, text: snippetAround(m.content || '', q), date: fmtIso(m.created_at), who: aiF ? undefined : roleName(m.ai_id),
      go: () => app.setPage('mumble'),
    }));
    const dreamHits: Hit[] = ((dreamRes as any).data || []).map((d: any) => ({
      id: `dream-${d.id}`, text: snippetAround(d.content || '', q), date: fmtIso(d.created_at), who: aiF ? undefined : roleName(d.ai_id),
      go: () => app.setPage('dream'),
    }));
    const concernHits: Hit[] = ((concernRes as any).data || []).map((c: any) => ({
      id: `concern-${c.id}`, text: snippetAround(c.content || '', q), date: fmtIso(c.created_at), who: aiF ? undefined : roleName(c.ai_id),
      go: () => app.setPage('concerns'),
    }));
    // 九三一批·四个新组的命中映射
    const qaHits: Hit[] = ((qaRes as any).data || []).map((r: any) => ({
      id: `qa-${r.id}`,
      text: snippetAround(['问：' + (r.question || ''), r.answer_companion ? '答：' + r.answer_companion : '', r.answer_user ? '答：' + r.answer_user : ''].filter(Boolean).join(' '), q),
      date: fmtIso(r.created_at), who: aiF ? undefined : roleName(r.ai_id),
      go: () => app.setPage('qa'),
    }));
    const readHits: Hit[] = [
      ...((noteRes as any).data || []).map((n: any) => ({
        id: `rnote-${n.id}`, text: snippetAround(n.content || '', q), date: fmtIso(n.created_at), who: aiF ? undefined : roleName(n.ai_id),
        go: () => app.setPage('read'),
      })),
      ...((bookRes as any).data || []).map((b: any) => ({
        id: `rbook-${b.id}`, text: snippetAround([b.book_title, b.author].filter(Boolean).join('·'), q), date: fmtIso(b.created_at), who: aiF ? undefined : roleName(b.ai_id),
        go: () => app.setPage('read'),
      })),
    ];
    const todoHits: Hit[] = ((todoRes as any).data || []).map((t: any) => ({
      id: `todo-${t.id}`, text: snippetAround(t.text || '', q), date: fmtIso(t.created_at), who: aiF ? undefined : roleName(t.ai_id),
      go: () => app.setPage('todo'),
    }));
    const songHits: Hit[] = ((songRes as any).data || []).map((s: any) => ({
      id: `song-${s.id}`, text: snippetAround([s.title, s.artist, s.note].filter(Boolean).join('·'), q), date: fmtIso(s.created_at), who: aiF ? undefined : roleName(s.ai_id),
      go: () => app.setPage('music'),
    }));

    if (seq !== searchSeq.current) return;
    setGroups([
      { key: 'chat', label: '聊天记录', icon: MessageCircle, hits: chatHits },
      { key: 'memory', label: '记忆库', icon: Brain, hits: memHits },
      { key: 'diary', label: '日记', icon: BookOpen, hits: diaryHits },
      { key: 'mumble', label: '碎碎念', icon: Sparkles, hits: mumHits },
      { key: 'collections', label: '收藏', icon: Bookmark, hits: collHits },
      { key: 'dream', label: '梦境', icon: Moon, hits: dreamHits },
      { key: 'concerns', label: '牵挂', icon: HeartHandshake, hits: concernHits },
      { key: 'qa', label: '问答', icon: HelpCircle, hits: qaHits },
      { key: 'reading', label: '共读', icon: BookMarked, hits: readHits },
      { key: 'todo', label: '待办', icon: ListTodo, hits: todoHits },
      { key: 'music', label: '点歌', icon: Music2, hits: songHits },
    ]);
    } catch { if (seq === searchSeq.current) setFailedGroups(['部分记录']); }
    finally { if (seq === searchSeq.current) setBusy(false); }
  };

  const total = groups.reduce((acc, g) => acc + g.hits.length, 0);

  return (
    <div className="h-full overflow-y-auto p-5 space-y-4 geo-pattern">
      <SubPageHeader title="全局搜索" icon={<Search size={20} className="text-accent" />} />

      {/* 搜索框：回车或点放大镜开搜（不边打边查，省流量省请求） */}
      <div className="flex items-center gap-2">
        <SearchField
          ref={inputRef}
          value={query}
          onChange={(e) => changeQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) runSearch(); }}
          placeholder="搜聊天(全史)、记忆、日记、问答、共读…"
          onClear={() => { changeQuery(''); inputRef.current?.focus(); }}
          className="flex-1"
          trailing={(
            /* 八八三批：记忆库组「按意思找」开关——和记忆中心同款语义线，默认关、记住选择；切换后有搜过的词就顺手重搜 */
            <button
              onClick={() => {
                const next = !semOn;
                setSemOn(next);
                try { localStorage.setItem('xy-globalsearch-semantic-v1', next ? '1' : '0'); } catch { /* 隐私模式下记不住，不影响本次 */ }
                if (searched) void runSearch(undefined, next);
              }}
              title="开启后，记忆库组除字面匹配外还会按语义找相近记忆（免费向量线，不花订阅额度）"
              className={`text-[10px] px-2 py-1 rounded-full border transition-colors shrink-0 whitespace-nowrap ${semOn ? 'bg-accent/15 border-accent/40 text-accent' : 'border-cream-dark/30 dark:border-accent/12 text-brown-light/45'}`}
            >按意思找</button>
          )}
        />
        <button
          onClick={() => runSearch()}
          disabled={!query.trim() || busy}
          className="min-h-10 px-4 py-2.5 rounded-full bg-accent text-white text-[13px] shadow-sm disabled:opacity-40 active:scale-95 transition-all shrink-0"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : '搜'}
        </button>
      </div>
      {semFail && searched && !busy && (
        <div className="text-[10px] text-brown-light/40 px-1 -mt-2">按意思找暂时连不上，这次只按字面显示了记忆结果。</div>
      )}

      {featureHits.length > 0 && <section aria-label="找功能" className="rounded-2xl border border-accent/15 p-3 space-y-2">
        <p className="text-[11px] text-brown-light">找功能</p>
        <div className="flex flex-wrap gap-2">{featureHits.map((f) => <button key={f.id} onClick={() => useAppStore.getState().setPage(f.id)} className="rounded-full bg-accent/10 text-accent px-3 py-2 text-[12px]">{f.label}</button>)}</div>
      </section>}
      {failedGroups.length > 0 && !busy && <div role="status" className="rounded-xl border border-accent/20 p-3 text-[12px] text-brown-light">
        {failedGroups.join('、')}暂时没有读到服务器结果，已读到的结果仍保留。
        <button onClick={() => runSearch(undefined, undefined, true)} className="ml-2 underline text-accent">只重试失败分组</button>
      </div>}
      {/* 角色过滤：默认当前角色，可切"全部"。切换后有搜过的词就顺手重搜一次。 */}
      <button
        onClick={() => setShowPick(true)}
        className="flex items-center gap-2 px-3.5 py-2 rounded-full glass-v4 text-[12px] text-brown dark:text-[#f2ead9] active:scale-[0.98] transition"
      >
        <span className="v4-faint text-[10px]">搜</span>
        {viewAi === ALL_ROLES
          ? <RoleAvatar group color="#c8a470" size={18} />
          : <RoleAvatar name={role?.name} color={role?.color} avatar={role?.avatar} size={18} />}
        <span className="font-medium">{viewAi === ALL_ROLES ? '全部角色' : (role?.name || '当前角色')}</span>
        <span className="v4-faint">的记录 ⌄</span>
      </button>
      <RolePickerModal
        open={showPick}
        onClose={() => setShowPick(false)}
        title="搜哪个角色的记录"
        options={[{ id: ALL_ROLES, name: '全部角色', color: '#c8a470', group: true }, ...roles]}
        value={viewAi}
        onSelect={(id) => { setViewAi(id); if (searched) setTimeout(() => runSearch(id), 0); }}
      />

      {/* 结果 */}
      {busy && total === 0 && <div className="text-center text-[12px] text-brown-light/35 py-10">正在翻箱倒柜…</div>}

      {!busy && searched && total === 0 && failedGroups.length === 0 && (
        <div className="text-center text-[12px] text-brown-light/40 py-12 leading-relaxed">
          没有找到「{searched}」。<br />换个词试试？
        </div>
      )}

      {!searched && !busy && (
        <div className="text-center text-[12px] text-brown-light/35 py-12 leading-relaxed">
          输入一个词，一次搜遍你们的聊天全史、记忆、日记、碎碎念、收藏、梦境、牵挂、问答、共读、待办和点歌。<br />
          <span className="text-[10px] text-brown-light/30">搜索全在本地和数据库里完成，不花一分钱。</span>
        </div>
      )}

      {total > 0 && (
        <div className="space-y-5">
          <div className="text-[10px] text-brown-light/40 px-0.5">共找到 {total} 条{groups.some((g) => g.hits.length >= 20) ? '（多的组只显示最近一批）' : ''}</div>
          {groups.filter((g) => g.hits.length > 0).map((g) => (
            <div key={g.key}>
              {/* 组头：编辑感细线 */}
              <div className="flex items-center gap-2.5 mb-2.5 px-0.5">
                <g.icon size={12} className="text-brown-light/50 shrink-0" />
                <span className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.22em] uppercase font-display whitespace-nowrap">{g.label}</span>
                <span className="text-[9px] text-brown-light/35 font-mono">{g.hits.length}</span>
                <span className="flex-1 h-px bg-gradient-to-r from-brown-light/40 dark:from-brown-light/25 to-transparent" />
              </div>
              <div className="space-y-2">
                {g.hits.map((h) => (
                  <button
                    key={h.id}
                    onClick={h.ctxMsg ? () => openCtx(h.ctxMsg, h.go) : h.go}
                    className="w-full text-left rounded-2xl border border-cream-dark/25 dark:border-accent/10 bg-white/55 dark:bg-[#1c1a17]/45 backdrop-blur-sm px-3.5 py-2.5 active:opacity-75 transition-opacity"
                  >
                    <p className="font-serif text-[12.5px] text-brown/85 leading-[1.7]"><Highlight text={h.text} q={searched} /></p>
                    <div className="flex items-center gap-2 mt-1">
                      {h.sim != null && <span className="text-[9px] px-1.5 py-px rounded-full bg-accent/10 text-accent/80 whitespace-nowrap">≈{Math.round(h.sim * 100)}%相近</span>}
                      {h.who && <span className="text-[9.5px] text-brown-light/45">{h.who}</span>}
                      <span className="text-[9px] text-brown-light/30 font-mono">{h.date}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 二六四〇批·现场回看层：聊天命中点开先看前后几条（IDB近邻直读，与会话内搜索二〇三批同一条 around 基建），
          确认是要找的那段再「去聊天页」。遵守全局弹窗规矩：modal-sheet/modal-line，不用原生弹窗。 */}
      {ctx && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center pgy-overlay" onClick={() => setCtx(null)}>
          <div className="absolute inset-0" />
          <div
            className="relative w-full max-w-sm mx-5 mt-[8vh] modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl border modal-line flex flex-col max-h-[76vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 p-3 pb-2 border-b border-accent/10">
              <MessageCircle size={13} className="text-brown-light/45 shrink-0" />
              <span className="text-[11px] text-brown-light/60 truncate">
                {new Date(ctx.center.timestamp).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 前后的现场
              </span>
              <button
                onClick={() => { const go = ctx.go; setCtx(null); go(); }}
                className="ml-auto flex items-center gap-1 text-[10.5px] text-accent px-2 py-1 rounded-full bg-accent/10 shrink-0"
              ><ExternalLink size={10} />去聊天页</button>
              <button onClick={() => setCtx(null)} className="-my-1 -mr-1 min-w-8 min-h-8 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭现场回看"><X size={16} /></button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 space-y-2">
              {ctx.msgs.length === 0 && <div className="text-[11px] text-brown-light/40 text-center py-6">正在取现场…</div>}
              {ctx.msgs.map((m: any) => (
                <div key={m.id} className={`rounded-xl border px-3 py-2 ${m.id === ctx.center.id ? 'border-accent/40 bg-accent/8' : 'border-cream-dark/30 dark:border-accent/10 bg-cream-dark/10 dark:bg-white/[0.04]'}`}>
                  <div className="text-[9px] text-brown-light/40 mb-0.5">
                    {m.role === 'user' ? (useAppStore.getState().userProfile?.name || '我') : roleName(m.aiId || 'companion')}
                    {' · '}
                    {new Date(m.timestamp).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div className="text-[12px] text-brown dark:text-[#f2ead9] whitespace-pre-wrap break-words leading-relaxed">
                    {m.id === ctx.center.id
                      ? <Highlight text={String(m.content || '').slice(0, 2000)} q={searched} />
                      : String(m.content || '').slice(0, 2000)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
