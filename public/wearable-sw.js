/* Fall系统通知与显式聊天交接；不接管页面缓存或通用网络请求。 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// 大件上行通道的后台执行器：与页面 uploadBlobChannel.uploadBlob 执行同一份分块计划（块与摘要由页面算好），
// 同一套失败分类。页面冻结/离开后由这里传完并交件；只在内存里记本页发来的取消，不持久化任何东西。
const UPLOAD_CANCELLED = new Set();
function classifyUploadStatus(status) {
  if (status === 404 || status === 405 || status === 422 || status === 501) return 'unavailable';
  if (status === 401 || status === 403 || status === 408 || status === 429 || status >= 500) return 'network';
  return 'rejected';
}
async function runUploadPlan(fetcher, parts, options) {
  const headers = options.headers || {};
  const step = async (url, init) => {
    if (options.cancelled()) throw { kind: 'cancelled' };
    options.beforeRequest();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.stallMs);
    try {
      let response;
      try { response = await fetcher(url, { ...init, headers: { ...headers, ...init.headers }, signal: controller.signal, credentials: 'same-origin' }); }
      catch { throw { kind: 'network' }; }
      let data = null;
      try { data = await response.json(); } catch { data = null; }
      if (!response.ok) throw { kind: classifyUploadStatus(response.status), status: response.status };
      if (!data || data.ok !== true) throw { kind: 'unavailable', status: response.status };
      return data;
    } finally { clearTimeout(timer); }
  };
  const totalBytes = parts.reduce((sum, part) => sum + part.totalBytes, 0);
  let before = 0;
  try {
    for (const part of parts) {
      const started = await step('/api/upload-blob/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-blob-sha256': part.sha256 },
        body: JSON.stringify({ sha256: part.sha256, totalBytes: part.totalBytes, mime: part.mime }),
      });
      if (started.complete !== true) {
        if (Number(started.chunkBytes) !== part.chunkBytes || Number(started.totalChunks) !== part.chunks.length) {
          return { ok: false, kind: 'unavailable', status: 200 };
        }
        const have = new Set(Array.isArray(started.have) ? started.have.filter(Number.isSafeInteger) : []);
        let confirmed = part.chunks.filter((chunk) => have.has(chunk.index)).reduce((sum, chunk) => sum + chunk.bytes.byteLength, 0);
        options.onProgress(before + confirmed, totalBytes);
        for (const chunk of part.chunks) {
          if (have.has(chunk.index)) continue;
          await step('/api/upload-blob/chunk', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream', 'x-blob-sha256': part.sha256,
              'x-chunk-index': String(chunk.index), 'x-chunk-sha256': chunk.sha256 },
            body: chunk.bytes,
          });
          confirmed += chunk.bytes.byteLength;
          options.onProgress(before + confirmed, totalBytes);
        }
        const finished = await step('/api/upload-blob/finish', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-blob-sha256': part.sha256 },
          body: JSON.stringify({ sha256: part.sha256 }),
        });
        if (finished.complete !== true) return { ok: false, kind: 'unavailable', status: 200 };
      }
      before += part.totalBytes;
      options.onProgress(before, totalBytes);
    }
    return { ok: true };
  } catch (error) {
    return error && typeof error.kind === 'string' ? { ok: false, kind: error.kind, status: error.status } : { ok: false, kind: 'network' };
  }
}

function deferredSendHeaders(data) {
  const headers = { 'Content-Type': 'application/json' };
  if (typeof data.appKey === 'string' && data.appKey) headers['x-app-key'] = data.appKey;
  if (typeof data.deviceId === 'string' && data.deviceId) headers['x-pgy-device-id'] = data.deviceId;
  return headers;
}

function validUploadJob(data) {
  return typeof data.body === 'string' && typeof data.requestId === 'string' && /^[\x21-\x7e]{1,160}$/.test(data.requestId)
    && Number.isFinite(data.stallMs) && data.stallMs > 0 && Array.isArray(data.parts) && data.parts.length > 0 && data.parts.length <= 64
    && data.parts.every((part) => part && /^[0-9a-f]{64}$/.test(part.sha256) && typeof part.mime === 'string'
      && Number.isSafeInteger(part.totalBytes) && Number.isSafeInteger(part.chunkBytes) && Array.isArray(part.chunks)
      && part.chunks.every((chunk) => chunk && Number.isSafeInteger(chunk.index) && /^[0-9a-f]{64}$/.test(chunk.sha256)
        && chunk.bytes && Number.isSafeInteger(chunk.bytes.byteLength)));
}

// 仅领取本页已经准备完整的原件。消息事件的waitUntil使大请求不依赖前端页面继续存活，
// 不使用fetch拦截，不缓存HTML/JS，不改变通知权限、聊天材料或服务器接单账。
// 握手版本号保持 1（已打开的旧页面只认 1）；能领取“先分片上传附件、再交引用小件”的整件任务
// 另用 preparedChatUpload 字段声明，只有认得这个字段的新页面才交分片任务。
const PREPARED_CHAT_READY = { preparedChatVersion: 1, preparedChatUpload: 1 };
const CONFIRM_WAIT_MS = 1500;

// 交件前问页面一句：页面还在且说“不发了”（换窗/手动开窗/暂缓等）就不交；页面已关或冻结、
// 没有回答，按原 v1 交接的语义照常交件（服务器的原窗/换窗/暂缓闸照样把关）。
function confirmWithPage(port) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (proceed) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port.onmessage = null; } catch { /* 端口已关 */ }
      resolve(proceed);
    };
    const timer = setTimeout(() => finish(true), CONFIRM_WAIT_MS);
    try {
      port.onmessage = (event) => { if (event.data && typeof event.data.proceed === 'boolean') finish(event.data.proceed); };
      port.postMessage({ confirm: true });
    } catch { finish(true); }
  });
}

self.addEventListener('message', (event) => {
  const data = event.data;
  const port = event.ports && event.ports[0];
  if (!event.source || !event.source.url || new URL(event.source.url).origin !== self.location.origin) return;
  if (data && data.type === 'fall-prepared-chat-cancel' && typeof data.requestId === 'string') {
    UPLOAD_CANCELLED.add(data.requestId);
    while (UPLOAD_CANCELLED.size > 64) UPLOAD_CANCELLED.delete(UPLOAD_CANCELLED.values().next().value);
    return;
  }
  if (!port) return;
  if (data && data.type === 'fall-prepared-chat-ready') {
    port.postMessage(PREPARED_CHAT_READY);
    return;
  }
  if (data && data.type === 'fall-prepared-chat-upload') {
    // 不合格的任务立即退回，页面自己传（未发任何请求）；这不是 worker 失效，不影响别的消息交接。
    if (!validUploadJob(data)) { port.postMessage({ declined: true }); return; }
    UPLOAD_CANCELLED.delete(data.requestId);
    event.waitUntil((async () => {
      const reply = (value) => { try { port.postMessage(value); } catch { /* 页面已离开，后台继续传完并交件。 */ } };
      const headers = deferredSendHeaders(data);
      delete headers['Content-Type'];
      const cancelled = () => UPLOAD_CANCELLED.has(data.requestId);
      const uploaded = await runUploadPlan(fetch, data.parts, {
        headers, stallMs: data.stallMs, cancelled,
        beforeRequest: () => reply({ alive: true }),
        onProgress: (sentBytes, totalBytes) => reply({ progress: { sentBytes, totalBytes } }),
      });
      if (!uploaded.ok) { reply({ uploadFailed: { kind: uploaded.kind, status: uploaded.status } }); return; }
      if (cancelled()) { reply({ uploadFailed: { kind: 'cancelled' } }); return; }
      const proceed = await confirmWithPage(port);
      if (!proceed || cancelled()) { reply({ uploadFailed: { kind: 'cancelled' } }); return; }
      reply({ alive: true });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const response = await fetch('/api/chat/deferred-send', {
          method: 'POST', headers: { ...deferredSendHeaders(data), 'x-pgy-request-id': data.requestId },
          body: data.body, signal: controller.signal, credentials: 'same-origin',
        });
        reply({ status: response.status, body: await response.text() });
      } catch { reply({ failed: true }); }
      finally { clearTimeout(timer); }
    })());
    return;
  }
  if (!data || data.type !== 'fall-prepared-chat-send' || typeof data.body !== 'string') return;
  event.waitUntil((async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const reply = (value) => { try { port.postMessage(value); } catch { /* 页面已离开，服务器仍按原件继续。 */ } };
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (typeof data.appKey === 'string' && data.appKey) headers['x-app-key'] = data.appKey;
      if (typeof data.deviceId === 'string' && data.deviceId) headers['x-pgy-device-id'] = data.deviceId;
      const response = await fetch('/api/chat/deferred-send', {
        method: 'POST', headers, body: data.body, signal: controller.signal, credentials: 'same-origin',
      });
      reply({ status: response.status, body: await response.text() });
    } catch { reply({ failed: true }); }
    finally { clearTimeout(timer); }
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = String(data.title || 'Lapis').slice(0, 60);
  const body = String(data.body || 'TA 从Fall碰了碰你的手腕').slice(0, 280);
  const commandId = String(data.commandId || `wearable-${Date.now()}`).slice(0, 80);
  const vibration = data.vibration === 'long' ? [700]
    : data.vibration === 'double' ? [180, 120, 180] : [180];
  event.waitUntil(Promise.all([self.registration.showNotification(title, {
    body,
    icon: '/app-icon-192.png?v=6740',
    badge: '/app-icon-32.png?v=6740',
    tag: commandId,
    renotify: data.source === 'test',
    silent: false,
    vibrate: vibration,
    data: {
      aiId: String(data.aiId || '').slice(0, 120),
      url: String(data.url || '/').startsWith('/') ? String(data.url || '/') : '/',
    },
  }), data.source === 'role-alarm' ? self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    for (const client of windows) client.postMessage({ type: 'pgy-role-alarm-due' });
  }) : Promise.resolve()]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const aiId = String(event.notification.data?.aiId || '').slice(0, 120);
  const url = String(event.notification.data?.url || '/');
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const target = windows.find((client) => 'focus' in client);
    if (target) {
      target.postMessage({ type: 'fall-wearable-open-chat', aiId });
      await target.focus();
      return;
    }
    await self.clients.openWindow(url.startsWith('/') ? url : '/');
  })());
});
