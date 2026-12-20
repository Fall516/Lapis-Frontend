import { hasPrivateFirstHandoff, PRIVATE_FIRST_HANDOFF_KEY, updatePrivateFirstHandoffTransaction, type PrivateFirstHandoffIdentity } from './privateFirstHandoff.ts';
// 聊天消息统一存一个库 'companion_cache'（沿用存量库名），不再按角色分库。
// 每条消息自带 aiId/roomId，显示时在内存里按角色/群聊过滤即可——
// 这样切角色/进出群聊都不会丢记录（之前按角色切库导致群聊和其他角色的记录读不回来）。
import { supabase } from './supabase';
import { committedIdbWork, registerIdbResumeProbe } from './idbTransactionLifecycle1014.ts';
import { idbGet, idbSetMany, idbDel, idbDumpAll } from './idbStore';
import { listBooks, getBook, restoreBooks } from './bookStore';
import { restoreSharedReadingBackup } from './sharedReadingBackupRestore.ts';
import { listVoices, saveVoices, type VoiceNote } from './voiceStore';
import { rebuildImportedMemoryDerivatives } from './memoryV2';
import { captureExistingLegacyIds, MEMORY_BRAIN_TABLES, restoreMemoryBrain } from './memoryRestore';
import { reportStorageFailure } from './storageFailure';
import {
  SETTINGS_SHADOW_ARMED_IDB_KEY,
  SETTINGS_SHADOW_IDB_KEY,
  markSettingsArchiveExternallyWritten,
  getLastExternalArchiveWriteAt,
} from './settingsArchiveGuard';
import {
  runDurableMessageRestore, runRawBackupMessageRestore,
  type DurableMessageRestoreResult, type RawBackupMessageRestoreResult,
} from './messageRestore';
import { restoreBackupSettings } from './backupSettingsRestore';
import { beginSettingsRestore } from './settingsRestoreGate';
import { serializeBackupToParts } from './backupSerialize';
import { isDisposablePageCacheKey, isLocalOnlyBackupKey, isChatDeviceStateKey } from './backupPolicy';
import { chunkRowsByJsonBytes, retryTransientResult, runWithConcurrency } from './importBatch';
import { beginBackupExport, linkExportAbort, type BackupExportRun } from './backupExportRun';
import { readServerBackupFiles } from './serverBackupRead';
import { readOmbreBackupMemories } from './ombreBackupRead';
import { readCloudBackup } from './cloudBackupRead';
import { readWorkbenchOriginals, prepareWorkbenchOriginalsRestore, finishWorkbenchOriginalsRestore } from './workbenchOriginalsBackup';
import { ensureServerFileRestoreProtocol, prepareServerRestoreRequest, readServerRestoreResponse, restoreServerFileBatches, restoreServerWorkbench } from './serverRestoreTransport';
import { captureConnectionSettings } from './connectionBackup';
import { captureRoleArchive, mergeRoleArchiveIntoPersisted, roleIdsFromPersisted } from './roleBackup';
import { getAppAccessKey } from './appKey';
import type { Message } from '../types';

// 二三三批·录音进备份用：Blob↔base64（声音瞬间纯本机零云端，不进包=换机永久丢）
const blobToB64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

const DB_VERSION = 2; // v2: messages 加 timestamp 索引（启动只读最近N条，不再整库搬进内存冻住输入框）
const FIXED_DB = 'companion_cache';

// The chat store supplies its existing authority/tombstone view. Search reads
// share that view rather than creating a separate expiry or delivery ledger.
let messageReadable: (message: Message) => boolean = () => true;
export function setCacheMessageReadFilter(filter: (message: Message) => boolean): void { messageReadable = filter; }

let _dbInstance: IDBDatabase | null = null;
let _dbOpenPromise: Promise<IDBDatabase> | null = null;
let _dbOpenGeneration = 0;

function retireCacheConnection(db: IDBDatabase): void {
  if (_dbInstance === db) {
    _dbInstance = null;
    _dbOpenPromise = null;
    _dbOpenGeneration += 1;
  }
  try { db.close(); } catch { /* Commit remains unconfirmed; preserve original rows. */ }
}
registerIdbResumeProbe({ current: () => _dbInstance, store: 'settings', retire: retireCacheConnection });

// 导出/导入时要一并 dump 的 Supabase 表（记忆 + 所有功能数据 = 真正的"记忆与内容"，云端真相源）。
// 注意：Ombre Brain 的 grow/hold 记忆在本地服务里、不在 Supabase，需单独备份 ./ombre-data。
// 【不进备份】的表(设备遥测/临时，量大价值低，是导出慢的元凶)：
//   app_usage(手机使用记录,外部程序每几分钟灌一条,实测27万条)、pending_messages(未送达通知,会堆积)。
//   这些重装丢了也无所谓，不备份=导出快很多、文件小很多。roam_sessions 含API密钥,必须排除。
const SUPABASE_BACKUP_TABLES = [
  'companion_memory', 'memory_events', 'memory_items_v2', 'memory_sources_v2', 'memory_links_v2', 'memory_continuity_cards',
  'module_summaries', 'companion_state',
  'companion_wallet', 'companion_wishlist', 'wallet_transactions',
  'diary_entries', 'mood_entries', 'todo_items', 'pomodoro_records', 'song_requests',
  'dream_records', 'daily_qa', 'mumble_entries', 'shared_reading', 'reading_notes',
  'countdown_items', 'blind_poems', 'doi_diary', 'pet_state',
  // 二六八批·补漏(用户0720"新功能有没有跟着备份")：这三张真实用户数据表一直没进备份,换机/清缓存就丢——
  // concerns(牵挂)/time_capsules(月度胶囊)/forum_posts(机社交论坛)。auto_wake_config(唤醒/漫游配置)也带上。
  'concerns', 'time_capsules', 'forum_posts', 'auto_wake_config',
  // 角色节奏是自动唤醒/主动互动的持久设置；新增功能后必须与角色配置一起跨设备恢复。
  'role_rhythm',
  // 三八〇批·人格证据库上云（跨设备同步），备份跟上：payload 即整条原件。
  'persona_materials',
  // 八二一批·补漏(八一〇批审计§四移交)：memory_guard_config(质检配置)与 companion_inventory(角色资产账,现空)
  // 一直没进备份；session_log 旧注释称"启动诊断日志"，实查是2026-06时期真实聊天史(~2,400行)=记忆资产，
  // 一并纳入。app_usage/pending_messages 仍按原设计排除（见上方注释）。
  'memory_guard_config', 'session_log', 'companion_inventory',
  // 一一一〇批·人格变化证据差分账：persona_values 每次变化的前后快照+缘由+依据(可回退)，成长史=资产。
  // 每角色恒≤80行(写入时修剪)，文本主键前端生成——恢复时整行原样插回，无自增序列可错位。
  'persona_evolution_log',
];

// 这些表都引用当前数据库生成的 UUID，不能把另一座库的旧 UUID 去掉后并行乱序写入。
// 恢复 companion_memory + memory_events 后由 rebuildImportedMemoryDerivatives 在当前库重建。
const DERIVED_MEMORY_RESTORE_TABLES = new Set<string>(MEMORY_BRAIN_TABLES);

// 分页拉全表（Supabase 单次最多 1000 行）。
// 四二六〇批·提速(用户0813"备份太慢")：旧法=探针1行→首页(带count)→余页并行，每表三轮网络往返；
// 现在探针与计数合并成一次 range(0,0)+count 请求，再全部页一波并行——每表两轮定音。
// embedding 剥离策略原样(二六八批：每行~12KB向量是文件巨大/导出慢的元凶，导入后 embedBackfill
// 自动重嵌，检索一点不丢，与服务器 GitHub 备份 chatBackup 同一策略)。
// colsOverride：导入侧去重建指纹时用——只拉指纹需要的列，别把整表内容再拖下来一遍。
async function dumpTable(table: string, colsOverride?: string, pageConcurrency = 0): Promise<any[]> {
  const pageSize = 1000;
  // 四五二〇批：探针恒全列采样（只拉1行，count 与投影无关）——列检测始终看得到 id，
  // 供下方「有 id 才排序」判定；数据页仍按 cols 投影，指纹四列路不会多拖正文。
  const probe = await retryTransientResult(
    () => supabase.from(table).select('*', { count: 'exact' }).range(0, 0),
    (result: any) => result?.error,
  );
  if (probe.error) throw probe.error;
  const sample: any = probe.data?.[0];
  if (!sample) return [];
  const cols = colsOverride || ('embedding' in sample ? Object.keys(sample).filter((c) => c !== 'embedding').join(',') : '*');
  // 四五二〇批(领任务板T5，kbroot3700复审4260留档账㊀)：PostgREST 不保证无序分页的页间稳定，
  // 并发写入窗口内理论可重可漏。表有 id 就显式升序（排序列不必在 select 投影里，指纹路同样受益），
  // 与服务器侧 memoryBackupStream 同款守卫；无 id 表保持旧姿势零触碰——硬加会让该表查询报错，
  // 被 laneCloud 的按表 try/catch 静默跳过=整表从备份消失，比乱序风险严重得多。
  const orderById = 'id' in sample;
  const pageQuery = (from: number) => {
    let q = supabase.from(table).select(cols).range(from, from + pageSize - 1);
    if (orderById) q = q.order('id', { ascending: true });
    return q;
  };
  const all: any[] = [];
  const total = probe.count;
  if (typeof total === 'number' && Number.isFinite(total)) {
    const offsets: number[] = [];
    for (let from = 0; from < total; from += pageSize) offsets.push(from);
    // 导出默认仍让全部页并行；导入去重会显式给上限，防大表和多表同时把手机/中继塞满。
    const pages = pageConcurrency > 0
      ? await runWithConcurrency(offsets, pageConcurrency, (from) => retryTransientResult(
          () => pageQuery(from),
          (result: any) => result?.error,
        ))
      : await Promise.all(offsets.map((from) => retryTransientResult(
          () => pageQuery(from),
          (result: any) => result?.error,
        )));
    for (const r of pages) { if (r.error) throw r.error; if (r.data) all.push(...r.data); }
    return all;
  }
  // count 拿不到的兜底：串行翻页到短页为止（绝不静默丢尾页）
  for (let from = 0; ; from += pageSize) {
    const r = await retryTransientResult(
      () => pageQuery(from),
      (result: any) => result?.error,
    );
    if (r.error) throw r.error;
    const rows = r.data || [];
    all.push(...rows);
    if (rows.length < pageSize) return all;
  }
}

function dbName(): string {
  return FIXED_DB;
}

/** 兼容旧调用：消息库不再按角色切换（消息用 aiId/roomId 字段区分），此函数现为空操作。 */
export function setCacheAi(_aiId: string): void {
  /* no-op：统一单库，避免切库丢记录 */
}

/**
 * 清空本地缓存库（聊天记录等）。关键：用真正的库名 FIXED_DB('companion_cache')——
 * 之前"清除数据"写死成 'companion-cache'(连字符)，名字对不上，聊天记录其实没被删干净。
 * 先关掉占用的连接再删，避免 deleteDatabase 被阻塞；带超时兜底，绝不卡住清除流程。
 */
export function clearLocalCacheDB(): Promise<void> {
  return new Promise((resolve) => {
    _dbOpenGeneration += 1;
    _dbOpenPromise = null;
    try { _dbInstance?.close(); } catch { /* ignore */ }
    _dbInstance = null;
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    try {
      const req = indexedDB.deleteDatabase(FIXED_DB);
      req.onsuccess = finish;
      req.onerror = finish;
      req.onblocked = finish; // 有别的标签页占着也别卡死，刷新后系统会回收
    } catch { finish(); }
    setTimeout(finish, 1500); // 兜底：万一回调都不触发也放行
  });
}

function openDB(): Promise<IDBDatabase> {
  if (_dbInstance) return Promise.resolve(_dbInstance);
  if (_dbOpenPromise) return _dbOpenPromise;
  const generation = ++_dbOpenGeneration;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const started = Date.now();
    let settled = false;
    const deadline = setTimeout(() => fail(new Error('idb-open-timeout: connection-unconfirmed')), 15_000);
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (_dbOpenGeneration === generation) _dbOpenPromise = null;
      reject(error);
    };
    // Keep v2 during the compatibility rollout. A future additive index
    // upgrade may close this page's old connection; reopen the existing schema
    // on VersionError instead of making a still-open page unable to save.
    const attempt = (version?: number) => {
      let req: IDBOpenDBRequest;
      try { req = version === undefined ? indexedDB.open(dbName()) : indexedDB.open(dbName(), version); }
      catch (error) { fail(error); return; }
      req.onupgradeneeded = () => {
        // The retry is only for an existing newer database. If someone deleted
        // it meanwhile, do not silently replace the original with an empty DB.
        if (settled || generation !== _dbOpenGeneration || version === undefined) { req.transaction?.abort(); return; }
        const db = req.result;
        if (!db.objectStoreNames.contains('messages')) {
          db.createObjectStore('messages', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('cache')) {
          db.createObjectStore('cache', { keyPath: 'key' });
        }
        // v2：给 messages 加 timestamp 索引，支持"只读最近N条"。升级事务里拿已存在的 store。
        try {
          const ms = req.transaction!.objectStore('messages');
          if (!ms.indexNames.contains('ts')) ms.createIndex('ts', 'timestamp');
        } catch { /* 索引建不上就退回全量路径，不挡开库 */ }
      };
      req.onsuccess = () => {
        if (settled || generation !== _dbOpenGeneration) {
          req.result.close(); fail(new Error('idb-open-superseded')); return;
        }
        if (Date.now() - started >= 15_000) {
          req.result.close(); fail(new Error('idb-open-timeout: connection-unconfirmed')); return;
        }
        // Accept additive indexes, not a destructive or incompatible schema.
        try {
          const db = req.result;
          if (db.version > DB_VERSION) {
            const tx = db.transaction(['messages', 'settings', 'cache'], 'readonly');
            const messages = tx.objectStore('messages');
            if (messages.keyPath !== 'id' || tx.objectStore('settings').keyPath !== 'key'
              || tx.objectStore('cache').keyPath !== 'key'
              || messages.index('ts').keyPath !== 'timestamp'
              || messages.index('ts').unique) throw new Error('本机数据库结构不兼容，请保留当前页面和数据');
          }
        } catch (error) { req.result.close(); fail(error); return; }
        settled = true;
        clearTimeout(deadline);
        const db = req.result;
        _dbInstance = db;
        db.onclose = () => {
          if (_dbInstance === db) { _dbInstance = null; _dbOpenPromise = null; _dbOpenGeneration += 1; }
        };
        // 二五八批·探子HIGH-2：别的标签页/新版本要升级库时主动放手——以前不注册这个，
        // 老标签页攥着旧连接，新标签页的 open 永久 blocked(Promise不settle)，聊天读写整个静默冻结。
        db.onversionchange = () => retireCacheConnection(db);
        resolve(db);
      };
      req.onerror = () => {
        if (!settled && generation === _dbOpenGeneration && version !== undefined && req.error?.name === 'VersionError') { attempt(); return; }
        fail(req.error);
      };
      // 升级被老连接挡住：明确拒绝而不是永久挂起，调用方的 catch/兜底路径能接手
      req.onblocked = () => fail(new Error('idb-blocked：数据库被其他标签页占用，请关闭其他标签页/旧窗口后重试'));
    };
    attempt(DB_VERSION);
  });
  _dbOpenPromise = pending;
  void pending.catch(() => { if (_dbOpenPromise === pending) _dbOpenPromise = null; });
  return pending;
}

export async function cacheGet<T>(store: string, key: string): Promise<T | undefined> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    const tx = create(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result?.value ?? req.result);
    req.onerror = () => reject(req.error);
  }, retireCacheConnection);
}

export async function cacheHasPrivateFirstHandoff(identity: PrivateFirstHandoffIdentity): Promise<boolean> {
  const book = await cacheGet('cache', PRIVATE_FIRST_HANDOFF_KEY);
  return hasPrivateFirstHandoff(book, identity, Date.now());
}

export async function cacheUpdatePrivateFirstHandoff(action: 'issue' | 'consume', identity: PrivateFirstHandoffIdentity,
  wal?: { value: unknown }): Promise<boolean> {
  const db = await openDB();
  return committedIdbWork<boolean>(db, (create, resolve, reject) => {
    updatePrivateFirstHandoffTransaction(create('cache', 'readwrite'), action, identity, resolve, reject, wal);
  }, retireCacheConnection);
}

/** Existing, committed chat originals always win over a late preparation. */
export async function cacheAddPrivateChatOriginal(requestId: string, value: unknown): Promise<void> {
  const db = await openDB();
  return committedIdbWork<void>(db, (create, resolve, reject) => {
    const tx = create('cache', 'readwrite');
    tx.objectStore('cache').add({ key: `pending-chat-payload:${requestId}`, value });
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Private chat original was not committed'));
  }, retireCacheConnection);
}

export async function cacheSet(store: string, key: string, value: any, beforeWrite?: () => boolean): Promise<void> {
  if (beforeWrite && !beforeWrite()) return;
  let db: IDBDatabase;
  try { db = await openDB(); }
  catch (error) {
    reportStorageFailure(error, store === 'messages' ? '聊天记录' : '本机缓存', { backend: 'indexedDB' });
    throw error;
  }
  try {
    await committedIdbWork<void>(db, (create, resolve, reject) => {
    // A forget authority may have arrived while IndexedDB was opening. Once the
    // write transaction exists, later message deletes are serialized behind it.
    if (beforeWrite && !beforeWrite()) { resolve(); return; }
    const tx = create(store, 'readwrite');
    tx.objectStore(store).put(store === 'messages' ? value : { key, value });
    let settled = false;
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    tx.onerror = tx.onabort = () => {
      if (settled) return;
      settled = true;
      const error = tx.error || new Error('本机存储事务已中止，请重试');
      reject(error);
    };
    }, retireCacheConnection);
  } catch (error) {
    reportStorageFailure(error, store === 'messages' ? '聊天记录' : '本机缓存', { backend: 'indexedDB' });
    throw error;
  }
  if (store === 'messages' && (!beforeWrite || beforeWrite())) cacheNotifyMessagesPersisted([value]);
}

/**
 * 消息确认落盘后的既有旁路。事务恢复也复用这一处：人格证据保持原语义；共同活动账仍由
 * memoryV2 的14天闸有界补写，不会把多年GitHub历史批量灌进统一记忆。
 */
export function cacheNotifyMessagesPersisted(values: unknown[]): void {
  for (const value of values) {
    if (!value || (value as any).role !== 'user' && (value as any).role !== 'assistant') continue;
    if ((value as any).role === 'assistant') {
      void import('./personalityLibrary').then((p) => p.harvestPersonalityMessage(value as Message)).catch(() => { /* 本地人格资料旁路失败不影响聊天 */ });
    }
    void Promise.all([import('./memoryV2'), import('../stores/appStore')]).then(([mv2, appMod]) => {
      const m = value as any;
      let aiIds: string[] = [];
      if (m.roomId) {
        const room = appMod.useAppStore.getState().rooms.find((r) => r.id === m.roomId);
        // 群聊是所有在场成员共同经历：不只记“自己说的”，也要记得别人刚刚在群里说过什么。
        aiIds = room?.memberIds?.length ? room.memberIds : [m.aiId || appMod.useAppStore.getState().currentAiId || 'companion'];
      } else {
        aiIds = [m.aiId || appMod.useAppStore.getState().currentAiId || 'companion'];
      }
      return mv2.recordMessageActivity(m, aiIds);
    }).catch(() => { /* V2旁路失败绝不影响聊天落盘 */ });
  }
}

async function commitMissingMessages(rows: Message[]): Promise<{ inserted: Message[]; existing: number }> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    const tx = create('messages', 'readwrite');
    const store = tx.objectStore('messages');
    const inserted: Message[] = [];
    let existing = 0;
    let cursor = 0;
    let settled = false;
    const rejectOnce = (reason: unknown) => {
      if (settled) return;
      settled = true;
      reject(reason instanceof Error ? reason : new Error('聊天恢复事务失败'));
    };
    const step = () => {
      if (cursor >= rows.length) return;
      const row = rows[cursor++];
      const getReq = store.get(row.id);
      getReq.onsuccess = () => {
        if (getReq.result !== undefined) { existing += 1; step(); return; }
        // 只用add，不用put：目标盘已有同ID时原件永远优先，旧备份不能覆盖新版本。
        const addReq = store.add(row);
        addReq.onsuccess = () => { inserted.push(row); step(); };
      };
    };
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve({ inserted, existing });
    };
    tx.onerror = () => reportStorageFailure(tx.error, '聊天恢复事务', { backend: 'indexedDB' });
    tx.onabort = () => rejectOnce(tx.error || new Error('聊天恢复事务已回滚'));
    try { step(); } catch (error) {
      try { tx.abort(); } catch { /* onabort负责回传 */ }
      rejectOnce(error);
    }
  }, retireCacheConnection);
}

/** A recovered partial must never overwrite a reply another page already completed. */
export async function cacheInsertMessageIfMissing(row: Message): Promise<void> {
  const { inserted } = await commitMissingMessages([row]);
  cacheNotifyMessagesPersisted(inserted);
}

async function readMessagesByIds(ids: Array<string | number>, fullBackup = false): Promise<Array<Message | undefined>> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    const tx = create('messages', 'readonly');
    const store = tx.objectStore('messages');
    const rows: Array<Message | undefined> = new Array(ids.length);
    let settled = false;
    const rejectOnce = (reason: unknown) => {
      if (settled) return;
      settled = true;
      reject(reason instanceof Error ? reason : new Error('聊天恢复回读失败'));
    };
    // 同一事务里一次排入全部 get，请求仍按 ID 精确回读，但不再等上一条回调后才发下一条。
    // 1.5 万条浏览器级实测 960ms → 247ms；原图内容和最终逐行核验完全保留。
    const readSelected = () => ids.forEach((id, index) => {
      const req = store.get(id);
      req.onsuccess = () => { rows[index] = req.result as Message | undefined; };
      req.onerror = () => rejectOnce(req.error || new Error('聊天恢复回读失败'));
    });
    // 新设备整库恢复后所有磁盘消息都需要核验，逐ID get却会产生数万次浏览器回调。
    // 同一只读事务先count：仅在需要回读的唯一ID数等于整库时用一次getAll。
    // 有任何旧消息仍精确get，避免额外搬入旧图片大库；仍按ID对齐、逐行核验。
    if (fullBackup && ids.length >= 200 && new Set(ids).size === ids.length) {
      const count = store.count();
      count.onerror = () => rejectOnce(count.error || new Error('聊天恢复回读失败'));
      count.onsuccess = () => {
        if (count.result !== ids.length) { readSelected(); return; }
        const all = store.getAll();
        all.onerror = () => rejectOnce(all.error || new Error('聊天恢复回读失败'));
        all.onsuccess = () => {
          const byId = new Map<string | number, Message>((all.result as Message[]).map(row => [row.id, row]));
          ids.forEach((id, index) => { rows[index] = byId.get(id); });
        };
      };
    } else readSelected();
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve(rows);
    };
    tx.onerror = () => rejectOnce(tx.error || new Error('聊天恢复回读失败'));
    tx.onabort = () => rejectOnce(tx.error || new Error('聊天恢复回读已中止'));
    // 空列表不会由当前调用路径传入；保留直接完成语义供未来复用。
    if (ids.length === 0) resolve(rows);
  }, retireCacheConnection);
}

/** GitHub/文件恢复共用：磁盘判重 → 单事务add → 精确回读；此函数本身不提前改页面。 */
export async function cacheRestoreMessagesDurably(values: unknown[]): Promise<DurableMessageRestoreResult> {
  return runDurableMessageRestore(values, {
    commitMissing: commitMissingMessages,
    readByIds: readMessagesByIds,
  });
}

// 一一八〇批·整库恢复守恒闸（P0-2 导入路首接）：importAllData 的 messages 恢复专用驱动。
// 与 commitMissingMessages 同一守恒语义（只add不put），面向整库万行级备份做两点适配：
// ①同一 readwrite 事务里先 getAllKeys 建"已有ID"集再逐行判缺——万行恢复不用发两倍请求，
//   且判缺与写入在同一笔事务里，不存在别的写入插队的窗口；
// ②行保持备份原样（raw），不经 Message 白名单归一化——整库备份要求逐字节保真回家
//  （远古数组content行、未来新字段都原样落盘，与老 put 路的包容度持平）。
// 任何一行写失败=整笔事务回滚，绝无"前半批已入库后半批丢了"的部分提交。
async function commitMissingMessagesRaw(rows: Array<Record<string, unknown>>): Promise<{ inserted: Array<Record<string, unknown>>; existing: number }> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    const tx = create('messages', 'readwrite');
    const store = tx.objectStore('messages');
    const inserted: Array<Record<string, unknown>> = [];
    let existing = 0;
    let settled = false;
    const rejectOnce = (reason: unknown) => {
      if (settled) return;
      settled = true;
      reject(reason instanceof Error ? reason : new Error('整库聊天恢复事务失败'));
    };
    const keysReq = store.getAllKeys();
    keysReq.onsuccess = () => {
      try {
        const have = new Set<IDBValidKey>(keysReq.result);
        for (const row of rows) {
          const key = row.id as IDBValidKey;
          if (have.has(key)) { existing += 1; continue; }
          store.add(row); // 只add不put：磁盘已有同ID时本机原件永远优先，旧备份不能覆盖
          inserted.push(row);
        }
      } catch (error) {
        try { tx.abort(); } catch { /* onabort负责回传 */ }
        rejectOnce(error);
      }
    };
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve({ inserted, existing });
    };
    tx.onerror = () => reportStorageFailure(tx.error, '整库聊天恢复事务', { backend: 'indexedDB' });
    tx.onabort = () => rejectOnce(tx.error || new Error('整库聊天恢复事务已回滚'));
  }, retireCacheConnection);
}

/**
 * 整库备份（importAllData）恢复聊天消息：判缺→只add→回读核验。
 * 本机已有的消息（含图片原件、editMessage 后的新正文）绝不被备份里的旧版本覆盖；
 * 备份里本机缺的行原样补回。返回计数供导入结果如实展示。
 */
export async function cacheImportBackupMessages(items: unknown[]): Promise<RawBackupMessageRestoreResult> {
  return runRawBackupMessageRestore(items, {
    commitMissingRaw: commitMissingMessagesRaw,
    readByIds: (ids) => readMessagesByIds(ids, true),
  });
}

export async function cacheGetAll<T>(store: string): Promise<T[]> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    const tx = create(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }, retireCacheConnection);
}

/** 按 timestamp 索引倒序取最近 limit 条消息（按时间升序返回）。旧库没索引会抛错→调用方退回全量路径。 */
export async function cacheGetRecentMessages<T>(limit: number): Promise<T[]> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    try {
      const out: T[] = [];
      const tx = create('messages', 'readonly');
      const idx = tx.objectStore('messages').index('ts');
      const req = idx.openCursor(null, 'prev');
      req.onsuccess = () => {
        const cur = req.result;
        if (cur && out.length < limit) { out.push(cur.value); cur.continue(); }
        else resolve(out.reverse());
      };
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  }, retireCacheConnection);
}

export interface ChatSearchScope { aiId?: string; roomId?: string | null } // roomId给了=搜这个群；否则aiId给了=搜与TA的单聊；都不给=全部会话
export interface ConversationMessagePage<T> { items: T[]; hasMore: boolean }

function messageInConversation(message: any, scope: ChatSearchScope): boolean {
  if (scope.roomId) return String(message?.roomId || '') === scope.roomId;
  if (scope.aiId) return !message?.roomId && String(message?.aiId || 'companion') === scope.aiId;
  return true;
}

/**
 * 只取某一个单聊/群聊的一页历史。启动时不再把整座消息库（尤其含旧图片的记录）搬进 JS 内存；
 * 进入会话先拿最新一页，点“查看更早”才继续向前。相同毫秒的一组消息会整组返回，避免分页边界漏消息。
 */
export async function cacheGetConversationMessagesBefore<T>(
  scope: ChatSearchScope,
  beforeTs?: number,
  limit = 160,
): Promise<ConversationMessagePage<T>> {
  const db = await openDB();
  const safeLimit = Math.max(1, Math.min(500, Math.round(limit) || 160));
  return committedIdbWork(db, (create, resolve, reject) => {
    try {
      const newestFirst: T[] = [];
      let boundaryTs: number | null = null;
      const tx = create('messages', 'readonly');
      const idx = tx.objectStore('messages').index('ts');
      const range = typeof beforeTs === 'number' && Number.isFinite(beforeTs)
        ? IDBKeyRange.upperBound(beforeTs, true)
        : null;
      const req = idx.openCursor(range, 'prev');
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { resolve({ items: newestFirst.reverse(), hasMore: false }); return; }
        const message: any = cur.value;
        if (!messageInConversation(message, scope)) { cur.continue(); return; }
        const timestamp = Number(message?.timestamp) || 0;
        if (newestFirst.length < safeLimit || timestamp === boundaryTs) {
          newestFirst.push(message as T);
          if (newestFirst.length === safeLimit) boundaryTs = timestamp;
          cur.continue();
          return;
        }
        // 已遇到目标会话中更老的一条，说明磁盘上确实还有下一页；这一条留给下次读取。
        resolve({ items: newestFirst.reverse(), hasMore: true });
      };
      req.onerror = () => reject(req.error);
    } catch (error) { reject(error); }
  }, retireCacheConnection);
}

/** 回溯专用：按时间索引取该会话从目标气泡起的磁盘全量，不受页面只加载一页历史的限制。 */
export async function cacheGetConversationMessagesFrom<T>(
  scope: ChatSearchScope,
  fromTs: number,
): Promise<T[]> {
  if (!Number.isFinite(fromTs)) return [];
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    try {
      const out: T[] = [];
      const tx = create('messages', 'readonly');
      const idx = tx.objectStore('messages').index('ts');
      const req = idx.openCursor(IDBKeyRange.lowerBound(fromTs), 'next');
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { resolve(out); return; }
        if (messageInConversation(cur.value, scope)) out.push(cur.value as T);
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    } catch (error) { reject(error); }
  }, retireCacheConnection);
}

/** 服务器已确认后才调用：单事务删精确 id，再逐 id 回读确认；失败绝不伪称本地已消除。 */
export async function cacheDeleteMessagesDurably(rawIds: string[]): Promise<number> {
  const ids = [...new Set((rawIds || []).map(String).filter(Boolean))];
  if (!ids.length) return 0;
  const db = await openDB();
  await committedIdbWork<void>(db, (create, resolve, reject) => {
    const tx = create('messages', 'readwrite');
    const store = tx.objectStore('messages');
    for (const id of ids) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('聊天消息删除事务失败'));
    tx.onabort = () => reject(tx.error || new Error('聊天消息删除事务已回滚'));
  }, retireCacheConnection);
  const remaining = await readMessagesByIds(ids);
  const survived = remaining.find((row) => row !== undefined);
  if (survived) throw new Error(`本机仍能读到消息 ${String(survived.id || '').slice(0, 80)}`);
  return ids.length;
}

/** Remove only the exact assistant aliases observed while reading a bounded history page. */
export async function cacheDeleteForgottenPrivateReplies(rows: readonly Message[]): Promise<void> {
  if (!rows.length) return;
  const db = await openDB();
  await committedIdbWork<void>(db, (create, resolve, reject) => {
    const tx = create('messages', 'readwrite');
    const store = tx.objectStore('messages');
    for (const alias of rows) {
      const cid = alias.replyCid?.trim();
      if (!cid || alias.role !== 'assistant' || alias.roomId) continue;
      const read = store.get(alias.id);
      read.onsuccess = () => {
        const current: Message | undefined = read.result;
        if (current?.role === 'assistant' && !current.roomId && current.replyCid?.trim() === cid
          && (current.aiId || 'companion') === (alias.aiId || 'companion')) store.delete(alias.id);
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('聊天消息删除事务失败'));
  }, retireCacheConnection);
}

/** 用户明确清空某个会话时直接删 IndexedDB 全量，不受当前内存只加载一小页的影响。 */
export async function cacheDeleteConversationMessages(scope: ChatSearchScope): Promise<number> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    try {
      let deleted = 0;
      const tx = create('messages', 'readwrite');
      const req = tx.objectStore('messages').openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        if (messageInConversation(cur.value, scope)) {
          cur.delete();
          deleted++;
        }
        cur.continue();
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => resolve(deleted);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    } catch (error) { reject(error); }
  }, retireCacheConnection);
}

/**
 * 群聊共同事件补账专用：按房间取某个时间点之后的本机原消息。
 * 不能复用“全局最近N条”，否则高频单聊会把几天前的群聊挤出候选窗。
 * 走 timestamp 索引倒序游标，最多收2000条/扫描50000条；只读、零模型，不把整库搬进内存。
 */
export async function cacheGetRoomMessagesSince<T>(roomId: string, sinceMs: number, cap = 2000): Promise<T[]> {
  if (!roomId || !Number.isFinite(sinceMs)) return [];
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    try {
      const out: T[] = [];
      let scanned = 0;
      const tx = create('messages', 'readonly');
      const idx = tx.objectStore('messages').index('ts');
      const req = idx.openCursor(IDBKeyRange.lowerBound(sinceMs), 'prev');
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur || out.length >= Math.max(1, Math.min(2000, cap)) || scanned >= 50000) {
          resolve(out.reverse());
          return;
        }
        scanned++;
        const message: any = cur.value;
        if (String(message?.roomId || '') === roomId) out.push(message as T);
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  }, retireCacheConnection);
}

/**
 * 一六四〇批·聊天备份深扫专用：按时间点取**全部会话**在其之后的本机消息（正序）。
 * 备份增量以前只扫内存窗口（冷启约350条）——服务器备份落后超过窗口时，IDB 里更早的正文永远漏推。
 * 走 ts 索引正序游标；cap 封顶（默认6000）+扫描护栏，积压再深也不把整库搬进内存：
 * 超出部分等下一次全量轮（服务器 lastTs 已前移）继续推进，天然自排水直到追平。
 */
export async function cacheGetMessagesSince<T>(sinceMs: number, cap = 6000): Promise<T[]> {
  if (!Number.isFinite(sinceMs)) return [];
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    try {
      const out: T[] = [];
      let scanned = 0;
      const tx = create('messages', 'readonly');
      const idx = tx.objectStore('messages').index('ts');
      const req = idx.openCursor(IDBKeyRange.lowerBound(sinceMs, true), 'next');
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur || out.length >= Math.max(1, Math.min(6000, cap)) || scanned >= 60000) {
          resolve(out);
          return;
        }
        scanned++;
        out.push(cur.value as T);
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  }, retireCacheConnection);
}

/**
 * 分块遍历整库：游标每读 chunkSize 条就断开事务、让出主线程一拍再继续。
 * 把"一口气反序列化几MB(含聊天图片base64)"摊成许多小口——这正是切后台回来输入框点不动的元凶。
 */
// ── 聊天记录关键词搜索（二〇三批·用户0717点名"像微信/QQ搜聊天记录"）──
// 全量历史只在这座 IndexedDB 里（内存只载最近N条），所以搜索必须走这里。用 ts 索引倒序游标**流式**扫：
// 边扫边匹配、命中够数或扫到上限就停，绝不把整库（可能几万条）一次搬进内存。
export interface ChatSearchResult<T> { hits: T[]; scanned: number; done: boolean; nextBeforeTs: number | null }
function msgInScope(m: any, scope: ChatSearchScope): boolean {
  return messageInConversation(m, scope) && messageReadable(m);
}
// 扫一块（自带一个短事务）：从 boundaryTs 往更早方向取最多 chunkSize 条，跳过 skipIds（上一块在同一
// 边界ts上已处理过的），返回这一块的消息、最后时间戳、是否扫到底。二〇四批：分块=每块单独事务，块间让路，
// 不再一口气同步反序列化几万条顶死主线程（复刻了 cacheGetAllChunked 的分片纪律）。
function scanMsgChunk(db: IDBDatabase, boundaryTs: number | null, skipIds: Set<string>, chunkSize: number): Promise<{ items: any[]; lastTs: number | null; exhausted: boolean }> {
  return committedIdbWork(db, (create, resolve, reject) => {
    try {
      const items: any[] = [];
      let lastTs = boundaryTs;
      const tx = create('messages', 'readonly');
      const idx = tx.objectStore('messages').index('ts');
      // 关键修正：upperBound **含界**（false）——排他会把所有 ts 恰等于边界的消息整组跳过（同毫秒连发/流式分片
      // 跨页时漏结果）。含界会重扫边界那一组，靠 skipIds 去掉已处理的，既不漏也不重。
      const range = boundaryTs == null ? null : IDBKeyRange.upperBound(boundaryTs, false);
      const req = idx.openCursor(range, 'prev');
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { resolve({ items, lastTs, exhausted: true }); return; }
        const m: any = cur.value;
        if (m && skipIds.has(String(m.id))) { cur.continue(); return; } // 上一块已处理过的边界消息
        items.push(m);
        lastTs = Number(m?.timestamp) || lastTs;
        if (items.length >= chunkSize) { resolve({ items, lastTs, exhausted: false }); return; }
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  }, retireCacheConnection);
}
export async function cacheSearchMessages<T>(keyword: string, scope: ChatSearchScope, opts?: { limit?: number; scanCap?: number; beforeTs?: number }): Promise<ChatSearchResult<T>> {
  const kw = String(keyword || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(200, opts?.limit ?? 30));
  const scanCap = Math.max(500, Math.min(100000, opts?.scanCap ?? 30000));
  const CHUNK = 1200;
  const db = await openDB();
  const hits: T[] = [];
  let scanned = 0;
  let boundaryTs: number | null = typeof opts?.beforeTs === 'number' ? opts.beforeTs : null;
  let boundaryIds = new Set<string>(); // 当前边界ts上已扫过的id，下一块含界重扫时跳过它们
  while (hits.length < limit && scanned < scanCap) {
    const chunk = await scanMsgChunk(db, boundaryTs, boundaryIds, CHUNK);
    // 二〇四批·自审修🔴：边界必须落在"最后一条**被检查过**的消息"，不能用整块最末(chunk.lastTs)——
    // 凑够limit在块中间break时，块尾那一大截还没检查，若把边界跳到块尾，下一页 upperBound(块尾) 会把
    // 中间那截永久跳过=命中被静默漏掉。这里逐条更新 examinedTs，break/扫完都用它当边界。
    let examinedTs = boundaryTs;
    const examined: any[] = [];
    let brokeEarly = false;
    for (const m of chunk.items) {
      scanned++;
      examinedTs = Number(m?.timestamp) || examinedTs;
      examined.push(m);
      if (msgInScope(m, scope) && typeof m?.content === 'string' && m.content.toLowerCase().includes(kw)) {
        hits.push(m as T);
        if (hits.length >= limit) { brokeEarly = true; break; }
      }
    }
    // 整块扫完且游标到底、又没提前break=真的到头了
    if (chunk.exhausted && !brokeEarly) return { hits: hits.filter(row => messageReadable(row as Message)), scanned, done: true, nextBeforeTs: null };
    const newTs = examinedTs;
    // 维护边界id集（只记**已检查**的、且ts等于新边界的那些）：边界ts没变就并入，变了就重置
    if (newTs === boundaryTs) for (const m of examined) boundaryIds.add(String(m.id));
    else { boundaryIds = new Set(examined.filter((m) => Number(m?.timestamp) === newTs).map((m) => String(m.id))); }
    boundaryTs = newTs;
    if (hits.length >= limit || scanned >= scanCap) return { hits: hits.filter(row => messageReadable(row as Message)), scanned, done: false, nextBeforeTs: boundaryTs };
    await new Promise((r) => setTimeout(r, 0)); // 让路一拍：大库搜索不顶死输入框
  }
  return { hits: hits.filter(row => messageReadable(row as Message)), scanned, done: false, nextBeforeTs: boundaryTs };
}
// 取某条命中前后的上下文（同一会话里按时间近邻各取几条）——点开搜索结果时看前因后果用
export async function cacheGetMessagesAround<T>(centerTs: number, scope: ChatSearchScope, span = 4): Promise<T[]> {
  const db = await openDB();
  const grab = (dir: 'prev' | 'next', excludeCenter: boolean): Promise<T[]> => committedIdbWork(db, (create, resolve, reject) => {
    try {
      const out: T[] = [];
      const tx = create('messages', 'readonly');
      const idx = tx.objectStore('messages').index('ts');
      const range = dir === 'prev' ? IDBKeyRange.upperBound(centerTs, excludeCenter) : IDBKeyRange.lowerBound(centerTs, true);
      const req = idx.openCursor(range, dir);
      let scanned = 0;
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { resolve(out); return; }
        scanned++;
        const m: any = cur.value;
        if (msgInScope(m, scope)) out.push(m as T);
        if (out.length >= span + (dir === 'prev' ? 1 : 0) || scanned >= 3000) { resolve(out); return; }
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  }, retireCacheConnection);
  const [before, after] = await Promise.all([grab('prev', false), grab('next', true)]);
  return [...before.reverse(), ...after].filter(row => messageReadable(row as Message));
}

// 一一八一批：加可选 mapRow 逐行变换——导出剥图用。变换在游标回调里逐行做，
// 原始行（可能带大 base64）从不整库累积，任一时刻内存里只有当前行的原件。
export async function cacheGetAllChunked<T>(store: string, chunkSize = 150, mapRow?: (row: unknown) => T): Promise<T[]> {
  const db = await openDB();
  const out: T[] = [];
  let done = false;
  let lastKey: IDBValidKey | null = null;
  while (!done) {
    await committedIdbWork<void>(db, (create, resolve, reject) => {
      const tx = create(store, 'readonly');
      const range = lastKey != null ? IDBKeyRange.lowerBound(lastKey, true) : null;
      const req = tx.objectStore(store).openCursor(range);
      let n = 0;
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { done = true; resolve(); return; }
        out.push(mapRow ? mapRow(cur.value) : (cur.value as T)); lastKey = cur.key; n += 1;
        if (n >= chunkSize) { resolve(); return; } // 本批到量，歇一拍
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    }, retireCacheConnection);
    if (!done) await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

export async function cacheDelete(store: string, key: string): Promise<void> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    const tx = create(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }, retireCacheConnection);
}

export async function cacheClear(store: string): Promise<void> {
  const db = await openDB();
  return committedIdbWork(db, (create, resolve, reject) => {
    const tx = create(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }, retireCacheConnection);
}

// 读出当前完整的主题底图快照（导出备份/恢复合并共用）：老整包键打底、分字段新键覆盖——
// 还没迁移完的设备也不漏字段。清单直接引用 appStore 导出的 IMG_FIELDS/IMG_EXTRA_FIELDS 常量
// （0717体检：以前这边手抄清单漏了 imagesNight，会清掉夜间专属图，改成同一份真相防再漂移）。
// 动态 import 防循环依赖（appStore 也 import 本文件的 setCacheAi）。
async function readImgSnapshot(): Promise<Record<string, unknown>> {
  const { IMG_FIELDS, IMG_EXTRA_FIELDS, IMG_IDB_KEY, IMG_IDB_PREFIX } = await import('../stores/appStore');
  const snap: Record<string, unknown> = {};
  const legacy = await idbGet<Record<string, unknown>>(IMG_IDB_KEY);
  if (legacy && typeof legacy === 'object') Object.assign(snap, legacy);
  const fields: string[] = [...IMG_FIELDS, ...IMG_EXTRA_FIELDS];
  await Promise.all(fields.map(async (f) => {
    const v = await idbGet(IMG_IDB_PREFIX + f);
    if (v !== undefined) snap[f] = v;
  }));
  return snap;
}

export async function exportAllData(onProgress?: (stage: string) => void, signal?: AbortSignal): Promise<Blob> {
  const exportRun = beginBackupExport(signal);
  try { return await exportAllDataInRun(exportRun, onProgress); }
  catch (error) { exportRun.fail(error); throw error; }
  finally { await exportRun.close(); }
}

async function exportAllDataInRun(exportRun: BackupExportRun, onProgress?: (stage: string) => void): Promise<Blob> {
  if (!getAppAccessKey()) {
    throw new Error('当前网址还没有接入密钥，不能生成完整备份。请先在「设置→系统体检与自愈」填写密钥；旧 HTTP 与现在的 HTTPS 不共用浏览器存储。');
  }
  const db = await openDB();
  const stores = Array.from(db.objectStoreNames);
  const data: Record<string, any> = {
    __backupMeta__: {
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      includesChatMedia: true,
      includesConnectionSettings: true,
      includesServerRoleData: true,
      canonicalOrigin: 'https://app.example.com',
    },
  };
  const tick = (stage: string) => { try { onProgress?.(stage); } catch { /* 进度回调坏了不许影响导出 */ } };

  // 四二六〇批·三车道并行（用户0813直令：全都要备份+太慢太慢）：本机库(IDB/localStorage)、
  // 服务器侧快照、云端 Supabase 走的是互不相干的三条路（磁盘/自家服务器/Supabase 网络），
  // 旧法从上到下串行=总时长三者相加，现在 Promise.all 并行=只等最慢的一条。
  // 车道内部继续保持白名单排除、容错跳过与只补缺语义；聊天图片按用户要求完整随包。
  const laneLocal = async () => {
    // 各 object store 是独立只读事务，可并行；messages 保留 images/image_url/data URL 全部原件。
    // 用户要求的是灾备，图片本体必须能够在新设备原样恢复。
    // exportAllData 最终本来就必须持有完整 messages 数组；旧的 150 条游标分片并不会省内存，
    // 反而每 150 条重开一次事务。浏览器级 1.5 万条实测：433ms → 244ms。
    // 用 IDB 原生 getAll 一笔读完，同时立即启动底图/书/录音车道，避免本机资产彼此排队。
    const storesTask = exportRun.all(stores.map(async (store) => {
      data[store] = await cacheGetAll(store);
    }));

    // 关键：把 localStorage 也一并导出。Fall新增的**角色 / 群聊 / API 连接 / 全部设置 /
    // 记忆折纸参数 / 头像 / 背景 / 页面数据缓存**都存在 localStorage（如 fall-app、companion-data-*），
    // 不导出的话格式化/删浏览器就全丢了（之前删 Chrome 丢的就是这些）。
    const ls: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      // 跳过"页面数据缓存"(<aiId>-data-*)：它们只是 Supabase 数据的本地缓存，进页面可随时重拉。
      // 备份它们会让文件暴涨、并拖慢导出/导入(用户反馈"又大又慢")。真相已在 __supabase__ 里，绝不丢数据。
      if (k && !isDisposablePageCacheKey(k) && !isLocalOnlyBackupKey(k) && !isChatDeviceStateKey(k)) ls[k] = localStorage.getItem(k) ?? '';
    }
    data.__localStorage__ = ls;

    // 用户明确要求「连接与模型」随存档迁移。主档 fall-app 原本已含这些字段，但 localStorage
    // 若曾因容量写败，盘上值会落后于页面当前值；这里直接从实时 store 再抄一份显式快照。
    // 包含 API 地址/密钥、默认模型、角色通道、系统AI主备、生图与TTS；导入时最后覆盖回主档。
    const { useAppStore, serializeLiveAppSettingsForBackup } = await import('../stores/appStore');
    const liveAppState = useAppStore.getState() as any;
    // localStorage 可能因 5MB 配额写败，或刚改完设置尚未完成持久化；整库备份以页面
    // 此刻真正生效的完整 store 为准。取样器与 Zustand partialize 同源，所以逐角色
    // 互动开关、二次折叠、昼夜/按键配色、材质透明度等全部细项都会进入主档。
    ls['fall-app'] = serializeLiveAppSettingsForBackup(liveAppState, ls['fall-app']);
    data.__backupMeta__.includesLiveSettings = true;
    // 主档之外再放一份“此刻页面真正在用”的角色档。localStorage 曾因图片挤满而静默落后，
    // 只抄主档会把新角色/新人设漏掉；独立档同时回写包内主档，老版本恢复器也能读到。
    data.__roleArchive__ = captureRoleArchive(liveAppState);
    const roleMerged = mergeRoleArchiveIntoPersisted(ls['fall-app'], data.__roleArchive__);
    if (roleMerged) ls['fall-app'] = roleMerged;
    data.__connectionSettings__ = captureConnectionSettings(liveAppState);

    // 主题底图/主题方案 2026-07-11 起搬进 IndexedDB(starlight-idb，见 idbStore.ts)——
    // 也要进备份，否则换机/清缓存后恢复会丢背景图和方案。
    // 0717体检起底图在 IDB 里按分字段键存（含角色/群聊大图 __roleImages/__roomImages，
    // localStorage 里的 roles/rooms 已剥图，这份快照就是它们进备份的唯一通道）——
    // 导出时重组成整包放回老键名 'fall-app-images'，新老版本的恢复代码都认得。
    // 二三三批·备份完整性（0719审计实锤三块黑洞）：①starlight-idb 以前只带3个白名单键——收藏室相册
    // (kept-album-images，**收藏时云端那份已删=本机是唯一副本**)/宠物冒险图/奖杯背景/方案墓碑/排版IDB镜像
    // 全漏 ②共读书正文(fall-books)整库漏 ③声音瞬间录音(fall-voices)整库漏。换机=这些资产永久丢。
    // 现在全进包；排除已在 __starlightIdb__/图快照里的键防双份撑大文件。
    const idbTask = (async () => {
      const all = await idbDumpAll();
      const { IMG_FIELDS, IMG_EXTRA_FIELDS, IMG_IDB_KEY, IMG_IDB_PREFIX, collectImgMap } = await import('../stores/appStore');
      const imageSnapshot: Record<string, unknown> = {};
      const legacy = all[IMG_IDB_KEY];
      if (legacy && typeof legacy === 'object') Object.assign(imageSnapshot, legacy);
      for (const field of [...IMG_FIELDS, ...IMG_EXTRA_FIELDS]) {
        const value = all[IMG_IDB_PREFIX + field];
        if (value !== undefined) imageSnapshot[field] = value;
      }
      // IDB 防抖可能比正在显示的 store 慢几百毫秒；导出以实时角色/群聊/用户头像为准，
      // 免得刚改完头像立刻备份时仍装走上一张。
      for (const field of IMG_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(liveAppState, field)) imageSnapshot[field] = liveAppState[field];
      }
      imageSnapshot[IMG_EXTRA_FIELDS[0]] = collectImgMap(liveAppState.roles);
      imageSnapshot[IMG_EXTRA_FIELDS[1]] = collectImgMap(liveAppState.rooms);
      imageSnapshot[IMG_EXTRA_FIELDS[2]] = liveAppState.userProfile?.avatar || '';
      data.__starlightIdb__ = {
        [IMG_IDB_KEY]: imageSnapshot,
        'starlight-theme-schemes': all['starlight-theme-schemes'],
        'weight-data': all['weight-data'],
      };
      const rest: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(all)) {
        if (k === IMG_IDB_KEY || k.startsWith(IMG_IDB_PREFIX) || k === 'starlight-theme-schemes' || k === 'weight-data' || v == null) continue;
        // 四一四〇批：影子副本/武装标记是本设备救援基建的瞬时状态，不是用户资产——
        // 进包=整包设置 JSON 白背一份（MB级）+ 恢复时把 A 机的救援状态灌进 B 机（虽有
        // stamp 判老兜底不会误盖，但根本不该跨机流动）。导出恒排除。
        if (isLocalOnlyBackupKey(k) || k === SETTINGS_SHADOW_IDB_KEY || k === SETTINGS_SHADOW_ARMED_IDB_KEY || isChatDeviceStateKey(k)) continue;
        rest[k] = v;
      }
      data.__starlightIdbAll__ = rest;
    })();
    const bookTask = (async () => {
      const books = await listBooks({ strict: true });
      data.__books__ = books;
    })();
    const voiceTask = (async () => {
      const vs = await listVoices({ strict: true });
      data.__voices__ = await exportRun.all(vs.map(async (v) => ({
        key: v.key, aiId: v.aiId, mime: v.mime, blobType: v.blob.type, duration: v.duration, createdAt: v.createdAt, b64: await blobToB64(v.blob),
      })));
    })();
    await exportRun.all([storesTask, idbTask, bookTask, voiceTask]);
    tick('本机数据已装箱（聊天/设置/头像底图/相册/书/录音）');
  };

  // 九三〇批·备份完整性第二回合（二三三批堵了浏览器侧三黑洞；这回堵服务器侧）：
  // 督促台/续费提醒/工作台三块只活在服务器磁盘上（data/assistant.json、data/renewal-reminders.json、
  // data/workbench/*.json+章节md），浏览器备份一直没带它们——服务器故障/迁移时书稿目标全没且无处找回。
  // 导出时把三块快照进包（__server__）：工作台走私有原件清单，含正文、方案、讨论、评语、材料原文
  // 与完整连接设置；旧公开下载合集只作旧包恢复兼容。服务器不在线、超时或库存存在未归类文件时
  // 整次导出明确失败，绝不再产出一个貌似成功、实际漏掉服务器数据的“全量备份”。恢复侧：importAllData 识别 __server__ 后走
  // /api/server-restore 合并式回灌（接入密钥门禁、只补缺不覆盖，见 importAllData 尾部）。
  // 四二六〇批扩容两块：①files=服务器 data/ 严格分类库存整包（漫游/自动日记/额度线/世界身份/游戏/手机截图/
  // 点歌凭据等用户资产；未知文件会阻断导出），恢复走 part:'files' 只补缺；
  // ②ombreMemories=Ombre 记忆桶的行化镜像（与记忆中心"一键导入"同一 /api/ombre/export-memories 口径）——
  // 随包只读资产：Ombre 有自己的服务器侧管线和 GitHub 周镜像，浏览器恢复**不回灌**它，
  // 防止与 __supabase__ 里已含的 ombre:* 行二次插入；灾备那天这份镜像人可读、也可经记忆中心手动导。
  const laneServer = async () => {
    const grab = async (url: string, asText = false, ms = 8000, method: 'GET' | 'POST' = 'GET'): Promise<any> => exportRun.read(async (parentSignal) => {
      const ctl = new AbortController();
      const detach = linkExportAbort(parentSignal, ctl);
      const t = setTimeout(() => ctl.abort(), ms);
      try {
        const r = await fetch(url, { method, signal: ctl.signal });
        if (!r.ok) throw new Error(`${url} 返回 HTTP ${r.status}`);
        return asText ? await r.text() : await r.json();
      } catch (error: any) {
        // Safari 的 AbortError 只有一句 "Fetch is aborted"，用户根本不知道是哪个接口、卡了多久。
        // 把超时翻译成带接口名和秒数的中文，一眼能定位（服务器 2核2G，data/ 整包哈希+base64 冷读 7 秒起步）。
        if (parentSignal.aborted) throw parentSignal.reason;
        if (error?.name === 'AbortError') throw new Error(`${url} 读取超时（超过 ${Math.round(ms / 1000)} 秒），请稍后重试`);
        throw error;
      } finally { clearTimeout(t); detach(); }
    });
    const server: Record<string, any> = {};
    const [assistant, renewals, wb, srvFiles, ombre] = await exportRun.all([
      grab('/api/server-backup/assistant'),
      grab('/api/server-backup/renewals'),
      exportRun.read((signal) => readWorkbenchOriginals(signal, tick)),
      // 大响应按首字节/空闲/绝对预算读取；正常进展不再被固定60秒全程计时误杀。
      exportRun.read((signal) => readServerBackupFiles(signal, tick)),
      exportRun.read((signal) => readOmbreBackupMemories(signal, tick)),
    ]);
    if (assistant?.backupSchemaVersion !== 1 || !Array.isArray(assistant.tasks) || !Array.isArray(assistant.goals) || !assistant.cfg) throw new Error('督促台完整备份格式不完整，请更新服务端后重试');
    if (renewals?.backupSchemaVersion !== 1 || !Array.isArray(renewals.items)) throw new Error('续费提醒完整备份格式不完整，请更新服务端后重试');
    if (!srvFiles?.ok || !srvFiles?.inventory?.complete || !srvFiles.files || typeof srvFiles.files !== 'object') {
      const unknown = Array.isArray(srvFiles?.inventory?.unknown) ? srvFiles.inventory.unknown.join('、') : '';
      throw new Error(`服务器功能文件库存未通过完整性校验${unknown ? `（未归类：${unknown}）` : ''}`);
    }
    if (!ombre || !Array.isArray(ombre.rows)) throw new Error('Ombre 记忆镜像格式不完整');
    server.assistant = assistant;
    server.renewals = renewals;
    server.files = srvFiles.files;
    server.fileInventory = srvFiles.inventory;
    server.ombreMemories = ombre.rows;
    server.workbenchOriginals = wb;
    data.__server__ = server;
    tick('服务器侧已装箱（督促台/续费/书稿/功能配置/Ombre镜像）');
  };

  // 关键：把 Supabase 的记忆 + 所有功能数据也 dump 进来（这才是真正的"记忆与内容"）。
  // 某张表拉不到（不存在/无权限）就跳过、不挡其它表。并行拉所有表，比逐张快很多。
  const laneCloud = async () => {
    const sb: Record<string, any[]> = {};
    // 快车道把旧的“浏览器→db-proxy→Supabase”每表两轮请求收束为一个流式响应。
    // 只有快车道明确返回“个别表失败”才逐表补洞；门禁拒绝、超时或整口失败直接报错，
    // 不能再偷偷切成十分钟慢路，更不能静默产出缺记忆的“成功备份”。
    // 依据真实收到的数据判断停滞；慢速且持续前进的完整下载不在3分钟时被掐断。
    const payload = await exportRun.read((signal) => readCloudBackup(signal, tick));
    for (const table of SUPABASE_BACKUP_TABLES) {
      if (Array.isArray(payload.tables[table])) sb[table] = payload.tables[table];
    }
    const missing = SUPABASE_BACKUP_TABLES.filter((table) => !Object.prototype.hasOwnProperty.call(sb, table));
    const failed: string[] = [];
    await exportRun.all(missing.map(async (t) => {
      exportRun.throwIfAborted();
      try { sb[t] = await dumpTable(t); } catch { failed.push(t); }
    }));
    if (failed.length) {
      throw new Error(`云端数据有 ${failed.length} 张表读取失败（${failed.join('、')}），没有生成残缺备份，请稍后重试`);
    }
    data.__supabase__ = sb;
    tick('云端记忆与功能数据已拉齐');
  };

  tick('三车道并行装箱：本机 + 服务器 + 云端…');
  await exportRun.all([laneLocal(), laneServer(), laneCloud()]);
  // v3 完整性章只在三车道全部成功后落笔。恢复体检会逐项核对这张清单；
  // 任何中途失败都不会得到一个貌似成功的 Blob，更不会盖 complete=true。
  data.__backupMeta__.complete = true;
  data.__backupMeta__.components = {
    indexedDbStores: stores.slice().sort(),
    localStorageKeys: Object.keys(data.__localStorage__ || {}).sort(),
    supabaseTables: Object.keys(data.__supabase__ || {}).sort(),
    serverParts: Object.keys(data.__server__ || {}).sort(),
    starlightIdbKeys: Object.keys(data.__starlightIdbAll__ || {}).sort(),
    books: Array.isArray(data.__books__) ? data.__books__.length : -1,
    voices: Array.isArray(data.__voices__) ? data.__voices__.length : -1,
  };
  tick('正在写出备份文件…');

  // 四二六〇批·分段序列化：旧法 JSON.stringify(整包) 一口气造一条几十上百MB的巨串，
  // 主线程长卡还要再复制进 Blob=峰值两倍。现在按顶层键分段、大数组按500行切片序列化
  //（backupSerialize.ts 叶子模块，契约测试真跑字节级对照），切片间让主线程喘拍，
  // 碎片数组直接喂 new Blob(parts)——浏览器不必拼出单条巨串。
  // 输出字节与 JSON.stringify(data) 完全一致（紧凑无缩进），导入/体检侧零感知。
  const parts = await serializeBackupToParts(data, exportRun.signal);
  exportRun.throwIfAborted();
  return new Blob(parts, { type: 'application/json' });
}

function ensureImportRoles(rows: any[]): Record<string, string> {
  const roleHints = rows
    .map((r) => ({
      id: String(r.ai_id || '').trim(),
      name: String(r._roleName || '').trim(),
      color: String(r._roleColor || '').trim(),
    }))
    .filter((r) => r.id && r.name);
  if (roleHints.length === 0) return {};

  const key = 'fall-app';
  let saved: any = null;
  try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch { saved = {}; }
  const state = saved && typeof saved === 'object' ? (saved.state || {}) : {};
  const roles = Array.isArray(state.roles) ? [...state.roles] : [{ id: 'companion', name: 'name', color: '#bf8568', transportMode: 'A' }];
  const mapped: Record<string, string> = {};
  let changed = false;

  for (const hint of roleHints) {
    const existing = roles.find((r: any) => r?.name === hint.name || r?.id === hint.id);
    if (existing?.id) {
      mapped[hint.id] = existing.id;
      continue;
    }
    roles.push({ id: hint.id, name: hint.name, color: hint.color || '#8b7cf6', transportMode: 'B' });
    mapped[hint.id] = hint.id;
    changed = true;
  }

  if (changed) {
    const next = { ...saved, state: { ...state, roles, currentAiId: state.currentAiId || roles[0]?.id || 'companion' } };
    localStorage.setItem(key, JSON.stringify(next));
    // 三八五〇批：绕过 persist 适配器直写了主档——必须打外部写标记（刷新时间戳+撤武装），
    // 否则设备上残留的旧影子会在下次启动反盖这里刚写进的角色。
    markSettingsArchiveExternallyWritten();
  }
  return mapped;
}

function normalizeImportedSupabase(data: Record<string, any>): Record<string, any[]> {
  const sb: Record<string, any[]> = {};
  if (data.__supabase__ && typeof data.__supabase__ === 'object') {
    for (const [table, rows] of Object.entries(data.__supabase__)) {
      if (Array.isArray(rows)) sb[table] = rows;
    }
  }

  // 兼容旧迁移包：有些文件把 companion_memory/module_summaries 等 Supabase 表直接放在顶层，
  // 不是放在 __supabase__ 下。导入时把它们收拢进 Supabase 写库路径，别当 IndexedDB store 跳过。
  for (const table of SUPABASE_BACKUP_TABLES) {
    if (!sb[table] && Array.isArray(data[table])) sb[table] = data[table];
  }
  return sb;
}

function stripImportHelperFields(row: any, table = ''): any {
  const c = { ...row };
  // persona_evolution_log uses a stable pel-* text primary key, not an identity column.
  if (table !== 'persona_evolution_log') delete c.id;
  delete c._roleName;
  delete c._roleColor;
  delete c._roleId;
  delete c._sourceFile;
  return c;
}

export async function importAllData(jsonOrData: string | Record<string, any>, onProgress?: (stage: string) => void): Promise<{ imported: number; errors: string[]; warnings?: string[] }> {
  const beforeWrite = getLastExternalArchiveWriteAt();
  const endRestore = beginSettingsRestore();
  try { return await importAllDataDuringRestore(jsonOrData, onProgress); }
  finally {
    endRestore();
    if (getLastExternalArchiveWriteAt() !== beforeWrite) {
      const { settingsRestoredLocally } = await import('./settingsCloudBackup');
      settingsRestoredLocally();
    }
  }
}

async function importAllDataDuringRestore(jsonOrData: string | Record<string, any>, onProgress?: (stage: string) => void): Promise<{ imported: number; errors: string[]; warnings?: string[] }> {
  // 页面确认闸已经为体检解析过一次时直接复用对象；旧调用仍可传字符串。
  // 大包不再在“体检”和“真正导入”各 JSON.parse 一遍。
  const data: Record<string, any> = typeof jsonOrData === 'string' ? JSON.parse(jsonOrData) : jsonOrData;
  const tick = (stage: string) => { try { onProgress?.(stage); } catch { /* 进度回调坏了不许影响恢复 */ } };
  const postServerRestore = async (body: any): Promise<any> => {
    const request = await prepareServerRestoreRequest(body);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), request.timeoutMs);
    try {
      const r = await fetch('/api/server-restore', {
        method: 'POST', headers: request.headers,
        body: request.body, signal: ctl.signal,
      });
      return await readServerRestoreResponse(r);
    } catch (error) {
      if (ctl.signal.aborted) throw new Error('服务器回灌传输超时，本次尚未确认完成；可再次导入补缺');
      throw error;
    } finally { clearTimeout(t); }
  };
  if (data.__server__?.assistant?.backupSchemaVersion === 1 || data.__server__?.renewals?.backupSchemaVersion === 1) {
    const capabilities = await postServerRestore({ part: 'capabilities' });
    if (capabilities?.notificationBackupProtocol !== 1) throw new Error('服务器尚不支持完整提醒配置恢复，请先更新服务端；尚未恢复任何设置');
  }
  if (data.__server__?.files && typeof data.__server__.files === 'object' && Object.keys(data.__server__.files).length) {
    tick('正在确认服务器恢复能力…');
    await ensureServerFileRestoreProtocol(postServerRestore);
  }
  // Full original-byte staging is checked before any settings, IDB or cloud writes.
  const workbenchOriginals = Object.hasOwn(data.__server__ || {}, 'workbenchOriginals')
    ? await prepareWorkbenchOriginalsRestore(data.__server__.workbenchOriginals, postServerRestore, tick) : null;
  const serverWarnings: string[] = [];
  const db = await openDB();
  const stores = Array.from(db.objectStoreNames);
  let imported = 0;
  const errors: string[] = [];
  const importedSupabase = normalizeImportedSupabase(data);
  tick('正在恢复设置与角色…');

  // Settings are validated, committed, read back and applied to live stores as one local transaction.
  // A settings failure rolls back before any cloud/chat recovery starts.
  const heartbeatSync: Array<Promise<string | undefined>> = [];
  imported += await restoreBackupSettings(data, (completion) => { heartbeatSync.push(completion); }, { heartbeatIntent: 'explicit-restore' });

  // 后台调度表会随全量备份恢复，但它可能含已经不在角色清单里的旧网址残留。
  // 只过滤任务配置，不删任何角色记忆/聊天；有角色本体的行完整保留并照常恢复。
  const restoredRoleIds = roleIdsFromPersisted(localStorage.getItem('fall-app'));
  if (restoredRoleIds.size > 0 && Array.isArray(importedSupabase.auto_wake_config)) {
    importedSupabase.auto_wake_config = importedSupabase.auto_wake_config.filter((row: any) =>
      restoredRoleIds.has(String(row?.ai_id || '')),
    );
  }

  // 恢复主题底图/方案到 IndexedDB（2026-07-11 起的真相源）。
  // 新备份：直接用 __starlightIdb__。老备份：底图还嵌在 fall-app JSON 里、方案在
  // starlight-theme-schemes 键里——挑出来写进 IDB，否则刷新后被 IDB 里的旧值盖掉、图就"丢"了。
  // 0717体检两处改造：①底图清单/键名与 appStore 导出的常量对齐（含 imagesNight/角色群聊大图，防再漂移）；
  // ②由"整包覆盖"改为"与现有 IDB 快照合并"——现有有、备份没有的字段原样保留
  //（尤其别清掉用户已设的夜间专属图）；按分字段新键写回，与文件底部引导代码的新格式一致。
  try {
    const { IMG_FIELDS, IMG_EXTRA_FIELDS, IMG_IDB_KEY, IMG_IDB_PREFIX, collectImgMap } = await import('../stores/appStore');
    // 与现有快照合并后按分字段写回；老整包键删掉（内容已并进新键，防它回头盖新值）
    const mergeWriteImgs = async (patch: Record<string, unknown>) => {
      const merged = { ...(await readImgSnapshot()), ...patch };
      await idbSetMany(Object.entries(merged).map(([f, v]) => [IMG_IDB_PREFIX + f, v] as const));
      await idbDel(IMG_IDB_KEY);
    };
    if (data.__starlightIdb__ && typeof data.__starlightIdb__ === 'object') {
      const direct: [string, unknown][] = [];
      for (const [k, v] of Object.entries(data.__starlightIdb__)) {
        if (k === 'pgy-group-runtime-removed-v1') continue;
        if (v == null) continue;
        if (k === IMG_IDB_KEY && typeof v === 'object') await mergeWriteImgs(v as Record<string, unknown>);
        else direct.push([k, v]);
      }
      await idbSetMany(direct);
    } else if (data.__localStorage__ && typeof data.__localStorage__ === 'object') {
      const app = JSON.parse((data.__localStorage__ as any)['fall-app'] || 'null');
      const st = app?.state;
      if (st && typeof st === 'object') {
        const snap: Record<string, unknown> = {};
        let has = false;
        for (const f of IMG_FIELDS) if (st[f] !== undefined) { snap[f] = st[f]; has = true; }
        // 老备份的角色/群聊大图还嵌在 roles/rooms 数组里 → 收进新格式的 __roleImages/__roomImages，
        // 免得 localStorage 恢复后 persist 一剥图、IDB 里又没有，图就丢了。
        const roleImgs = collectImgMap(st.roles);
        const roomImgs = collectImgMap(st.rooms);
        if (Object.keys(roleImgs).length) { snap[IMG_EXTRA_FIELDS[0]] = roleImgs; has = true; }
        if (Object.keys(roomImgs).length) { snap[IMG_EXTRA_FIELDS[1]] = roomImgs; has = true; }
        if (has) await mergeWriteImgs(snap);
      }
      const oldSchemes = JSON.parse((data.__localStorage__ as any)['starlight-theme-schemes'] || 'null');
      if (Array.isArray(oldSchemes) && oldSchemes.length) await idbSetMany([['starlight-theme-schemes', oldSchemes]]);
    }
  } catch (e: any) {
    errors.push(`主题底图/方案: ${e.message}`);
  }

  // 二三三批·备份完整性恢复三块：starlight-idb 全库补充键(收藏相册/宠物图/奖杯背景/墓碑等)+书正文+录音。
  // 老包没有这些字段=跳过零影响；逐键覆盖写不 clear，现有多出来的键原样保留（与 localStorage 恢复同哲学）。
  const localAssetRestoreTask = Promise.all([
  (async () => { try {
    if (data.__starlightIdbAll__ && typeof data.__starlightIdbAll__ === 'object') {
      const { isKeptImageBackupKey, restoreKeptImageBackup } = await import('./keptImagesBackup');
      const album = await restoreKeptImageBackup(data.__starlightIdbAll__);
      imported += album.added;
      serverWarnings.push(...album.warnings);
      const entries: [string, unknown][] = [];
      for (const [k, v] of Object.entries(data.__starlightIdbAll__)) {
        // 四一四〇批：修复前导出的在野包可能带着影子/武装两键——恢复恒跳过，
        // A 机的救援状态绝不灌进本机（本机 stamp 刚被上面的打标刷新，灌了也判老，防御性双保险）。
        if (isLocalOnlyBackupKey(k) || k === SETTINGS_SHADOW_IDB_KEY || k === SETTINGS_SHADOW_ARMED_IDB_KEY || isChatDeviceStateKey(k)) continue;
        if (isKeptImageBackupKey(k)) continue;
        if (v != null) entries.push([k, v]);
      }
      const restored = await idbSetMany(entries);
      imported += restored;
    }
  } catch (e: any) { errors.push(`收藏/宠物图等本机资产: ${e.message}`); } })(),
  (async () => { try {
    // 有云端书架时正文必须等旧→新编号映射；仅本机旧格式仍沿用原恢复口。
    if (Array.isArray(data.__books__) && !Array.isArray(importedSupabase.shared_reading)) {
      const restored = await restoreBooks(data.__books__);
      imported += restored;
    }
  } catch (e: any) { errors.push(`共读书正文: ${e.message}`); } })(),
  (async () => { try {
    if (Array.isArray(data.__voices__)) {
      const notes: VoiceNote[] = [];
      for (const v of data.__voices__) {
        if (!v?.key || !v?.b64) continue;
        const blob = new Blob([Uint8Array.from(atob(String(v.b64)), (c) => c.charCodeAt(0))], { type: typeof v.blobType === 'string' ? v.blobType : String(v.mime || 'audio/webm') });
        notes.push({ key: v.key, aiId: v.aiId || 'companion', mime: v.mime || 'audio/webm', blob, duration: v.duration ?? 0, createdAt: v.createdAt ?? Date.now() });
      }
      const restored = await saveVoices(notes);
      imported += restored;
    }
  } catch (e: any) { errors.push(`声音瞬间录音: ${e.message}`); } })(),
  ]);

  // 聊天/本机 cache 与 Supabase、服务器分别落在不同存储，恢复不需要排队。
  // 旧路直到几十张云端表全部写完才开始万行聊天导入；现在先启动，最后统一 await 收口。
  const browserStoresRestoreTask = (async () => {
    tick('正在并行恢复聊天记录与本机数据…');
    for (const [storeName, items] of Object.entries(data)) {
      if (storeName === '__localStorage__' || storeName === '__supabase__') continue;
      if (SUPABASE_BACKUP_TABLES.includes(storeName)) continue;
      if (['format', 'version', 'exported_at', 'source', 'import_hint', '__lapis_import__'].includes(storeName)) continue;
      if (storeName.startsWith('__')) continue;
      if (!stores.includes(storeName)) {
        errors.push(`跳过未知存储: ${storeName}`);
        continue;
      }
      if (!Array.isArray(items)) continue;

      if (storeName === 'messages') {
        try {
          const result = await cacheImportBackupMessages(items);
          imported += result.written;
          if (result.rejected > 0) {
            errors.push(`聊天记录: ${result.rejected} 条无ID行无法入库（其余已守恒恢复：新增 ${result.written} 条、本机已有 ${result.existing} 条原样保留）`);
          }
        } catch (e: any) {
          errors.push(`messages: ${e.message || e}`);
        }
        continue;
      }

      try {
        await committedIdbWork<void>(db, (create, resolve, reject) => {
          const tx = create(storeName, 'readwrite');
          const store = tx.objectStore(storeName);
          for (const item of items) store.put(item);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }, retireCacheConnection);
        imported += items.length;
      } catch (e: any) {
        errors.push(`${storeName}: ${e.message}`);
      }
    }
  })();

  // 恢复 Supabase 记忆 + 功能数据。去掉自增主键 id 再写（id 多是 IDENTITY，带值插入会报错）。
  // 单例/自然键表(状态/钱包/心情/摘要等)用 UPSERT(重复就更新，不再报"duplicate key")；追加型表(记忆/日记等)用 INSERT。
  // 表级/分块并发都设硬上限；分块同时受 500 行 + 900KB 原始 JSON 字节双重约束。
  // 瞬时网络/限流错误最多退避重试三次，数据/约束/413 等确定性错误不空耗时间。
  // 自然键表的冲突列——按顺序依次尝试(库里到底哪个唯一约束不确定，第一个不符就试下一个)。
  const UPSERT_CONFLICT: Record<string, string[]> = {
    companion_state: ['ai_id'], pet_state: ['ai_id'], companion_wallet: ['ai_id'],
    memory_events: ['ai_id,source_kind,source_ref'],
    mood_entries: ['ai_id,date,updated_by', 'date,updated_by'],
    module_summaries: ['ai_id,module'], // 角色是行身份；遗留全局 module 约束冲突必须报错，不能改写别的角色。
    auto_wake_config: ['ai_id'], // 二七〇批:每角色一行配置(syncAutoWakeConfig 就是 onConflict ai_id)——必须upsert,否则当追加型撞唯一约束=恢复失败
    role_rhythm: ['ai_id'],
    memory_guard_config: ['key'], // 八二一批:key-value配置表,主键即key——upsert才能让恢复真正覆盖旧配置
  };
  // 二〇二六〇九一四批·导入提速：云端(Supabase)回灌与服务器侧回灌走互不相干的网络，串行会各等各的。
  // 把两者各自包成独立任务并行推进，最后统一收口——导出侧本来就是 laneServer/laneCloud 并行，导入补齐。
  const restorePromises: Promise<void>[] = [];
  if (Object.keys(importedSupabase).length > 0) {
    restorePromises.push((async () => {
    tick('正在写入云端记忆与功能数据…');
    // 三九二批·旧角色命名空间防分叉：部分迁移包的逐行辅助字段后来被清洗过，
    // 但包头 __lapis_import__.roles 仍保留“旧 aiId → 角色名”的权威映射。
    // 把包头也送进 ensureImportRoles，先按角色名映射到本机现有角色，再写每张表；
    // 否则 he-wangsui/he_wangsui 一类旧 ID 会另起一座看不见的记忆库。
    const importRoleMeta = Array.isArray(data.__lapis_import__?.roles)
      ? data.__lapis_import__.roles.map((r: any) => ({
          ai_id: r?.aiId,
          _roleName: r?.roleName,
          _roleColor: r?.roleColor,
        }))
      : [];
    // 旧法 Object.values(...).flat() 会为十万行整库再造一份巨型数组，只为找极少数
    // 带 _roleName 的迁移辅助行。现在只收真正有角色提示的行，降低导入峰值内存与 GC 停顿。
    const allRoleRows = [...importRoleMeta];
    for (const rows of Object.values(importedSupabase)) {
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        if (row && typeof row === 'object' && row.ai_id && row._roleName) allRoleRows.push(row);
      }
    }
    const roleMap = ensureImportRoles(allRoleRows as any[]);
    const hasReadingArchive = Array.isArray(importedSupabase.shared_reading);
    if (hasReadingArchive) {
      tick('正在恢复共读书架、笔记与正文关联…');
      try {
        const restored = await restoreSharedReadingBackup(
          importedSupabase.shared_reading, importedSupabase.reading_notes || [],
          Array.isArray(data.__books__) ? data.__books__ : [], roleMap, {
            readBooks: () => dumpTable('shared_reading', undefined, 4),
            insertBook: async (row) => {
              const result = await supabase.from('shared_reading').insert(row).select('*');
              if (result.error) throw result.error;
              if (!Array.isArray(result.data) || result.data.length !== 1) throw new Error('书架新编号未确认');
              return result.data[0];
            },
            readNotes: () => dumpTable('reading_notes', undefined, 4),
            insertNotes: async (rows) => {
              const result = await supabase.from('reading_notes').insert(rows).select('id');
              if (result.error) throw result.error;
              return Array.isArray(result.data) ? result.data.length : 0;
            },
            readLocalBook: getBook,
            saveBooks: restoreBooks,
          },
        );
        imported += restored;
      } catch (e: any) { errors.push(`共读关联恢复: ${e?.message || e}`); }
    }
    const targetBrainRoles = [...new Set([
      ...(importedSupabase.companion_memory || []),
      ...(importedSupabase.memory_events || []),
      ...(importedSupabase.memory_items_v2 || []),
    ].map((row: any) => roleMap[String(row?.ai_id || '')] || String(row?.ai_id || '')).filter(Boolean))];
    let preexistingLegacyIds: Set<string> | null = null;
    try {
      preexistingLegacyIds = await captureExistingLegacyIds(targetBrainRoles);
    } catch (e: any) {
      errors.push(`完整记忆关系恢复前置快照失败：${e?.message || e}`);
    }
    const rebuiltRoleIds = new Set<string>();
    const orderedTables = Object.entries(importedSupabase)
      .filter(([table]) => !DERIVED_MEMORY_RESTORE_TABLES.has(table)
        && !(hasReadingArchive && (table === 'shared_reading' || table === 'reading_notes')))
      .sort(([a], [b]) => {
        const priority = (table: string) => table === 'companion_memory' ? 0 : table === 'memory_events' ? 1 : 2;
        return priority(a) - priority(b);
      });
    // 跨表按依赖顺序恢复：长期记忆 → 共同时间线先串行打底（后续去重/重建依赖它们已就位），
    // 记忆两表串行打底；其余独立表最多三张并行。每张表最多两块同时写，所以全局写入峰值≤6，
    // 不再像旧版 Promise.all 把百余请求一口气全扔给手机/2G 中继后一起超时。
    const independentWrites: Array<() => Promise<void>> = [];
    const totalCloudTables = orderedTables.filter(([, rows]) => Array.isArray(rows) && rows.length > 0).length;
    let completedCloudTables = 0;
    for (const [table, rows] of orderedTables) {
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const ocList = UPSERT_CONFLICT[table];
      const writeTable = async () => {
      try {
        let clean = rows.map((r: any) => {
          const c = stripImportHelperFields(r, table);
          if (c.ai_id) c.ai_id = roleMap[c.ai_id] || c.ai_id;
          if ((table === 'companion_memory' || table === 'memory_events') && c.ai_id) rebuiltRoleIds.add(String(c.ai_id));
          return c;
        });
        // 追加型表(无冲突键、直接 insert)：重复导入会把旧行连 created_at 一起再插一遍→无限放大。
        // 这里做幂等：按"除 id 外所有字段"的指纹，跳过①库里已存在的 ②本次批内重复的。根治导入自增。
        if (!ocList) {
          const fp = (r: any) => table === 'companion_memory'
            // embedding不进备份、last_recalled_at会持续变化、折叠source_id换库后还要重编号；它们都不是行身份。
            ? JSON.stringify({
                ai_id: r.ai_id || 'companion', category: r.category || '', content: r.content || '',
                created_at: r.created_at || '',
              })
            : JSON.stringify(Object.keys(r).sort().reduce((o: any, k) => {
                if (k !== 'id' && k !== 'embedding') o[k] = r[k];
                return o;
              }, {}));
          // 四二六〇批·去重瘦身：旧法 select('*') 串行翻页把整表拖回来建指纹——记忆主表几千行
          // 连 12KB/行的 embedding 一起下载=几十MB+十几轮串行往返，正是"导入太慢"的头号元凶。
          // 现在复用 dumpTable（count 定页数+全页并行+自动剥 embedding）；记忆主表更只拉指纹四列。
          // 空表正常返回空数组；网络/鉴权失败则由下方明确报错，绝不把“没读到”误判成“库是空的”。
          // 去重快照失败时宁可只报这一张表、让用户重试，也绝不能按“空库”继续写成重复数据。
          const exRows: any[] = await dumpTable(
            table,
            table === 'companion_memory' ? 'ai_id,category,content,created_at' : undefined,
            4,
          );
          const existing = new Set<string>();
          for (const e of exRows) { const c: any = { ...e }; delete c.id; existing.add(fp(c)); }
          const seen = new Set<string>();
          clean = clean.filter((r: any) => { const k = fp(r); if (existing.has(k) || seen.has(k)) return false; seen.add(k); return true; });
          if (clean.length === 0) return;
        }
        const chunks = chunkRowsByJsonBytes(clean);
        let finishedChunks = 0;
        // 单表最多两块并行；结合上面的三表并行，任何时刻最多六个写请求。
        const counts = await runWithConcurrency(chunks, 2, async (chunk) => {
          let res: any;
          if (ocList) {
            let ok = false;
            for (const oc of ocList) {
              res = await retryTransientResult(
                () => supabase.from(table).upsert(chunk, { onConflict: oc }),
                (result: any) => result?.error,
              );
              if (!res.error) { ok = true; break; }
            }
            if (!ok && table !== 'module_summaries') res = await retryTransientResult(
              () => supabase.from(table).upsert(chunk, { ignoreDuplicates: true }),
              (result: any) => result?.error,
            ); // 都不符→忽略重复不报错
          } else {
            res = await retryTransientResult(
              () => supabase.from(table).insert(chunk),
              (result: any) => result?.error,
            ); // 追加型表：新库直接插
            if (res.error) res = await retryTransientResult(
              () => supabase.from(table).upsert(chunk, { ignoreDuplicates: true }),
              (result: any) => result?.error,
            ); // 撞唯一约束→忽略重复
          }
          if (res.error) throw res.error;
          finishedChunks++;
          tick(`正在写入云端：${table} ${finishedChunks}/${chunks.length} 批（已完成 ${completedCloudTables}/${totalCloudTables} 张表）…`);
          return chunk.length;
        });
        imported += counts.reduce((a, b) => a + b, 0);
      } catch (e: any) {
        errors.push(`${table}: ${e.message || e}`);
      } finally {
        completedCloudTables++;
        tick(`云端恢复进度：已完成 ${completedCloudTables}/${totalCloudTables} 张表…`);
      }
      };
      if (table === 'companion_memory' || table === 'memory_events') await writeTable();
      else independentWrites.push(writeTable);
    }
    await runWithConcurrency(independentWrites, 3, (write) => write());
    if (preexistingLegacyIds) {
      const brain = await restoreMemoryBrain(importedSupabase, { roleMap, preexistingLegacyIds, onProgress: tick });
      imported += brain.restored;
      errors.push(...brain.errors);
      if (!brain.errors.length && (brain.unmappedLegacy || brain.droppedReferences)) {
        errors.push(`完整记忆关系已恢复，但有${brain.unmappedLegacy}条旧编号未匹配、${brain.droppedReferences}个失效引用被安全跳过`);
      }
    }
    // 二〇二六〇九一四批·导入提速：记忆派生重建按角色并发(最多3个)，角色间互不依赖、RPC 网络等待重叠。
    await runWithConcurrency([...rebuiltRoleIds], 3, async (aiId) => {
      const rebuildErrors = await rebuildImportedMemoryDerivatives(aiId);
      if (rebuildErrors.length) errors.push(`记忆关系重建(${aiId}): ${rebuildErrors.join('；')}`);
    });
    })());
  }

  // 一〇六〇批·服务器侧回灌：九三〇批导出的 __server__ 快照（督促台/续费提醒/工作台书稿）
  // 现在能自动灌回服务器磁盘，不再只是"随包资产手工抠"。合并纪律与本地恢复同哲学：
  // 服务器现有数据永远优先、只补缺（新机灾备=全量回灌；活服务器误导旧备份=零破坏）。
  // 端点带接入密钥门禁（体检页那把，appKey.ts 的 fetch 包装层自动带上）；工作台一本书一请求，
  // 2G 服务器不用一口吞整包。失败只记一条错误，绝不拦浏览器/Supabase 侧已完成的恢复。
  if (data.__server__ && typeof data.__server__ === 'object') {
    restorePromises.push((async () => {
    const srv: any = data.__server__;
    const post = postServerRestore;
    tick('正在回灌服务器侧（督促台/续费/书稿/功能配置）…');
    const restorePart = async (label: string, work: () => Promise<number>) => {
      try {
        const restored = await work();
        imported += restored;
      }
      catch (e: any) { errors.push(`服务器侧${label}回灌: ${e?.message || e}——其余数据已恢复不受影响`); }
    };
    const jobs: Promise<void>[] = [];
    if (srv.assistant && typeof srv.assistant === 'object') {
      jobs.push(restorePart('督促台', async () => {
        const d = await post({ part: 'assistant', state: srv.assistant });
        return Number(d?.added) || 0;
      }));
    }
    if (srv.renewals && typeof srv.renewals === 'object') {
      jobs.push(restorePart('续费提醒', async () => {
        const d = await post({ part: 'renewals', state: srv.renewals });
        return Number(d?.added) || 0;
      }));
    }
    // 注意 srv.ombreMemories 刻意**不回灌**：它是 Ombre 记忆桶只读镜像，自动灌会与云端行重复。
    if (srv.files && typeof srv.files === 'object' && Object.keys(srv.files).length) {
      jobs.push(restorePart('功能配置', () => restoreServerFileBatches(srv.files, post, tick)));
    }
    const wb = srv.workbench;
    if (workbenchOriginals) {
      jobs.push(restorePart('工作台原件', async () => {
        const result = await finishWorkbenchOriginalsRestore(workbenchOriginals, post);
        serverWarnings.push(...result.warnings);
        return result.added;
      }));
    } else if (wb && Array.isArray(wb.projects)) {
      jobs.push(restorePart('工作台书稿', () => restoreServerWorkbench(wb, post)));
    }
    await Promise.all(jobs);
    })());
  }

  // 云端与服务器两条恢复车道都已并行起步；这里等它们都落定，再和本机大图/共读/录音一起收口。
  await Promise.all(restorePromises);

  // 本机大图、共读正文和录音在云端恢复期间已经并行落库；返回成功前统一收口。
  await Promise.all([localAssetRestoreTask, browserStoresRestoreTask]);

  // 恢复后的记忆真值可能已不同；清旧提示词和成功慢层，不能回放恢复前的快照。
  const { invalidateRolePromptCache } = await import('../stores/chatStore');
  invalidateRolePromptCache();

  // 导入后清掉本地"页面数据缓存"(<aiId>-data-*)：让各板块下次进入时重拉刚导入的数据，立刻可见。
  // 导入是用户主动操作，这里刷新缓存不违反"不自动刷新"原则。
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && isDisposablePageCacheKey(k)) toRemove.push(k); }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch { /* 清缓存失败不影响导入结果 */ }

  const warnings = [...serverWarnings, ...(await Promise.all(heartbeatSync)).filter((value): value is string => !!value)];
  return { imported, errors, ...(warnings.length ? { warnings } : {}) };
}
