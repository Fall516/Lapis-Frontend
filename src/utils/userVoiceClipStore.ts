// 1110·用户语音条的录音原件：只存这台设备的 IndexedDB，不上传服务器、不发给模型、不进备份。
// 独立库 fall-user-voice-clips：全量备份读的是 starlight-idb / 已登记的书与声音库，这里不在其中。
// 每次读写都经 committedIdbWork：只有事务 complete 才算成功，超时=未确认并退役连接，绝不重试成第二份。
// 上限：最多 40 条、合计 24MB（单条录音本来就≤8MB），超出在同一个写事务里按最旧淘汰。
// 页面内另有一个很小的内存表，刚发出的语音在 IDB 提交前也能立即播放。
import { committedIdbWork, registerIdbResumeProbe } from './idbTransactionLifecycle1014.ts';

export const USER_VOICE_CLIP_DB = 'fall-user-voice-clips';
const CLIPS = 'clips';
const INDEX = 'index';
const SETTINGS = 'settings';
const BASELINE_KEY = 'voice-baseline';
const OPEN_WAIT_MS = 15_000;
const MEMORY_MAX = 12;
export const USER_VOICE_CLIP_LIMITS = { maxCount: 40, maxBytes: 24 * 1024 * 1024 };

interface ClipRow { bytes: ArrayBuffer; mime: string }
interface IndexRow { size: number; createdAt: number }

const memory = new Map<string, Blob>();
function remember(key: string, blob: Blob): void {
  memory.delete(key);
  memory.set(key, blob);
  while (memory.size > MEMORY_MAX) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;
let activeDb: IDBDatabase | null = null;
function retireConnection(db: IDBDatabase): void {
  if (activeDb === db) { activeDb = null; dbPromise = null; }
  try { db.close(); } catch { /* The original transaction remains unconfirmed. */ }
}
registerIdbResumeProbe({ current: () => activeDb, store: SETTINGS, retire: retireConnection });

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(USER_VOICE_CLIP_DB, 1);
    let abandoned = false;
    const fail = (error: unknown) => {
      if (abandoned) return;
      abandoned = true;
      clearTimeout(deadline);
      if (dbPromise === pending) dbPromise = null;
      reject(error);
    };
    const deadline = setTimeout(() => fail(new Error('idb-open-timeout')), OPEN_WAIT_MS);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of [CLIPS, INDEX, SETTINGS]) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
    };
    req.onsuccess = () => {
      if (abandoned || dbPromise !== pending) { req.result.close(); return; }
      clearTimeout(deadline);
      const db = req.result;
      activeDb = db;
      db.onclose = () => { if (activeDb === db) { activeDb = null; dbPromise = null; } };
      db.onversionchange = () => {
        try { db.close(); } catch { /* ignore */ }
        if (activeDb === db) { activeDb = null; dbPromise = null; }
      };
      resolve(db);
    };
    req.onerror = () => fail(req.error || new Error('idb-open-failed'));
    req.onblocked = () => fail(new Error('idb-blocked：数据库被其他标签页占用'));
  });
  dbPromise = pending;
  void pending.catch(() => { if (dbPromise === pending) dbPromise = null; });
  return pending;
}

/** 按最旧优先选出需要淘汰的键，使剩余条数与字节都在上限内（新写入那条永远保留）。 */
export function chooseUserVoiceClipEvictions(rows: Array<{ key: string } & IndexRow>, keep: string,
  limits: { maxCount: number; maxBytes: number } = USER_VOICE_CLIP_LIMITS): string[] {
  const ordered = [...rows].sort((a, b) => a.createdAt - b.createdAt);
  let count = ordered.length;
  let bytes = ordered.reduce((sum, row) => sum + (row.size || 0), 0);
  const evict: string[] = [];
  for (const row of ordered) {
    if (count <= limits.maxCount && bytes <= limits.maxBytes) break;
    if (row.key === keep) continue;
    evict.push(row.key);
    count -= 1;
    bytes -= row.size || 0;
  }
  return evict;
}

export function peekUserVoiceClip(key: string): Blob | null {
  return memory.get(key) || null;
}

export function forgetUserVoiceClipMemory(): void {
  memory.clear();
}

/** 内存表立即可播；IDB 写入在后台确认（失败只影响换页后的回放，不影响消息本身）。 */
export async function rememberUserVoiceClip(key: string, blob: Blob,
  limits: { maxCount: number; maxBytes: number } = USER_VOICE_CLIP_LIMITS): Promise<void> {
  remember(key, blob);
  const bytes = await blob.arrayBuffer();
  const row: ClipRow = { bytes, mime: blob.type || 'application/octet-stream' };
  const meta: IndexRow = { size: bytes.byteLength, createdAt: Date.now() };
  const db = await openDb();
  await committedIdbWork<void>(db, (create, resolve, reject) => {
    const tx = create([CLIPS, INDEX], 'readwrite');
    const clips = tx.objectStore(CLIPS);
    const index = tx.objectStore(INDEX);
    clips.put(row, key);
    index.put(meta, key);
    const keysReq = index.getAllKeys();
    const rowsReq = index.getAll();
    rowsReq.onsuccess = () => {
      try {
        const keys = keysReq.result || [];
        const values = (rowsReq.result || []) as IndexRow[];
        const rows = keys.map((k, i) => ({ key: String(k), size: values[i]?.size || 0, createdAt: values[i]?.createdAt || 0 }));
        for (const old of chooseUserVoiceClipEvictions(rows, key, limits)) {
          clips.delete(old);
          index.delete(old);
          memory.delete(old);
        }
        resolve();
      } catch (error) { reject(error); }
    };
    rowsReq.onerror = () => reject(rowsReq.error || new Error('idb-read-failed:user-voice-index'));
  }, retireConnection);
}

export async function loadUserVoiceClip(key: string): Promise<Blob | null> {
  const cached = memory.get(key);
  if (cached) return cached;
  const db = await openDb();
  const row = await committedIdbWork<ClipRow | undefined>(db, (create, resolve, reject) => {
    const req = create(CLIPS, 'readonly').objectStore(CLIPS).get(key);
    req.onsuccess = () => resolve(req.result as ClipRow | undefined);
    req.onerror = () => reject(req.error || new Error('idb-read-failed:user-voice-clip'));
  }, retireConnection);
  if (!row || !(row.bytes instanceof ArrayBuffer)) return null;
  const blob = new Blob([row.bytes], { type: row.mime || 'application/octet-stream' });
  remember(key, blob);
  return blob;
}

export async function readUserVoiceBaseline(): Promise<unknown> {
  const db = await openDb();
  return committedIdbWork<unknown>(db, (create, resolve, reject) => {
    const req = create(SETTINGS, 'readonly').objectStore(SETTINGS).get(BASELINE_KEY);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error || new Error('idb-read-failed:user-voice-baseline'));
  }, retireConnection);
}

/** 发送后更新声音基线：同一个读写事务里读库里现值→改→写。读失败、改写出错、未确认都整笔不写，
 *  绝不拿别处读超时得到的空基线覆盖已攒的个人尺度；两个标签页也不会互相覆盖。 */
export async function updateUserVoiceBaseline(update: (current: unknown) => unknown): Promise<void> {
  const db = await openDb();
  await committedIdbWork<void>(db, (create, resolve, reject) => {
    const store = create(SETTINGS, 'readwrite').objectStore(SETTINGS);
    const req = store.get(BASELINE_KEY);
    req.onsuccess = () => {
      try {
        store.put(update(req.result ?? null), BASELINE_KEY);
        resolve();
      } catch (error) { reject(error); }
    };
    req.onerror = () => reject(req.error || new Error('idb-read-failed:user-voice-baseline'));
  }, retireConnection);
}

export async function writeUserVoiceBaseline(baseline: unknown): Promise<void> {
  const db = await openDb();
  await committedIdbWork<void>(db, (create, resolve) => {
    create(SETTINGS, 'readwrite').objectStore(SETTINGS).put(baseline, BASELINE_KEY);
    resolve();
  }, retireConnection);
}
