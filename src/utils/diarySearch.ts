import { diarySearchVisible } from './featureSearch.ts';

export interface DiarySearchHit {
  id: number; ai_id?: string; date: string; title: string;
  author: string; is_locked: boolean; created_at: string;
}
export interface DiarySearchRow extends DiarySearchHit { content: string }

const SEARCH_LIMIT = 50;
function inView(row: DiarySearchHit, view: string): boolean {
  return view === '__all__' || (view === '__me__' ? row.author === 'user' : row.ai_id === view);
}
function quotedPattern(term: string): string {
  // imatch(~*) 避开 ilike 的 *→% 别名；用户输入只作字面子串，不能执行正则。
  const pattern = term.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  // 先转义正则，再转义 PostgREST 引号；解析器会吃掉外层反斜杠。
  return `"${pattern.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export async function searchDiaryEntries(client: { from: (table: string) => any }, view: string, raw: string): Promise<{ rows: DiarySearchHit[]; more: boolean }> {
  const term = raw.trim();
  if (!term) return { rows: [], more: false };
  if (term.length > 160) throw new Error('搜索词请控制在160字以内');
  if (!view) throw new Error('请先选择日记视角');
  let request = client.from('diary_entries').select('id,ai_id,date,title,author,is_locked,created_at');
  if (view === '__me__') request = request.eq('author', 'user');
  else if (view !== '__all__') request = request.eq('ai_id', view);
  const pattern = quotedPattern(term);
  const { data, error } = await request.or('is_locked.is.null,is_locked.eq.false')
    .or(`title.imatch.${pattern},content.imatch.${pattern}`)
    .order('created_at', { ascending: false }).limit(SEARCH_LIMIT + 1);
  if (error) throw new Error(error.message || '日记搜索暂时不可用，请重试');
  if (!Array.isArray(data)) throw new Error('日记搜索结果没有完整读到，请重试');
  // 与全局搜索双重保护一致：旧缓存或异常响应不能把锁定正文放入搜索摘要。
  const rows = (data as DiarySearchHit[]).filter(diarySearchVisible).filter(row => inView(row, view));
  return { rows: rows.slice(0, SEARCH_LIMIT), more: rows.length > SEARCH_LIMIT };
}

export async function openDiarySearchEntry(client: { from: (table: string) => any }, view: string, id: number): Promise<DiarySearchRow> {
  if (!view) throw new Error('请先选择日记视角');
  let request = client.from('diary_entries').select('*').eq('id', id);
  if (view === '__me__') request = request.eq('author', 'user');
  else if (view !== '__all__') request = request.eq('ai_id', view);
  const { data, error } = await request.maybeSingle();
  if (error || !data || !inView(data, view)) throw new Error('这篇日记暂时没有读到，请重新搜索');
  if (!diarySearchVisible(data)) throw new Error('这篇日记已上锁，请到日记本中解锁后查看');
  return data;
}
