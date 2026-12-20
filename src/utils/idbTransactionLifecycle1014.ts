/** One transaction and one caller result. Request/cursor success is provisional;
 * only their result plus transaction complete can publish a successful ACK.
 * A missing request notification remains bounded even if the transaction has
 * already completed. Timeout cannot prove rollback; never retry as a new item.
 */
export const IDB_OPERATION_WAIT_MS = 15_000;
type CreateTransaction = (stores: string | string[], mode?: IDBTransactionMode, options?: IDBTransactionOptions) => IDBTransaction;

// 页面被系统冻结（iOS 切到别的 App）的时间不是存储在等：冻结期间事务本来就不会推进。
// 两个冻结证据：页面处于后台的时长（只用于“提交到达时是否已超时”的判断），以及上限定时器
// 晚到超过 FREEZE_GAP_MS（说明这段时间页面没在跑）。后台但仍在跑的页面，定时器按时到点，照旧 15 秒超时。
const FREEZE_GAP_MS = 5_000;
let hiddenTotalMs = 0;
let hiddenSince = 0;
function hiddenClock(): number {
  return hiddenTotalMs + (hiddenSince ? Date.now() - hiddenSince : 0);
}

type InflightOperation = { expire: () => void };
const inflight = new Map<IDBDatabase, Set<InflightOperation>>();

function track(db: IDBDatabase, operation: InflightOperation): void {
  let operations = inflight.get(db);
  if (!operations) inflight.set(db, operations = new Set());
  operations.add(operation);
}

function untrack(db: IDBDatabase, operation: InflightOperation): void {
  const operations = inflight.get(db);
  operations?.delete(operation);
  if (operations && !operations.size) inflight.delete(db);
}

export function committedIdbWork<T>(db: IDBDatabase,
  work: (create: CreateTransaction, resolve: (value?: T) => void, reject: (error: unknown) => void) => void,
  retire: (db: IDBDatabase) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const hiddenAtStart = hiddenClock();
    let frozenMs = 0;
    let tx: IDBTransaction | null = null;
    let finished = false, failing = false, resultReady = false, committed = false;
    let value: T;
    const overdue = () => Date.now() - started - Math.max(frozenMs, hiddenClock() - hiddenAtStart) >= IDB_OPERATION_WAIT_MS;
    const operation: InflightOperation = { expire: () => timeout() };
    track(db, operation);
    const finish = (error?: unknown) => {
      if (finished) return;
      if (!error && (!resultReady || !committed)) return;
      finished = true; clearTimeout(deadline); untrack(db, operation);
      if (error) reject(error); else resolve(value);
    };
    const fail = (error: unknown) => {
      // abort() may dispatch its abort event synchronously; that listener re-enters here.
      if (finished || failing) return;
      failing = true;
      try { tx?.abort(); } catch { /* A closed transaction's commit is unknown. */ }
      finish(error || new Error('idb-transaction-failed'));
    };
    const timeout = () => {
      if (finished) return;
      fail(new Error('idb-transaction-timeout: commit-unconfirmed'));
      retire(db);
    };
    const arm = (delay: number) => {
      const due = Date.now() + delay;
      return setTimeout(() => {
        if (finished) return;
        const late = Date.now() - due;
        if (late > FREEZE_GAP_MS) {
          frozenMs = Math.max(frozenMs + late, hiddenClock() - hiddenAtStart);
          const left = Math.min(IDB_OPERATION_WAIT_MS, IDB_OPERATION_WAIT_MS - (Date.now() - started - frozenMs));
          if (left > 0) { deadline = arm(left); return; }
        }
        timeout();
      }, delay);
    };
    let deadline = arm(IDB_OPERATION_WAIT_MS);
    const publish = (candidate?: T) => {
      if (finished || resultReady) return;
      if (overdue()) { timeout(); return; }
      value = candidate as T; resultReady = true; finish();
    };
    const create: CreateTransaction = (stores, mode, options) => {
      if (finished || tx) throw new Error('idb-operation-requires-one-owned-transaction');
      tx = db.transaction(stores, mode, options);
      const owned = tx;
      // Listeners do not compete with existing request/cursor/result handlers.
      owned.addEventListener('complete', () => {
        if (finished) return;
        if (overdue()) { timeout(); return; }
        committed = true; finish();
      });
      owned.addEventListener('abort', () => fail(owned.error || new Error('idb-transaction-aborted')));
      owned.addEventListener('error', () => fail(owned.error || new Error('idb-transaction-failed')));
      return owned;
    };
    try { work(create, publish, fail); }
    catch (error) { fail(error); }
    if (!tx && !finished) fail(new Error('idb-operation-missing-owned-transaction'));
  });
}

// iOS 独立模式回到前台后，WebKit 可能让旧连接“活着但不再提交”且不触发 onclose。
// 回前台时用一次只读小事务问一下。同一 store 的只读事务会排在任何连接上正在跑的读写后面，
// （同一连接上的只读也可能排在它自己的长事务后面），所以旧连接 IDB_RESUME_PROBE_MS 内没回音不能证明它坏了：
// 另开一条只用于检查、用完即关的连接问同一个 store，它马上回音才说明没有真实读写占着、旧连接确实卡死，这时旧连接上还在等的事务
// 按原超时语义（未确认，不当成功、不重试）结束并放掉旧连接，后续读写重新开库；
// 检查连接也要排队或开不出来，就什么都不动，旧连接上的事务照常走完自己的上限。
export const IDB_RESUME_PROBE_MS = 3_000;
const RESUME_AFTER_HIDDEN_MS = 3_000;
type ResumeProbe = { current: () => IDBDatabase | null; store: string; retire: (db: IDBDatabase) => void };
const resumeProbes = new Set<ResumeProbe>();

export function registerIdbResumeProbe(probe: ResumeProbe): void {
  resumeProbes.add(probe);
}

// 回前台时主线程可能连续忙好几秒：等待定时器若晚到，回音可能也在排队，这一问的结论不算数。
const PROBE_LATE_TOLERANCE_MS = 250;
const PROBE_ATTEMPTS = 3;
type ProbeAnswer = 'answered' | 'silent' | 'unknown';

function askOnce(db: IDBDatabase, store: string, mode: IDBTransactionMode): Promise<ProbeAnswer> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const settle = (answer: ProbeAnswer) => { if (settled) return; settled = true; clearTimeout(timer); resolve(answer); };
    try {
      const tx = db.transaction(store, mode);
      tx.addEventListener('complete', () => settle('answered'));
      tx.addEventListener('abort', () => settle('silent'));
      tx.addEventListener('error', () => settle('silent'));
      tx.objectStore(store).count(IDBKeyRange.only('__pgy_resume_probe__'));
    } catch { settle('silent'); return; }
    const due = Date.now() + IDB_RESUME_PROBE_MS;
    timer = setTimeout(() => settle(Date.now() - due > PROBE_LATE_TOLERANCE_MS ? 'unknown' : 'silent'), IDB_RESUME_PROBE_MS);
  });
}

async function ask(db: IDBDatabase, store: string, mode: IDBTransactionMode): Promise<ProbeAnswer> {
  let answer: ProbeAnswer = 'unknown';
  for (let attempt = 0; attempt < PROBE_ATTEMPTS && answer === 'unknown'; attempt += 1) answer = await askOnce(db, store, mode);
  return answer;
}

function openCheckConnection(db: IDBDatabase): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    let settled = false;
    const done = (opened: IDBDatabase | null) => {
      if (settled) { try { opened?.close(); } catch { /* already closed */ } return; }
      settled = true; clearTimeout(timer); resolve(opened);
    };
    const timer = setTimeout(() => done(null), IDB_RESUME_PROBE_MS);
    try {
      const request = indexedDB.open(db.name, db.version);
      request.onsuccess = () => {
        request.result.onversionchange = () => { try { request.result.close(); } catch { /* already closed */ } };
        done(request.result);
      };
      request.onerror = () => done(null);
      request.onblocked = () => done(null);
      request.onupgradeneeded = () => { try { request.transaction?.abort(); } catch { /* reported through onerror */ } };
    } catch { done(null); }
  });
}

async function probeConnection(probe: ResumeProbe): Promise<void> {
  const db = probe.current();
  if (!db) return;
  const hiddenAtBegin = hiddenClock();
  const interrupted = () => !!hiddenSince || hiddenClock() !== hiddenAtBegin; // 检查途中又切走：结论不可信，下次回前台再问。
  if (await ask(db, probe.store, 'readonly') !== 'silent' || interrupted()) return;
  const check = await openCheckConnection(db);
  if (!check) return;
  let stuck = false;
  // 检查连接用读写模式只数一个不存在的键、不写任何数据：它要等任何连接上仍在跑的读或写，
  // 旧连接上若还有真实事务在走，这一问就会排队而不算“已证明卡死”。
  try { stuck = await ask(check, probe.store, 'readwrite') === 'answered' && !interrupted(); }
  finally { try { check.close(); } catch { /* already closed */ } }
  if (!stuck) return;
  for (const operation of [...(inflight.get(db) || [])]) operation.expire();
  probe.retire(db);
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.visibilityState === 'hidden') hiddenSince = Date.now();
  let probedAt = 0;
  const onReturn = (force: boolean) => {
    const away = hiddenSince ? Date.now() - hiddenSince : 0;
    if (hiddenSince) { hiddenTotalMs += away; hiddenSince = 0; }
    if (!force && away < RESUME_AFTER_HIDDEN_MS) return;
    if (Date.now() - probedAt < 1_000) return;
    probedAt = Date.now();
    for (const probe of resumeProbes) void probeConnection(probe).catch(() => undefined);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (!hiddenSince) hiddenSince = Date.now(); }
    else onReturn(false);
  });
  window.addEventListener('pageshow', event => { if ((event as PageTransitionEvent).persisted) onReturn(true); });
  document.addEventListener('resume', () => onReturn(true));
}
