// 极简 IndexedDB 键值存储 —— 给"大块数据"用（主题方案、底图 base64 这类一张就几百KB的东西）。
// localStorage 全站只有 ~5MB 且和整个 appStore 设置共用，几张图就"存不下"；
// IndexedDB 也会遇到配额、连接关闭和事务中止；成功必须认事务提交。
import { committedIdbWork, registerIdbResumeProbe } from './idbTransactionLifecycle1014.ts';
const DB_NAME = 'starlight-idb';
const STORE = 'kv';
// Storage waits have their own deadline; this never changes model, compression
// or rotation thresholds. A deadline is an unconfirmed commit, not success.
const STORAGE_WAIT_MS = 15_000;

let dbPromise: Promise<IDBDatabase> | null = null;
let activeDb: IDBDatabase | null = null;
function retireConnection(db: IDBDatabase): void {
  if (activeDb === db) { activeDb = null; dbPromise = null; }
  try { db.close(); } catch { /* The original transaction remains unconfirmed. */ }
}
registerIdbResumeProbe({ current: () => activeDb, store: STORE, retire: retireConnection });
/**
 * 一〇一七批·B9：iOS 独立模式回到前台后，WebKit 可能让旧连接“活着但不再提交”
 *（UnknownError: Connection to Indexed Database server lost / InvalidStateError: closing），
 * 且不一定触发 onclose。只给幂等日志写（读回核验、重做不产生第二份）在重试前调用：
 * 丢掉缓存连接，下一次 openDb 重新连。原事务结果仍按“未确认”处理，不当成功。
 */
export function retireIdbConnectionForRetry(): void {
  const db = activeDb;
  activeDb = null; dbPromise = null;
  if (db) { try { db.close(); } catch { /* already closing */ } }
}
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    const started = Date.now();
    let abandoned = false;
    const deadline = setTimeout(() => fail(new Error('idb-open-timeout')), STORAGE_WAIT_MS);
    const fail = (error: unknown) => {
      if (abandoned) return;
      abandoned = true;
      clearTimeout(deadline);
      if (dbPromise === pending) dbPromise = null;
      reject(error);
    };
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => {
      // A blocked/error request may succeed late. Its connection cannot replace
      // a newer opener or keep another tab's upgrade blocked.
      if (abandoned || dbPromise !== pending) { req.result.close(); return; }
      if (Date.now() - started >= STORAGE_WAIT_MS) {
        fail(new Error('idb-open-timeout')); req.result.close(); return;
      }
      clearTimeout(deadline);
      activeDb = req.result;
      // onclose 只在本连接被强关时触发；别的标签页要升级/删库时走的是 versionchange——
      // 二五八批·存储内核探子：必须在 versionchange 里主动 close 放手，否则对方永久 blocked(静默冻结)。
      req.result.onclose = () => {
        if (dbPromise === pending) { dbPromise = null; if (activeDb === req.result) activeDb = null; }
      };
      req.result.onversionchange = () => {
        try { req.result.close(); } catch { /* ignore */ }
        if (dbPromise === pending) { dbPromise = null; if (activeDb === req.result) activeDb = null; }
      };
      resolve(req.result);
    };
    req.onerror = () => fail(req.error || new Error('idb-open-failed'));
    req.onblocked = () => fail(new Error('idb-blocked：数据库被其他标签页占用'));
  });
  dbPromise = pending;
  // Also release a synchronously rejected open (e.g. unavailable storage).
  void pending.catch(() => { if (dbPromise === pending) dbPromise = null; });
  return dbPromise;
}

/** One settlement contract for reads, writes and CAS: only transaction complete
 * publishes a result. A successful request is still provisional until then.
 * Install handlers before issuing requests so synchronous setup/callback errors
 * abort the whole operation instead of leaving a partially queued write alive.
 */
function committedTransaction<T>(db: IDBDatabase, mode: IDBTransactionMode,
  start: (store: IDBObjectStore, abort: (error: unknown) => void) => () => T): Promise<T> {
  return committedIdbWork<T>(db, (create, resolve, reject) => {
    const tx = create(STORE, mode);
    const result = start(tx.objectStore(STORE), reject);
    tx.oncomplete = () => {
      try { resolve(result()); } catch (error) { reject(error); }
    };
  }, retireConnection);
}

export async function idbGet<T = unknown>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return committedTransaction(db, 'readonly', store => {
    const req = store.get(key);
    return () => req.result as T | undefined;
  });
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return committedTransaction(db, 'readwrite', store => {
    store.put(value, key);
    return () => undefined;
  });
}

/** 批量写入共用一个 readwrite 事务，避免整包恢复时每个键都重复开事务。 */
export async function idbSetMany(entries: Iterable<readonly [string, unknown]>): Promise<number> {
  const rows = [...entries].filter(([, value]) => value !== undefined);
  if (rows.length === 0) return 0;
  const db = await openDb();
  return committedTransaction(db, 'readwrite', store => {
    for (const [key, value] of rows) store.put(value, key);
    return () => rows.length;
  });
}

export interface IdbAtomicMutation<T> {
  set?: Record<string, unknown>;
  del?: string[];
  result: T;
}

/**
 * 在同一个 IDB 事务里读取少量键并同步决定 put/delete。
 * callback 必须是同步纯计算：IndexedDB 在等待另一个异步任务时会自动提交事务。
 * 相册分片用它保证“单张 + 小索引”跨标签页也不会互相覆盖。
 */
export async function idbAtomicUpdate<T>(
  keys: string[],
  update: (values: Record<string, unknown>) => IdbAtomicMutation<T>,
): Promise<T> {
  const db = await openDb();
  return committedTransaction(db, 'readwrite', (store, abort) => {
    const values: Record<string, unknown> = {};
    const uniqueKeys = [...new Set(keys)];
    let pending = uniqueKeys.length;
    let result: T | undefined;

    const apply = () => {
      try {
        const mutation = update(values);
        result = mutation.result;
        for (const [key, value] of Object.entries(mutation.set || {})) store.put(value, key);
        for (const key of new Set(mutation.del || [])) store.delete(key);
      } catch (error) {
        abort(error);
      }
    };

    if (!pending) {
      apply();
    }
    for (const key of uniqueKeys) {
      const req = store.get(key);
      req.onsuccess = () => {
        values[key] = req.result;
        pending--;
        if (pending === 0) apply();
      };
      req.onerror = () => abort(req.error || new Error(`idb-read-failed:${key}`));
    }
    return () => result as T;
  });
}

// 二三三批·全库导出（0719备份完整性审计）：kv store 全部键值一次取回，给 exportAllData 用——
// 以前备份只带3个白名单键，收藏室相册(云端那份收藏时已删=唯一副本)/宠物图/奖杯背景全漏，换机=永久丢。
export async function idbDumpAll(): Promise<Record<string, unknown>> {
  const db = await openDb();
  return committedTransaction(db, 'readonly', store => {
    const kReq = store.getAllKeys();
    const vReq = store.getAll();
    return () => {
      const keys = kReq.result;
      const vals = vReq.result;
      if (keys && vals) {
        const out: Record<string, unknown> = {};
        keys.forEach((k, i) => { out[String(k)] = vals![i]; });
        return out;
      }
      throw new Error('idb-export-read-unconfirmed');
    };
  });
}

export async function idbDel(key: string): Promise<void> {
  const db = await openDb();
  return committedTransaction(db, 'readwrite', store => {
    store.delete(key);
    return () => undefined;
  });
}
