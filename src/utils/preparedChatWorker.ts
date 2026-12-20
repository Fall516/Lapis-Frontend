import { getAppAccessKey, getAppDeviceId, notifyLocked } from './appKey';

let active: ServiceWorker | null = null;
let uploadCapable = false;
let preparing: Promise<void> | null = null;

function exchange(worker: ServiceWorker, data: unknown, timeoutMs: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const finish = () => { clearTimeout(timer); channel.port1.close(); };
    const timer = setTimeout(() => { finish(); reject(new Error('prepared-worker-timeout')); }, timeoutMs);
    channel.port1.onmessage = (event) => { finish(); resolve(event.data); };
    channel.port1.onmessageerror = () => { finish(); reject(new Error('prepared-worker-message')); };
    try { worker.postMessage(data, [channel.port2]); }
    catch (error) { finish(); reject(error); }
  });
}

/**
 * 长任务交换：worker 每发一条中间消息（进度/心跳）就续一次空闲计时，最终消息结算。
 * worker 交件前会问一句 {confirm}，这里当场按 confirm() 回 {proceed}。
 */
function streamExchange(worker: ServiceWorker, data: unknown, idleMs: number, onInterim: (message: any) => void,
  confirm: () => boolean): Promise<any> {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => { clearTimeout(timer); channel.port1.close(); };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { finish(); reject(new Error('prepared-worker-timeout')); }, idleMs);
    };
    arm();
    channel.port1.onmessage = (event) => {
      const message = event.data;
      if (message?.confirm === true) {
        arm();
        let proceed = false;
        try { proceed = confirm() === true; } catch { proceed = false; }
        try { channel.port1.postMessage({ proceed }); } catch { /* worker 已不在 */ }
        return;
      }
      if (message && (message.progress || message.alive)) {
        arm();
        try { onInterim(message); } catch { /* 界面回调不影响运输 */ }
        return;
      }
      finish(); resolve(message);
    };
    channel.port1.onmessageerror = () => { finish(); reject(new Error('prepared-worker-message')); };
    try { worker.postMessage(data, [channel.port2]); }
    catch (error) { finish(); reject(error); }
  });
}

export function preparePreparedChatWorker(): Promise<void> {
  if (preparing) return preparing;
  preparing = (async () => {
    try {
      const registration = await navigator.serviceWorker.register('/wearable-sw.js', { scope: '/' });
      const worker = registration.installing || registration.waiting || registration.active;
      if (!worker) return;
      if (worker.state !== 'activated') {
        await new Promise<void>((resolve, reject) => {
          const done = () => { clearTimeout(timer); worker.removeEventListener('statechange', check); };
          const check = () => {
            if (worker.state === 'activated') { done(); resolve(); }
            else if (worker.state === 'redundant') { done(); reject(new Error('worker-replaced')); }
          };
          const timer = setTimeout(() => { done(); reject(new Error('worker-activation-timeout')); }, 3000);
          worker.addEventListener('statechange', check); check();
        });
      }
      const reply = await exchange(worker, { type: 'fall-prepared-chat-ready' }, 1500);
      // 版本号只认 1（与已上线的旧页面同一份合同）；能领分片任务另看 preparedChatUpload。
      if (reply?.preparedChatVersion === 1) {
        active = worker;
        uploadCapable = reply.preparedChatUpload === 1;
      }
    } catch { /* 不可用/旧worker只走原HTTP运输，不阻塞聊天。 */ }
  })().finally(() => { preparing = null; });
  return preparing;
}

function workerResponse(reply: any): Response {
  if (!reply || !Number.isInteger(reply.status) || reply.status < 200 || reply.status > 599 || typeof reply.body !== 'string') {
    throw new Error('prepared-worker-network');
  }
  if (reply.status === 401) notifyLocked();
  return new Response(reply.body, { status: reply.status, headers: { 'Content-Type': 'application/json' } });
}

/** 只有已握手的现有worker能领件；null表示根本未交给worker，可以继续原HTTP。 */
export function offerPreparedChatToWorker(body: string): Promise<Response> | null {
  if (!active || active.state !== 'activated') {
    void preparePreparedChatWorker();
    return null;
  }
  const worker = active;
  return exchange(worker, {
    type: 'fall-prepared-chat-send', body,
    appKey: getAppAccessKey(), deviceId: getAppDeviceId(),
  }, 22000).then(workerResponse).catch((error) => {
    // A once-successful handshake does not prove this worker can still send.
    // Recheck it on the next offer; this request can use the page transport.
    if (active === worker) active = null;
    throw error;
  });
}

export type WorkerUploadPart = {
  sha256: string; mime: string; totalBytes: number; chunkBytes: number;
  chunks: { index: number; sha256: string; bytes: Uint8Array }[];
};
export type WorkerUploadJob = { requestId: string; body: string; parts: WorkerUploadPart[]; stallMs: number };
/** declined=worker 当场退回了这个任务、一个请求都没发：页面自己传，worker 照常可用。 */
export type WorkerUploadReply =
  | { response: Response }
  | { declined: true }
  | { uploadFailed: { kind: 'unavailable' | 'rejected' | 'network' | 'cancelled'; status?: number } };

/**
 * 声明了 preparedChatUpload 的 worker 领取“分片上传附件 + 交引用小件”整件任务；页面冻结/离开后由 worker 传完并交件。
 * null=没交给 worker（无 worker 或只会整件交接的旧 worker），由页面自己上传。
 * 拒绝=交接结果未知，页面接着续传（服务器按摘要/消息号去重）。
 * confirm 在 worker 交件前被问到：返回 false（原件已不该交）worker 就不交。
 */
export function offerPreparedUploadToWorker(job: WorkerUploadJob, onProgress: (sentBytes: number, totalBytes: number) => void,
  onAlive: () => void, confirm: () => boolean): Promise<WorkerUploadReply> | null {
  if (!active || active.state !== 'activated' || !uploadCapable) {
    if (!active) void preparePreparedChatWorker();
    return null;
  }
  const worker = active;
  // 每块单独拷成自己的缓冲：结构化克隆子视图会把整张图的缓冲再复制一遍。
  const parts = job.parts.map((part) => ({ ...part, chunks: part.chunks.map((chunk) => ({ ...chunk, bytes: chunk.bytes.slice() })) }));
  return streamExchange(worker, {
    type: 'fall-prepared-chat-upload', ...job, parts,
    appKey: getAppAccessKey(), deviceId: getAppDeviceId(),
  }, job.stallMs + 10_000, (message) => {
    onAlive();
    if (message.progress) onProgress(Number(message.progress.sentBytes) || 0, Number(message.progress.totalBytes) || 0);
  }, confirm).then((reply): WorkerUploadReply => {
    if (reply?.declined === true) return { declined: true };
    const failed = reply?.uploadFailed;
    if (failed && ['unavailable', 'rejected', 'network', 'cancelled'].includes(failed.kind)) {
      if (failed.status === 401) notifyLocked();
      return { uploadFailed: { kind: failed.kind, status: Number.isInteger(failed.status) ? failed.status : undefined } };
    }
    return { response: workerResponse(reply) };
  }).catch((error) => {
    if (active === worker) active = null;
    throw error;
  });
}

/**
 * 本页取消了原件：尽力告诉 worker 别再交件。不论本页此刻有没有在途投递都发——worker 的任务可能比
 * 页面这次投递（或上一个页面实例）活得更久。worker 只在内存里记，页面已冻结时无从取消。
 */
export function cancelPreparedUploadInWorker(requestId: string): void {
  const target = active ?? (typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null);
  try { target?.postMessage({ type: 'fall-prepared-chat-cancel', requestId }); } catch { /* worker 已不在 */ }
}
