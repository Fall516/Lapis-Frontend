import { chunkRowsByJsonBytes } from './importBatch.ts';
import type { StoredBook } from './bookStore.ts';
import { storedBookContentMatches } from './bookStore.ts';

type Row = Record<string, any>;
export interface ReadingRestoreIO {
  readBooks(): Promise<Row[]>;
  insertBook(row: Row): Promise<Row>;
  readNotes(): Promise<Row[]>;
  insertNotes(rows: Row[]): Promise<number>;
  readLocalBook(key: string): Promise<StoredBook | null>;
  saveBooks(rows: StoredBook[]): Promise<number>;
}
const idKey = (id: unknown) => typeof id === 'string' && id.trim() ? id
  : typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : '';
const cleanRow = (row: Row, roleMap: Record<string, string> = {}): Row => {
  const clean = { ...row };
  for (const key of ['id', '_roleName', '_roleColor', '_roleId', '_sourceFile']) delete clean[key];
  if (clean.ai_id) clean.ai_id = roleMap[clean.ai_id] || clean.ai_id;
  return clean;
};
const normalized = (value: any): any => Array.isArray(value) ? value.map(normalized)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, normalized(value[key])])) : value;
// Old archives can lack later server defaults. Confirm every archived field, never title alone.
const matchesSource = (target: Row, source: Row) => Object.entries(cleanRow(source)).every(([key, value]) =>
  Object.hasOwn(target, key) && JSON.stringify(normalized(target[key])) === JSON.stringify(normalized(value)));
const byId = (a: Row, b: Row) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true });

/** Restore the parent rows first, then bind notes and local bodies to confirmed target IDs. */
export async function restoreSharedReadingBackup(
  books: Row[], notes: Row[], localBooks: StoredBook[], roleMap: Record<string, string>, io: ReadingRestoreIO,
): Promise<number> {
  const sourceIds = new Set<string>();
  for (const book of books) {
    const key = idKey(book?.id);
    if (!key || sourceIds.has(key)) throw new Error('共读书架存在缺失或重复的旧编号，尚未写入共读数据');
    sourceIds.add(key);
  }
  // Reject dangling references before the first write. Never attach an old numeric ID to another book.
  if (notes.some(note => !sourceIds.has(idKey(note?.book_id)))) {
    throw new Error('读书笔记缺少对应书架记录，尚未写入共读数据');
  }
  if (localBooks.some(book => !book?.key?.startsWith('book-') || !sourceIds.has(book.key.slice(5)))) {
    throw new Error('本机书正文缺少对应书架记录，尚未写入共读数据');
  }
  const existing = await io.readBooks();
  const confirmedBooks = existing.filter(row => idKey(row?.id)).sort(byId);
  const usedBookIds = new Set<string>();
  const mapped = new Map<string, number | string>();
  let imported = 0;
  for (const source of [...books].sort(byId)) {
    const clean = cleanRow(source, roleMap);
    let target = confirmedBooks.find(row => !usedBookIds.has(idKey(row.id)) && matchesSource(row, clean));
    if (!target) {
      // A lost write ACK is not retried blindly. The next import reads the row back and reuses it.
      target = await io.insertBook(clean);
      if (!target || !idKey(target.id) || usedBookIds.has(idKey(target.id)) || !matchesSource(target, clean)) {
        throw new Error('云端未完整确认书架记录及新编号，请重试导入；未写入其笔记或正文');
      }
      confirmedBooks.push(target);
      imported++;
    }
    usedBookIds.add(idKey(target.id));
    mapped.set(idKey(source.id), target.id);
  }
  const restoredBodies = new Map<string, StoredBook>();
  for (const book of localBooks) {
    const next = { ...book, key: `book-${mapped.get(book.key.slice(5))}` };
    const prior = restoredBodies.get(next.key);
    if (prior && JSON.stringify(prior) !== JSON.stringify(next)) {
      throw new Error('同一本书有不同正文，已停止覆盖；请保留原备份核对');
    }
    restoredBodies.set(next.key, next);
  }
  for (const body of restoredBodies.values()) {
    const existingBody = await io.readLocalBook(body.key);
    if (existingBody && !storedBookContentMatches(existingBody, body)) {
      throw new Error('本机已有不同的共读书正文，已保留现有正文并停止此部分恢复；请核对原备份');
    }
  }
  const freshNotes: Row[] = [];
  const existingNotes = notes.length ? await io.readNotes() : [];
  const usedNotes = new Set<number>();
  for (const note of notes) {
    const clean = { ...cleanRow(note, roleMap), book_id: mapped.get(idKey(note.book_id)) };
    const found = existingNotes.findIndex((row, index) => !usedNotes.has(index) && matchesSource(row, clean));
    if (found >= 0) usedNotes.add(found);
    else freshNotes.push(clean);
  }
  for (const rows of chunkRowsByJsonBytes(freshNotes)) {
    const confirmed = await io.insertNotes(rows);
    if (confirmed !== rows.length) throw new Error('云端未完整确认读书笔记，请重试导入');
    imported += confirmed;
  }
  const bodies = [...restoredBodies.values()];
  if (bodies.length) {
    const confirmed = await io.saveBooks(bodies);
    if (confirmed !== bodies.length) throw new Error('本机书正文尚未完整保存，请重试导入');
    imported += confirmed;
  }
  return imported;
}
