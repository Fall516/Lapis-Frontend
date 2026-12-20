import { navigateWhenVisible } from './reloadRecovery';

const PROTOCOL = 'pgy-voice-handoff-v1';
const HTTP_SOURCE_HOST = '127.0.0.1';
const HTTPS_TARGET_ORIGIN = 'https://app.example.com';
const TARGET_HASH_KEY = 'pgy-voice-handoff';
const TARGET_RETURN_HASH_KEY = 'pgy-return-hash';
const TARGET_SOURCE_ORIGIN_HASH_KEY = 'pgy-source-origin';
const READY_TO_RECORD_KEY = 'pgy-voice-handoff-ready-v1';
const HANDOFF_TIMEOUT_MS = 2 * 60 * 1000;
const BATCH_SIZE = 40;

// These are the complete app-owned IndexedDB databases. Static assets live in
// CacheStorage and can be re-fetched safely; user data lives only in these DBs.
const APP_DATABASES = ['companion_cache', 'starlight-idb', 'fall-books', 'fall-voices'] as const;

type KeyPath = string | string[] | null;

type DatabaseSchema = {
  name: string;
  version: number;
  stores: Array<{
    name: string;
    keyPath: KeyPath;
    autoIncrement: boolean;
    indexes: Array<{ name: string; keyPath: Exclude<KeyPath, null>; unique: boolean; multiEntry: boolean }>;
  }>;
};

type StoredEntry = { key: IDBValidKey; value: unknown };

type HandoffMessage = {
  protocol?: string;
  nonce?: string;
  type?: string;
  requestId?: number;
  [key: string]: unknown;
};

// doneMessage 可选：语音入口与设置页「一键搬家」入口共用同一条搬运链路，完成话术各说各的。
type StartOptions = { onStatus: (message: string) => void; doneMessage?: string };
type ReceiverOptions = { onError: (message: string) => void };

function readNonceFromHash(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const nonce = params.get(TARGET_HASH_KEY);
  return nonce && /^[a-f0-9]{32}$/i.test(nonce) ? nonce : null;
}

// The mobile site is sometimes exposed on a non-default HTTP port. Carry the
// exact, allow-listed origin to the HTTPS page so it can reply only to the
// page that started this one-time handoff.
function normalizeHttpSourceOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' || url.hostname !== HTTP_SOURCE_HOST) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function readSourceOriginFromHash(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return normalizeHttpSourceOrigin(params.get(TARGET_SOURCE_ORIGIN_HASH_KEY));
}

function restoreHashFromLocation(): string {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const saved = params.get(TARGET_RETURN_HASH_KEY);
  return saved?.startsWith('#') ? saved : '';
}

function makeNonce(): string | null {
  if (!globalThis.crypto?.getRandomValues) return null;
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

function isMessage(value: unknown): value is HandoffMessage {
  return !!value && typeof value === 'object' && (value as HandoffMessage).protocol === PROTOCOL;
}

function schemaFor(db: IDBDatabase): DatabaseSchema {
  return {
    name: db.name,
    version: db.version,
    stores: Array.from(db.objectStoreNames).map((name) => {
      const store = db.transaction(name, 'readonly').objectStore(name);
      return {
        name,
        keyPath: store.keyPath as KeyPath,
        autoIncrement: store.autoIncrement,
        indexes: Array.from(store.indexNames).map((indexName) => {
          const index = store.index(indexName);
          return {
            name: index.name,
            keyPath: index.keyPath as Exclude<KeyPath, null>,
            unique: index.unique,
            multiEntry: index.multiEntry,
          };
        }),
      };
    }),
  };
}

function openSourceDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('idb-open-failed'));
    request.onblocked = () => reject(new Error('idb-blocked'));
  });
}

function readStoreBatch(
  db: IDBDatabase,
  storeName: string,
  afterKey?: IDBValidKey,
): Promise<StoredEntry[]> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readonly');
    const range = afterKey === undefined ? null : IDBKeyRange.lowerBound(afterKey, true);
    const request = transaction.objectStore(storeName).openCursor(range);
    const batch: StoredEntry[] = [];

    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor || batch.length >= BATCH_SIZE) {
        resolve(batch);
        return;
      }
      batch.push({ key: cursor.primaryKey, value: cursor.value });
      cursor.continue();
    };
    request.onerror = () => reject(request.error || new Error('idb-read-failed'));
    transaction.onerror = () => reject(transaction.error || new Error('idb-read-failed'));
  });
}

async function readStoreInBatches(
  db: IDBDatabase,
  storeName: string,
  onBatch: (entries: StoredEntry[]) => Promise<void>,
): Promise<void> {
  let afterKey: IDBValidKey | undefined;
  while (true) {
    const entries = await readStoreBatch(db, storeName, afterKey);
    if (entries.length === 0) return;
    await onBatch(entries);
    if (entries.length < BATCH_SIZE) return;
    afterKey = entries[entries.length - 1].key;
  }
}

async function existingAppDatabases(): Promise<string[]> {
  if (typeof indexedDB.databases === 'function') {
    const databases = await indexedDB.databases();
    const names = new Set(databases.map((database) => database.name).filter((name): name is string => !!name));
    return APP_DATABASES.filter((name) => names.has(name));
  }
  // Older WebKit cannot list databases. Opening an unused named database creates
  // an empty shell only; it never changes or clears any existing user data.
  return [...APP_DATABASES];
}

function readLocalStorage(): Record<string, string> {
  const values: Record<string, string> = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key) values[key] = localStorage.getItem(key) ?? '';
  }
  return values;
}

function failureText(): string {
  return '资料搬家没有完成，原来的HTTP页面和资料都没有改动。请关闭安全网址页后，回来再点一次「一键搬家」重试。';
}

export function isSecureVoiceHandoffTarget(): boolean {
  return window.location.origin === HTTPS_TARGET_ORIGIN && !!readNonceFromHash() && !!readSourceOriginFromHash() && !!window.opener;
}

export function consumeSecureVoiceHandoffReady(): boolean {
  try {
    const raw = sessionStorage.getItem(READY_TO_RECORD_KEY);
    sessionStorage.removeItem(READY_TO_RECORD_KEY);
    const value = raw ? JSON.parse(raw) : null;
    return !!value && typeof value.expiresAt === 'number' && value.expiresAt > Date.now();
  } catch {
    return false;
  }
}

export async function beginSecureVoiceHandoff({ onStatus, doneMessage }: StartOptions): Promise<void> {
  const sourceOrigin = normalizeHttpSourceOrigin(window.location.origin);
  if (!sourceOrigin) {
    onStatus('当前网页地址不能开始搬家。请从Fall的 HTTP 主地址重新打开后再试。');
    throw new Error('unsupported-source');
  }
  const nonce = makeNonce();
  if (!nonce) {
    onStatus('浏览器没有提供安全随机数，暂时无法开始语音接续。');
    throw new Error('nonce-unavailable');
  }

  const targetUrl = new URL(`${HTTPS_TARGET_ORIGIN}${window.location.pathname}${window.location.search}`);
  targetUrl.hash = new URLSearchParams({
    [TARGET_HASH_KEY]: nonce,
    [TARGET_RETURN_HASH_KEY]: window.location.hash,
    [TARGET_SOURCE_ORIGIN_HASH_KEY]: sourceOrigin,
  }).toString();
  const targetWindow = window.open(targetUrl.toString(), '_blank');
  if (!targetWindow) {
    onStatus('安全网址页没有打开。请允许此网页弹出窗口后，再点一次「一键搬家」。');
    throw new Error('popup-blocked');
  }

  await new Promise<void>((resolve, reject) => {
    let started = false;
    let requestId = 0;
    let settled = false;
    const pending = new Map<number, () => void>();
    let timeout: number | null = null;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timeout != null) window.clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      pending.clear();
      if (error) reject(error);
      else resolve();
    };
    // 二四八〇批b：怠速超时，不是总时长上限——重度资料（几个月聊天+图片的 IndexedDB）
    // 整趟搬运可能远超2分钟；只要批次回执还在到达就一直续命，2分钟毫无进展才判死。
    const armTimeout = () => {
      if (timeout != null) window.clearTimeout(timeout);
      timeout = window.setTimeout(() => finish(new Error('handoff-timeout')), HANDOFF_TIMEOUT_MS);
    };
    armTimeout();
    const request = (type: string, payload: Record<string, unknown> = {}) => new Promise<void>((done, fail) => {
      if (targetWindow.closed) {
        fail(new Error('target-closed'));
        return;
      }
      const id = ++requestId;
      pending.set(id, done);
      targetWindow.postMessage({ protocol: PROTOCOL, nonce, type, requestId: id, ...payload }, HTTPS_TARGET_ORIGIN);
    });
    const transfer = async () => {
      onStatus('正在同一台设备接续本机资料…');
      await request('storage', { values: readLocalStorage() });
      const databaseNames = await existingAppDatabases();
      for (const databaseName of databaseNames) {
        const db = await openSourceDatabase(databaseName);
        try {
          const schema = schemaFor(db);
          await request('database-start', { schema });
          for (const store of schema.stores) {
            await readStoreInBatches(db, store.name, async (entries) => {
              await request('database-batch', { database: schema.name, store: store.name, entries });
            });
          }
          await request('database-finish', { database: schema.name });
        } finally {
          db.close();
        }
      }
      await request('complete');
      onStatus(doneMessage || '安全页已接续原资料；请在新页面再点一次麦克风开始录音');
      finish();
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== HTTPS_TARGET_ORIGIN || event.source !== targetWindow || !isMessage(event.data)) return;
      const message = event.data;
      if (message.nonce !== nonce) return;
      if (message.type === 'ready' && !started) {
        started = true;
        void transfer().catch(() => finish(new Error('handoff-transfer-failed')));
        return;
      }
      if (message.type === 'ack' && typeof message.requestId === 'number') {
        const done = pending.get(message.requestId);
        if (done) {
          pending.delete(message.requestId);
          armTimeout();
          done();
        }
        return;
      }
      if (message.type === 'error') finish(new Error('handoff-target-failed'));
    };
    window.addEventListener('message', onMessage);
  }).catch((error) => {
    onStatus(failureText());
    throw error;
  });
}

function ensureStore(db: IDBDatabase, upgradeTransaction: IDBTransaction, store: DatabaseSchema['stores'][number]): IDBObjectStore {
  const objectStore = db.objectStoreNames.contains(store.name)
    ? upgradeTransaction.objectStore(store.name)
    : db.createObjectStore(store.name, {
      ...(store.keyPath == null ? {} : { keyPath: store.keyPath }),
      autoIncrement: store.autoIncrement,
    });
  for (const index of store.indexes) {
    if (!objectStore.indexNames.contains(index.name)) {
      objectStore.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry });
    }
  }
  return objectStore;
}

function prepareTargetDatabase(schema: DatabaseSchema): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(schema.name, schema.version);
    request.onupgradeneeded = () => {
      const transaction = request.transaction;
      if (!transaction) return;
      for (const store of schema.stores) ensureStore(request.result, transaction, store);
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error || new Error('idb-target-open-failed'));
    request.onblocked = () => reject(new Error('idb-target-blocked'));
  });
}

function writeTargetBatch(database: string, storeName: string, entries: StoredEntry[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const openRequest = indexedDB.open(database);
    openRequest.onsuccess = () => {
      const db = openRequest.result;
      try {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        for (const entry of entries) {
          if (store.keyPath == null) store.put(entry.value, entry.key);
          else store.put(entry.value);
        }
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => { db.close(); reject(transaction.error || new Error('idb-target-write-failed')); };
        transaction.onabort = () => { db.close(); reject(transaction.error || new Error('idb-target-write-failed')); };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
    openRequest.onerror = () => reject(openRequest.error || new Error('idb-target-open-failed'));
  });
}

function postToSource(source: Window, sourceOrigin: string, nonce: string, message: Record<string, unknown>): void {
  source.postMessage({ protocol: PROTOCOL, nonce, ...message }, sourceOrigin);
}

export function installSecureVoiceHandoffReceiver({ onError }: ReceiverOptions): () => void {
  const nonce = readNonceFromHash();
  const sourceOrigin = readSourceOriginFromHash();
  const source = window.opener;
  if (!nonce || !sourceOrigin || !source || window.location.origin !== HTTPS_TARGET_ORIGIN) return () => {};

  const schemas = new Map<string, DatabaseSchema>();
  const fail = () => {
    onError('资料接续没有完成。原来的HTTP页面和资料仍保持不动，请返回后重试。');
    postToSource(source, sourceOrigin, nonce, { type: 'error' });
  };
  const acknowledge = (requestId: unknown) => {
    if (typeof requestId === 'number') postToSource(source, sourceOrigin, nonce, { type: 'ack', requestId });
  };
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== sourceOrigin || event.source !== source || !isMessage(event.data)) return;
    const message = event.data;
    if (message.nonce !== nonce) return;
    const execute = async () => {
      if (message.type === 'storage') {
        const values = message.values;
        if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('invalid-storage');
        for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
          if (typeof value !== 'string') throw new Error('invalid-storage');
          localStorage.setItem(key, value);
        }
      } else if (message.type === 'database-start') {
        const schema = message.schema as DatabaseSchema;
        if (!schema || !APP_DATABASES.includes(schema.name as typeof APP_DATABASES[number]) || !Array.isArray(schema.stores)) throw new Error('invalid-schema');
        await prepareTargetDatabase(schema);
        schemas.set(schema.name, schema);
      } else if (message.type === 'database-batch') {
        const database = String(message.database || '');
        const store = String(message.store || '');
        const entries = message.entries;
        const known = schemas.get(database);
        if (!known?.stores.some((item) => item.name === store) || !Array.isArray(entries) || entries.length > BATCH_SIZE) throw new Error('invalid-batch');
        await writeTargetBatch(database, store, entries as StoredEntry[]);
      } else if (message.type === 'database-finish') {
        if (!schemas.has(String(message.database || ''))) throw new Error('invalid-finish');
      } else if (message.type === 'complete') {
        const returnHash = restoreHashFromLocation();
        sessionStorage.setItem(READY_TO_RECORD_KEY, JSON.stringify({ expiresAt: Date.now() + 5 * 60 * 1000 }));
        postToSource(source, sourceOrigin, nonce, { type: 'ack', requestId: message.requestId });
        window.setTimeout(() => {
          history.replaceState(history.state, '', `${window.location.pathname}${window.location.search}${returnHash}`);
          void navigateWhenVisible();
        }, 0);
        return;
      } else {
        throw new Error('invalid-message');
      }
      acknowledge(message.requestId);
    };
    void execute().catch(fail);
  };
  window.addEventListener('message', onMessage);
  postToSource(source, sourceOrigin, nonce, { type: 'ready' });
  return () => window.removeEventListener('message', onMessage);
}
