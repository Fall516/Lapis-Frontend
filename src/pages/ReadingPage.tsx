import { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Loader2, BookOpen, RefreshCw, Upload, BookMarked, Plus, X, PenLine } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { SectionLabel } from '../components/SectionLabel';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { boardMemory } from '../utils/memoryService';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { EditorialHeader } from '../components/EditorialHeader';
import { ModuleSummary } from '../components/ModuleSummary';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { useAppStore } from '../stores/appStore';
import { BookReader } from '../components/BookReader';
import { parseBookFile } from '../utils/bookParser';
import { saveBook, deleteBook as deleteBookContent, listBookKeys } from '../utils/bookStore';
import { useSaveFlash } from '../utils/useSaveFlash';

interface Book {
  id: number;
  book_title: string;
  author: string;
  current_page: number;
  total_pages: number;
  status: string;
  notes: string;
  added_by: string;
  created_at: string;
}

interface Note {
  id: number;
  book_id: number;
  content: string;
  page_ref: number | null;
  author: string;
  created_at: string;
}

export function ReadingPage() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const userProfile = useAppStore((s) => s.userProfile);
  const { aiFilter, viewAiId, roles } = useRoleView('reading');
  const cacheKey = `reading-data-${viewAiId}`;
  const cachedBooks = useRef(getCache<Book[]>(cacheKey));
  const firstLoad = useRef(true);
  const bookFlash = useSaveFlash(); // 八九五批：保存失败可见化（加书/记笔记各一枚）
  const noteFlash = useSaveFlash();
  const [books, setBooks] = useState<Book[]>(() => cachedBooks.current ?? []);
  const [loading, setLoading] = useState(!cachedBooks.current);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [expandedBook, setExpandedBook] = useState<number | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newPages, setNewPages] = useState('');
  const [noteText, setNoteText] = useState('');
  const [notePageRef, setNotePageRef] = useState('');
  const [addingBook, setAddingBook] = useState(false); // 九九三批：异步写库加载态
  const [addingNote, setAddingNote] = useState(false);
  // 共读·真书：本机已导入正文的书(book-<id> 集合)、导入中状态、正在阅读的书、导入报错
  const [bookKeys, setBookKeys] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [importErr, setImportErr] = useState('');
  const [reader, setReader] = useState<{ key: string; rowId: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [bookErr, setBookErr] = useState('');
  const [noteErr, setNoteErr] = useState('');
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;

  useEffect(() => { listBookKeys().then(setBookKeys); }, []);

  const handleImport = async (file: File) => {
    setImporting(true); setImportErr('');
    try {
      const { book, format } = await parseBookFile(file);
      // 先建 shared_reading 行拿到 id，再把正文存进本机 IndexedDB(key=book-<id>)
      const { data, error } = await supabase.from('shared_reading').insert({
        book_title: book.title.slice(0, 120),
        author: (book.author || '').slice(0, 80),
        total_pages: book.chapters.length,
        added_by: 'user',
        ai_id: aiFilter || currentAiId,
      }).select('id').single();
      if (error || !data) throw new Error('保存书目失败');
      boardMemory(aiFilter || currentAiId, 'shared_reading', data.id, { book_title: book.title.slice(0, 120), note: book.author || '' });
      const key = `book-${data.id}`;
      await saveBook({ key, title: book.title, author: book.author, format, chapters: book.chapters, importedAt: Date.now() });
      setBookKeys((s) => new Set(s).add(key));
      await loadBooks();
      setReader({ key, rowId: data.id }); // 导入后直接打开
    } catch (e) {
      setImportErr(e instanceof Error ? e.message : '导入失败，请换个文件试试');
      setTimeout(() => setImportErr(''), 4000);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const loadBooks = async () => {
    const key = cacheKey;
    let q = supabase.from('shared_reading').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q.order('created_at', { ascending: false });
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setBooks(data);
    }
    if (keyRef.current === key) setLoading(false);
  };

  const loadNotes = async (bookId: number) => {
    let q = supabase.from('reading_notes').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q
      .eq('book_id', bookId)
      .order('created_at', { ascending: false });
    if (data) setNotes(data);
  };

  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      if (cachedBooks.current) return;
    } else {
      // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，收起摊开的书，不再挂着上一位的等网络
      const cached = getCache<Book[]>(cacheKey);
      setBooks(cached ?? []);
      setLoading(cached === null);
      setExpandedBook(null);
      setNotes([]);
    }
    loadBooks();
  }, [viewAiId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadBooks();
    setRefreshing(false);
  };

  useEffect(() => {
    if (expandedBook) loadNotes(expandedBook);
  }, [expandedBook]);

  const addBook = async () => {
    if (!newTitle.trim() || addingBook) return;
    setBookErr('');
    setAddingBook(true); // 九九三批：写库期间按钮转圈+防双击
    try {
      const { data: ins, error } = await supabase.from('shared_reading').insert({
        book_title: newTitle.trim(),
        author: newAuthor.trim(),
        total_pages: parseInt(newPages) || 0,
        added_by: 'user',
        ai_id: aiFilter || currentAiId,
      }).select('id');
      // 二九六批·失败保留你填的书名/作者不清空；八九五批·失败亮出来；九三三批·补一行原因
      if (error) { setBookErr(`没存上：${error.message || '网络或云端出错'}。你填的还在，稍后再点一次`); bookFlash.flashFail(); return; }
      boardMemory(aiFilter || currentAiId, 'shared_reading', (ins as any)?.[0]?.id, { book_title: newTitle.trim(), note: newAuthor.trim() });
      setNewTitle('');
      setNewAuthor('');
      setNewPages('');
      setShowAdd(false);
      await loadBooks();
    } finally { setAddingBook(false); }
  };

  const updateProgress = async (book: Book, page: number) => {
    const status = page >= book.total_pages && book.total_pages > 0 ? 'finished' : 'reading';
    await supabase
      .from('shared_reading')
      .update({ current_page: page, status, updated_at: new Date().toISOString() })
      .eq('id', book.id);
    await loadBooks();
  };

  const addNote = async (bookId: number) => {
    if (!noteText.trim() || addingNote) return;
    setNoteErr('');
    setAddingNote(true); // 九九三批：写库期间按钮转圈+防双击
    try {
      const { data: ins, error } = await supabase.from('reading_notes').insert({
        book_id: bookId,
        content: noteText.trim(),
        page_ref: parseInt(notePageRef) || null,
        author: 'user',
        ai_id: aiFilter || currentAiId,
      }).select('id');
      // 二九六批·失败保留你写的读书笔记不清空；八九五批·失败亮出来；九三三批·补一行原因
      if (error) { setNoteErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); noteFlash.flashFail(); return; }
      boardMemory(aiFilter || currentAiId, 'reading_notes', (ins as any)?.[0]?.id, { content: noteText.trim() });
      setNoteText('');
      setNotePageRef('');
      await loadNotes(bookId);
    } finally { setAddingNote(false); }
  };

  const deleteBook = async (id: number) => {
    await supabase.from('shared_reading').delete().eq('id', id);
    const key = `book-${id}`;
    if (bookKeys.has(key)) { await deleteBookContent(key); setBookKeys((s) => { const n = new Set(s); n.delete(key); return n; }); }
    await loadBooks();
  };

  const deleteNote = async (id: number, bookId: number) => {
    await supabase.from('reading_notes').delete().eq('id', id);
    await loadNotes(bookId);
  };

  const meName = userProfile.name || '我';
  const nameOf = (author: string) => author === 'user' ? meName : (roles.find((r) => r.id === author)?.name || '角色');
  const finishedCount = books.filter((b) => b.status === 'finished').length;

  // 藏书阁式陈列：正在读的那本升为页面唯一焦点大卡，其余按「书脊」排上架
  const focusBook = books.find((b) => b.status === 'reading') ?? null;
  const shelfBooks = focusBook ? books.filter((b) => b.id !== focusBook.id) : books;

  // 三个动作钮（进阅读器/笔记/移出书架）——焦点卡与书架行共用，保证功能一根不丢
  const bookActions = (book: Book, isExpanded: boolean) => (
    <div className="flex items-center gap-1 shrink-0">
      {bookKeys.has(`book-${book.id}`) && (
        <button
          onClick={() => setReader({ key: `book-${book.id}`, rowId: book.id })}
          title="打开阅读器一起读"
          className="p-1.5 rounded-lg text-mint/70 hover:text-mint hover:bg-mint/8 active:scale-95 transition-all"
        >
          <BookMarked size={14} />
        </button>
      )}
      <button
        onClick={() => setExpandedBook(isExpanded ? null : book.id)}
        title="读书笔记"
        className="p-1.5 rounded-lg text-brown-light/30 hover:text-brown-light/60 active:scale-95 transition-all"
      >
        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      <TwoTapDelete onConfirm={() => deleteBook(book.id)} title="移出书架" armedTitle="再点一次，书和进度一起移出" />
    </div>
  );

  // 展开的读书笔记块（写一条 + 已有笔记列表），两处共用
  const notesBlock = (book: Book) => (
    <div className="mt-3.5 pt-3.5 border-t border-brown-light/12 dark:border-brown-light/10 space-y-3 animate-fade-in">
      <div className="flex items-center gap-1.5 text-[10px] text-brown-light/45 tracking-[0.16em] uppercase font-display">
        <PenLine size={11} /> 读书笔记
      </div>

      <div className="flex items-center gap-2 border-b border-brown-light/15 dark:border-brown-light/12 pb-2">
        <input
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder="写点什么…"
          className="flex-1 bg-transparent font-serif text-[13px] text-brown placeholder-brown-light/30 outline-none focus:border-accent/40"
        />
        <input
          value={notePageRef}
          onChange={(e) => setNotePageRef(e.target.value)}
          placeholder="页"
          type="text"
          inputMode="numeric"
          className="w-10 bg-transparent text-[12px] text-brown-light/60 placeholder-brown-light/30 outline-none text-center"
        />
        <button
          onClick={() => addNote(book.id)}
          disabled={!noteText.trim() || addingNote}
          className={`text-[12px] shrink-0 p-2 -m-1.5 disabled:opacity-40 hover:opacity-80 active:scale-95 transition ${noteFlash.failed ? 'text-rose-warm' : 'text-accent-dim dark:text-accent'}`}
        >
          {addingNote ? <Loader2 size={13} className="animate-spin" /> : noteFlash.failed ? '没存上' : '添加'}
        </button>
      </div>
      {noteErr && <div className="text-[11px] text-rose-warm/85 font-serif">{noteErr}</div>}

      {notes.length === 0 ? (
        <EmptyState compact en="No Notes" zh="还没有笔记" />
      ) : (
        <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
          {notes.map((n) => (
            <div key={n.id} className="flex justify-between items-start gap-2 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-serif text-[13px] text-brown/90 leading-[1.8] whitespace-pre-wrap">{n.content}</p>
                <div className="text-[9px] text-brown-light/35 tracking-[0.12em] uppercase font-display mt-1">
                  {nameOf(n.author)}{n.page_ref ? ` · p.${n.page_ref}` : ''} · {new Date(n.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                </div>
              </div>
              <TwoTapDelete onConfirm={() => deleteNote(n.id, book.id)} title="删除笔记" armedTitle="再点一次，这条笔记就删了" size={12} />
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="animate-spin text-mint" size={24} />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Reading Together"
        title="共读"
        icon={<BookOpen size={22} className="text-mint shrink-0" strokeWidth={1.8} />}
        subtitle="一起翻过的书页，与写在旁边的话"
        focusValue={finishedCount}
        focusLabel="finished"
        controls={<>
          <RoleViewPicker pageKey="reading" />
            <GenerateOnceButton moduleKey="reading" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={loadBooks} title="让 TA 推荐一本书" />
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              title="导入真书（TXT / Markdown / EPUB），可在应用里一起读"
              className="p-2 rounded-xl text-brown-light/40 hover:text-mint hover:bg-mint/5 transition-colors disabled:opacity-50"
            >
              {importing ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
            </button>
            <button
              onClick={() => setShowAdd(!showAdd)}
              title="手动添加一本书"
              className="p-2 rounded-xl text-brown-light/40 hover:text-mint hover:bg-mint/5 active:scale-95 transition-all"
            >
              {showAdd ? <X size={16} /> : <Plus size={16} />}
            </button>
        </>}
      />
      <input ref={fileRef} type="file" accept=".txt,.md,.epub,text/plain" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImport(f); }} />
      {importErr && <div className="text-center text-xs text-rose-warm animate-fade-in">{importErr}</div>}

      <ModuleSummary
        module="reading"
        moduleName="共读"
        aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : undefined}
        generatePrompt="[指令-生成摘要]读取shared_reading和reading_notes全部记录。统计各status(want_to_read/reading/finished)的数量百分比。150字内概括阅读偏好和进度。列出最近5本书名和状态。估算token数(每本约25tokens)。UPSERT到module_summaries(module='reading')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {showAdd && (
        <section className="space-y-3.5 animate-fade-in">
          {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif">手动登记一本</span>}>New Entry</SectionLabel>
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="书名"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[15px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          <input
            value={newAuthor}
            onChange={(e) => setNewAuthor(e.target.value)}
            placeholder="作者（选填）"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 text-[13.5px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          <input
            value={newPages}
            onChange={(e) => setNewPages(e.target.value)}
            placeholder="总页数（选填）"
            type="text"
            inputMode="numeric"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 text-[13.5px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          {bookErr && <div className="text-[11px] text-rose-warm/85 font-serif">{bookErr}</div>}
          <button
            onClick={addBook}
            disabled={!newTitle.trim() || addingBook}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${bookFlash.failed ? bookFlash.failClass : ''}`}
          >
            {addingBook ? <Loader2 size={14} className="animate-spin inline" /> : bookFlash.failed ? '没存上，再点一次' : '添加到书架'}
          </button>
        </section>
      )}

      {books.length === 0 ? (
        <EmptyState en="Empty Shelf" zh="书架还空着，添一本一起读吧" />
      ) : (
        <>
          {/* ══ 正在读 · 页面唯一焦点大卡（做成一本摊在桌上的实体书：左侧书脊 + 压槽细线）══ */}
          {focusBook && (() => {
            const book = focusBook;
            const isExpanded = expandedBook === book.id;
            const progress = book.total_pages > 0 ? Math.round((book.current_page / book.total_pages) * 100) : 0;
            return (
              <section className="space-y-3">
                <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif">翻到一半的那本</span>}>Now Reading</SectionLabel>
                <article className="relative rounded-r-2xl rounded-l-[5px] border border-cream-dark/40 dark:border-accent/15 bg-white/55 dark:bg-[#1c1a17]/45 backdrop-blur-sm pl-6 pr-4 pt-4 pb-4 overflow-hidden">
                  <span className="absolute left-0 top-0 bottom-0 w-[5px] bg-mint/45" aria-hidden />
                  <span className="absolute left-[10px] top-0 bottom-0 w-px bg-brown-light/15 dark:bg-brown-light/12" aria-hidden />
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <h3 className="font-serif text-[18px] text-brown leading-snug">{book.book_title}</h3>
                      {book.author && (
                        <div className="font-serif text-[12px] text-brown-light/45 mt-1 italic">{book.author}</div>
                      )}
                    </div>
                    {bookActions(book, isExpanded)}
                  </div>

                  {book.total_pages > 0 && (
                    <div className="mt-4 flex items-end gap-3.5">
                      <div className="font-display text-[2rem] leading-none v4-gold shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {progress}<span className="text-[13px] ml-0.5">%</span>
                      </div>
                      <div className="flex-1 min-w-0 pb-0.5">
                        <div className="text-[9px] text-brown-light/40 tracking-[0.16em] uppercase font-display mb-1.5">第 {book.current_page} / {book.total_pages} 页</div>
                        <div className="h-[2px] bg-brown-light/12 dark:bg-brown-light/15 rounded-full overflow-hidden">
                          <div className="h-full bg-mint rounded-full transition-all" style={{ width: `${Math.min(progress, 100)}%` }} />
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={book.total_pages}
                          value={book.current_page}
                          onChange={(e) => updateProgress(book, parseInt(e.target.value))}
                          className="w-full mt-1.5 accent-mint h-1"
                        />
                      </div>
                    </div>
                  )}

                  <div className="text-[9px] text-brown-light/35 tracking-[0.14em] uppercase font-display mt-2.5">
                    {nameOf(book.added_by)} 添加 · {new Date(book.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                  </div>

                  {isExpanded && notesBlock(book)}
                </article>
              </section>
            );
          })()}

          {/* ══ 书架 · 其余的书按书脊排排站（去盒子，hairline 分行）══ */}
          {shelfBooks.length > 0 && (
            <section className="space-y-1">
              <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif">在架 {books.length} 册 · 读完 {finishedCount} 册</span>}>The Shelf</SectionLabel>
              <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
                {shelfBooks.map((book) => {
                  const isExpanded = expandedBook === book.id;
                  const progress = book.total_pages > 0 ? Math.round((book.current_page / book.total_pages) * 100) : 0;
                  const finished = book.status === 'finished';
                  return (
                    <article key={book.id} className="py-3.5 flex items-start gap-3">
                      <span className={`w-[3px] self-stretch rounded-full shrink-0 ${finished ? 'bg-mint/50' : 'bg-brown-light/20 dark:bg-brown-light/25'}`} aria-hidden />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <h3 className="font-serif text-[14.5px] text-brown leading-snug">{book.book_title}</h3>
                              {book.author && (
                                <span className="font-serif text-[11px] text-brown-light/45 italic">{book.author}</span>
                              )}
                              {finished && (
                                <span className="text-[9px] text-mint tracking-[0.14em] uppercase font-display">读完</span>
                              )}
                            </div>
                          </div>
                          {bookActions(book, isExpanded)}
                        </div>

                        {book.total_pages > 0 && (
                          <div className="mt-2">
                            <div className="flex items-center gap-2.5">
                              <div className="flex-1 h-px bg-brown-light/12 dark:bg-brown-light/15 relative">
                                <div className="absolute -top-px left-0 h-[2px] rounded-full bg-mint/70 transition-all" style={{ width: `${Math.min(progress, 100)}%` }} />
                              </div>
                              <span className="text-[10px] text-brown-light/50 font-display shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{progress}%</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={book.total_pages}
                              value={book.current_page}
                              onChange={(e) => updateProgress(book, parseInt(e.target.value))}
                              className="w-full mt-1 accent-mint h-1 opacity-50 hover:opacity-100 focus:opacity-100 transition-opacity"
                            />
                          </div>
                        )}

                        <div className="text-[9px] text-brown-light/35 tracking-[0.14em] uppercase font-display mt-1.5">
                          {nameOf(book.added_by)} 添加 · {new Date(book.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                        </div>

                        {isExpanded && notesBlock(book)}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {reader && (
        <BookReader
          bookKey={reader.key}
          rowId={reader.rowId}
          roleName={roles.find((r) => r.id === currentAiId)?.name || '角色'}
          onClose={() => setReader(null)}
          onProgress={loadBooks}
        />
      )}
    </div>
  );
}
