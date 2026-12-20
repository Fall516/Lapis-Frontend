import { useState, useEffect } from 'react';
import { X, List, Minus, Plus, ChevronLeft, ChevronRight, MessageSquareHeart, Loader2 } from 'lucide-react';
import { getBook, type StoredBook } from '../utils/bookStore';
import { supabase } from '../utils/supabase';
import { useChatStore } from '../stores/chatStore';
import { useAppStore } from '../stores/appStore';

const FONT_KEY = 'fall-reader-font';
function posKey(bookKey: string) { return `fall-reader-pos-${bookKey}`; }

// 共读·真书阅读器：全屏、编辑感、衬线正文。读到哪回写 shared_reading.current_page(既有进度条即时反映)。
// 「和name聊这段」= 走正常 sendMessage 发一段带引子的摘录(完整记忆/系统注入路径不变，任何通道含reclaude都能用)。
export function BookReader({ bookKey, rowId, roleName, onClose, onProgress }: {
  bookKey: string;
  rowId: number;
  roleName: string;
  onClose: () => void;
  onProgress?: () => void;
}) {
  const [book, setBook] = useState<StoredBook | null>(null);
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [showToc, setShowToc] = useState(false);
  const [font, setFont] = useState(() => Number(localStorage.getItem(FONT_KEY)) || 17);
  const setPage = useAppStore((s) => s.setPage);

  useEffect(() => {
    let alive = true;
    (async () => {
      const b = await getBook(bookKey);
      if (!alive) return;
      setBook(b);
      const saved = Number(localStorage.getItem(posKey(bookKey))) || 0;
      if (b) setIdx(Math.min(Math.max(0, saved), b.chapters.length - 1));
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [bookKey]);

  const chapters = book?.chapters || [];
  const chapter = chapters[idx];

  const goTo = (n: number) => {
    if (!book) return;
    const next = Math.min(Math.max(0, n), book.chapters.length - 1);
    setIdx(next);
    setShowToc(false);
    localStorage.setItem(posKey(bookKey), String(next));
    document.getElementById('reader-scroll')?.scrollTo({ top: 0 });
    // 回写进度：current_page = 当前章序号；读到最后一章标 finished。
    const status = next >= book.chapters.length - 1 ? 'finished' : 'reading';
    supabase.from('shared_reading')
      .update({ current_page: next + 1, total_pages: book.chapters.length, status, updated_at: new Date().toISOString() })
      .eq('id', rowId).then(() => onProgress?.());
  };

  const adjustFont = (d: number) => {
    const f = Math.min(26, Math.max(13, font + d));
    setFont(f); localStorage.setItem(FONT_KEY, String(f));
  };

  const chatAboutThis = () => {
    if (!book || !chapter) return;
    const excerpt = chapter.text.trim().slice(0, 420);
    const frame = `（我们在一起读《${book.title}》，我读到「${chapter.title}」这里，你也看看这段，然后跟我聊聊你的感觉）\n\n${excerpt}${chapter.text.length > 420 ? '……' : ''}`;
    useChatStore.getState().sendMessage(frame);
    onClose();
    setPage('chat');
  };

  return (
    <div className="fixed inset-0 z-[120] flex flex-col bg-cream dark:bg-[#15120f]">
      {/* 顶栏 */}
      <div className="flex items-center gap-1 px-3 py-2.5 border-b border-cream-dark/15 dark:border-accent/10 backdrop-blur-xl bg-cream/80 dark:bg-[#15120f]/80">
        <div className="flex-1 min-w-0 text-center">
          <div className="text-[13px] font-serif text-brown truncate">{book?.title || '共读'}</div>
          {chapter && <div className="text-[9px] text-brown-light/40 truncate">{chapter.title} · {idx + 1}/{chapters.length}</div>}
        </div>
        <button onClick={() => adjustFont(-1)} className="p-2 rounded-xl text-brown-light/45 hover:text-accent hover:bg-accent/5 transition-all"><Minus size={15} /></button>
        <button onClick={() => adjustFont(1)} className="p-2 rounded-xl text-brown-light/45 hover:text-accent hover:bg-accent/5 transition-all"><Plus size={15} /></button>
        <button onClick={() => setShowToc((v) => !v)} className={`p-2 rounded-xl transition-all ${showToc ? 'text-accent bg-accent/8' : 'text-brown-light/45 hover:text-accent hover:bg-accent/5'}`}><List size={17} /></button>
        <button onClick={onClose} className="min-w-9 min-h-9 inline-flex items-center justify-center rounded-xl text-brown-light/70 hover:text-accent hover:bg-accent/5 transition-all" aria-label="关闭阅读器"><X size={20} /></button>
      </div>

      {/* 目录抽屉 */}
      {showToc && (
        <div className="absolute top-[52px] right-0 bottom-0 z-[10] w-64 max-w-[80%] bg-cream/95 dark:bg-[#1a1613]/95 backdrop-blur-xl border-l border-accent/15 shadow-2xl overflow-y-auto animate-fade-in">
          <div className="p-3 space-y-0.5">
            <div className="text-[10px] text-brown-light/40 px-2 pb-1.5 tracking-wider">目录 · {chapters.length} 章</div>
            {chapters.map((c, i) => (
              <button key={i} onClick={() => goTo(i)}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-[12px] truncate transition-colors ${i === idx ? 'bg-accent/12 text-accent' : 'text-brown-light/70 hover:bg-cream-dark/20'}`}>
                {c.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 正文 */}
      <div id="reader-scroll" className="flex-1 overflow-y-auto px-6 py-6" onClick={() => showToc && setShowToc(false)}>
        {loading ? (
          <div className="h-full flex items-center justify-center"><Loader2 size={22} className="animate-spin text-accent/50" /></div>
        ) : !book ? (
          <div className="h-full flex items-center justify-center text-sm text-brown-light/40">这本书的正文不在本机（可能在别的设备导入的）</div>
        ) : (
          <div className="max-w-prose mx-auto">
            <h3 className="font-display text-[1.3rem] text-brown mb-5 tracking-wide">{chapter?.title}</h3>
            <div className="font-serif text-brown/90 dark:text-brown-light/85 whitespace-pre-wrap" style={{ fontSize: font, lineHeight: 1.9 }}>
              {chapter?.text}
            </div>
          </div>
        )}
      </div>

      {/* 底栏：翻章 + 和name聊这段 */}
      {book && (
        <div className="flex items-center gap-2 px-4 py-2.5 border-t border-cream-dark/15 dark:border-accent/10 backdrop-blur-xl bg-cream/80 dark:bg-[#15120f]/80">
          <button onClick={() => goTo(idx - 1)} disabled={idx <= 0}
            className="p-2.5 rounded-xl text-brown-light/50 disabled:opacity-25 hover:text-accent hover:bg-accent/5 transition-all"><ChevronLeft size={18} /></button>
          <button onClick={chatAboutThis}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-accent/12 text-accent text-[12px] font-medium active:scale-[0.98] transition-all">
            <MessageSquareHeart size={14} /> 和{roleName}聊这段
          </button>
          <button onClick={() => goTo(idx + 1)} disabled={idx >= chapters.length - 1}
            className="p-2.5 rounded-xl text-brown-light/50 disabled:opacity-25 hover:text-accent hover:bg-accent/5 transition-all"><ChevronRight size={18} /></button>
        </div>
      )}
    </div>
  );
}
