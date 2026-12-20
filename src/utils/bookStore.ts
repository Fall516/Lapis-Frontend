// 共读·真书本地存储：导入的书正文可能几 MB，不适合放 Supabase(撑爆行)或 localStorage(5MB 上限)，
// 用 IndexedDB 存在用户本机。一本书 = 一条记录，key = `book-${shared_reading.id}`。
// 只存正文与目录；书的元信息(书名/作者/进度)仍在 Supabase shared_reading 里，跨设备可见(正文不跨设备，属本机资料)。

export interface BookChapter { title: string; text: string }
export interface StoredBook {
  key: string;            // book-<shared_reading.id>
  title: string;
  author: string;
  format: 'txt' | 'epub' | 'md';
  chapters: BookChapter[];
  importedAt: number;
}

const DB_NAME = 'fall-books';
const STORE = 'books';
const DB_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBook(book: StoredBook): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(book);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function saveBooks(books: StoredBook[]): Promise<number> {
  const rows = books.filter((book) => !!book?.key);
  if (rows.length === 0) return 0;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const book of rows) store.put(book);
    tx.oncomplete = () => { db.close(); resolve(rows.length); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('book-bulk-write-aborted')); };
  });
}

export async function getBook(key: string): Promise<StoredBook | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => { db.close(); resolve((req.result as StoredBook) || null); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export function storedBookContentMatches(a: StoredBook, b: StoredBook): boolean {
  return a.title === b.title && a.author === b.author && a.format === b.format
    && JSON.stringify(a.chapters.map(ch => [ch.title, ch.text])) === JSON.stringify(b.chapters.map(ch => [ch.title, ch.text]));
}

/** Restore only missing bodies. Check and add share one transaction, so a
 * concurrent local edit cannot be overwritten between preflight and commit. */
export async function restoreBooks(books: StoredBook[]): Promise<number> {
  if (!books.length) return 0;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let conflict: Error | undefined;
    for (const book of books) {
      const req = store.get(book.key);
      req.onsuccess = () => {
        if (conflict) return;
        const existing = req.result as StoredBook | undefined;
        if (!existing) store.add(book);
        else if (!storedBookContentMatches(existing, book)) {
          conflict = new Error('本机书正文已变化，现有正文保留，本批正文未覆盖');
          tx.abort();
        }
      };
    }
    tx.oncomplete = () => { db.close(); resolve(books.length); };
    tx.onerror = () => { db.close(); reject(conflict || tx.error); };
    tx.onabort = () => { db.close(); reject(conflict || tx.error || new Error('book-restore-aborted')); };
  });
}

export async function deleteBook(key: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

// 本机哪些书有正文(用于列表显示"可阅读"标记)。返回 key 集合。
export async function listBookKeys(): Promise<Set<string>> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAllKeys();
      req.onsuccess = () => { db.close(); resolve(new Set((req.result as string[]).map(String))); };
      req.onerror = () => { db.close(); resolve(new Set()); };
    });
  } catch { return new Set(); }
}

/** 整库导出一次 getAll，避免先列 key 再逐本开库/开事务。 */
export async function listBooks(options: { strict?: boolean } = {}): Promise<StoredBook[]> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => { db.close(); resolve((req.result as StoredBook[]) || []); };
      req.onerror = () => { db.close(); if (options.strict) reject(req.error); else resolve([]); };
    });
  } catch (error) { if (options.strict) throw error; return []; }
}
