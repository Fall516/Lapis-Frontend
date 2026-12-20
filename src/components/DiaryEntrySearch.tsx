import { useEffect, useRef, useState } from 'react';
import { supabase } from '../utils/supabase';
import { SearchField } from './SearchField';
import { openDiarySearchEntry, searchDiaryEntries, type DiarySearchHit, type DiarySearchRow } from '../utils/diarySearch';
import { diaryDateLabel } from '../utils/diaryDate';

export function DiaryEntrySearch({ view, ready = true, onSelect }: { view: string; ready?: boolean; onSelect: (row: DiarySearchRow) => void }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ term: string; rows: DiarySearchHit[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  useEffect(() => () => { sequence.current++; }, [view]);
  const changeQuery = (value: string) => {
    sequence.current++;
    setQuery(value); setBusy(false); setError('');
    if (!value.trim()) setResult(null);
  };
  const search = async () => {
    const term = query.trim();
    const seq = ++sequence.current;
    if (!term) { setResult(null); setError(''); setBusy(false); return; }
    setBusy(true); setError('');
    try {
      const found = await searchDiaryEntries(supabase, view, term);
      if (seq !== sequence.current) return;
      setResult({ term, ...found });
    } catch (e) {
      if (seq === sequence.current) setError(e instanceof Error ? e.message : '日记搜索暂时不可用，请重试');
    } finally { if (seq === sequence.current) setBusy(false); }
  };
  const open = async (id: number) => {
    if (!ready) return;
    const seq = ++sequence.current;
    setBusy(true); setError('');
    try {
      const row = await openDiarySearchEntry(supabase, view, id);
      if (seq === sequence.current) onSelect(row);
    } catch (e) {
      if (seq === sequence.current) setError(e instanceof Error ? e.message : '日记暂时没有读到，请重试');
    } finally { if (seq === sequence.current) setBusy(false); }
  };
  return <div className="space-y-2">
    <form onSubmit={e => { e.preventDefault(); void search(); }} className="flex items-center gap-2">
      <SearchField aria-label="搜索日记" value={query} onChange={e => changeQuery(e.target.value)} placeholder="搜索标题或正文…"
        onClear={() => changeQuery('')} clearLabel="清空日记搜索" className="flex-1" />
      <button type="submit" disabled={busy || !query.trim()} className="shrink-0 rounded-full px-3 py-2 text-[12px] text-accent disabled:opacity-40">{busy ? '查找中…' : '搜索'}</button>
    </form>
    <p className="text-[10px] text-brown-light/45">查找当前视角的全部日记，上锁的日记不参与正文搜索。</p>
    {error && <p role="alert" className="text-[11px] text-rose-warm">{error}</p>}
    {result && <div className="rounded-xl border border-cream-dark/25 dark:border-accent/12 p-3 space-y-2" aria-label="日记搜索结果">
      <p role="status" className="text-[10.5px] text-brown-light/55">“{result.term}” · {result.rows.length ? `${result.more ? '最新' : '共'}${result.rows.length}篇` : '没有找到匹配的日记'}{result.more ? '，请细化搜索词查看其它结果' : ''}</p>
      <div className="max-h-64 overflow-y-auto space-y-1">
        {result.rows.map(row => <button key={row.id} type="button" disabled={busy || !ready} onClick={() => void open(row.id)} className="block w-full rounded-lg p-2 text-left hover:bg-accent/5 disabled:opacity-40">
          <span className="block text-[12px] text-brown">{row.title || '未命名日记'}</span>
          <span className="block text-[10px] text-brown-light/45">{diaryDateLabel(row)}</span>
        </button>)}
      </div>
    </div>}
  </div>;
}
