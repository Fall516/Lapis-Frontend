// 声音瞬间·本机存储（纯本地零API）：短音频 blob 存 IndexedDB（参考 bookStore 的用法），
// 不上传任何服务器/云端——时间线页显示时标注"仅本机"。一条录音 = 一条记录，key = `voice-<时间戳>`。

export interface VoiceNote {
  key: string;          // voice-<createdAt>
  aiId: string;         // 录音时看着哪个角色（仅作标注，列表全量显示）
  mime: string;         // audio/webm 或 audio/mp4(iOS Safari)
  blob: Blob;           // 音频本体
  duration: number;     // 秒（尽力统计，拿不到=0）
  createdAt: number;
}

const DB_NAME = 'fall-voices';
const STORE = 'voices';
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

export async function saveVoice(note: VoiceNote): Promise<void> {
  await persistVoices([note]);
}

type ByteVoiceNote = Omit<VoiceNote, 'blob'> & {
  blob: ArrayBuffer; __voiceBlobEncoding: 1; __voiceBlobType: string;
};

/** Never retry until the original transaction has confirmed its full rollback. */
function writeVoiceRows(db: IDBDatabase, rows: Array<VoiceNote | ByteVoiceNote>): Promise<number> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    let failure: unknown;
    tx.oncomplete = () => failure
      ? reject(new Error('voice-bulk-write-rollback-unconfirmed')) : resolve(rows.length);
    tx.onabort = () => reject(failure || tx.error || new Error('voice-bulk-write-aborted'));
    // WebKit can bubble a Blob request error while transaction.error is null.
    tx.onerror = (event) => {
      failure ||= (event.target as IDBRequest | null)?.error || tx.error || new Error('voice-bulk-write-failed');
      try { tx.abort(); } catch { /* Native abort may already be pending. */ }
    };
    try {
      const store = tx.objectStore(STORE);
      for (const note of rows) store.put(note);
    } catch (error) {
      failure = error;
      try { tx.abort(); }
      catch { reject(new Error('voice-bulk-write-rollback-unconfirmed')); }
    }
  });
}

export async function saveVoices(notes: VoiceNote[]): Promise<number> {
  const rows = notes.filter((note) => !!note?.key);
  if (rows.length === 0) return 0;
  return persistVoices(rows);
}

async function persistVoices(rows: VoiceNote[]): Promise<number> {
  const db = await openDB();
  try {
    try { return await writeVoiceRows(db, rows); }
    catch (error) {
      const native = error as { name?: string; message?: string } | null;
      // Only the observed native Blob preparation failure permits this format
      // fallback. Quota, permission and unrelated transaction errors still fail.
      if (native?.name !== 'UnknownError' || !/Error preparing Blob\/File data to be stored/i.test(native.message || '')) throw error;
      const bytes: ByteVoiceNote[] = await Promise.all(rows.map(async note => ({
        ...note, blob: await note.blob.arrayBuffer(), __voiceBlobEncoding: 1 as const, __voiceBlobType: note.blob.type,
      })));
      return await writeVoiceRows(db, bytes);
    }
  } finally { db.close(); }
}

/** 完整备份必须区分空库和读取失败，且等待事务确认后才交付录音。 */
export async function listVoices(options: { strict?: boolean } = {}): Promise<VoiceNote[]> {
  let db: IDBDatabase | undefined;
  try {
    const database = db = await openDB();
    return await new Promise<VoiceNote[]>((resolve, reject) => {
      const tx = database.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      let rows: Array<VoiceNote | ByteVoiceNote> | null = null;
      const fail = (error: unknown) => {
        if (options.strict) reject(error || new Error('voice-read-failed'));
        else resolve([]);
      };
      req.onsuccess = () => { rows = req.result as VoiceNote[]; };
      req.onerror = () => fail(req.error);
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error || new Error('voice-read-aborted'));
      tx.oncomplete = () => {
        if (!Array.isArray(rows)) { fail(new Error('voice-read-incomplete')); return; }
        try {
          const notes = rows.map(row => {
            if ((row as ByteVoiceNote).__voiceBlobEncoding !== 1) return row as VoiceNote;
            const { __voiceBlobEncoding: _encoding, __voiceBlobType, blob, ...fields } = row as ByteVoiceNote;
            if (!(blob instanceof ArrayBuffer) || typeof __voiceBlobType !== 'string') throw new Error('voice-byte-record-invalid');
            return { ...fields, blob: new Blob([blob], { type: __voiceBlobType }) };
          });
          resolve(notes.sort((a, b) => b.createdAt - a.createdAt));
        } catch (error) { fail(error); }
      };
    });
  } catch (error) { if (options.strict) throw error; return []; }
  finally { db?.close(); }
}

export async function deleteVoice(key: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
