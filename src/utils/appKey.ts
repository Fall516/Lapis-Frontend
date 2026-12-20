// ── 设备访问钥匙·全局请求包装层（第二〇一批·S1完整版）──
// 服务器上锁(app-lock)后所有 /api/* 都要接入密钥。与其在几十个 fetch 调用点逐个加参数，
// 不如在这里包一层 window.fetch：同源 /api/ 请求自动带上 header x-app-key（钥匙在体检页填一次，
// 存 localStorage 'peek-key'，与查岗/管理端点同一把）。没填钥匙/没上锁时零行为差异。
// 本模块被 main.tsx 第一个 import，模块体自装载——早于所有 store 的模块级请求。
// ⚠️ 键名必须与 components/PeekSettings.tsx 的 KEY_LS 同字面量（那边 import 组件会拖 React，这里要最早加载所以抄字面量）。
import { getAppDeviceId } from './deviceIdentity';

const KEY_LS = 'peek-key';
export { getAppDeviceId };

/** 只从当前设备读取已保存的App接入密钥；供同源WS/快捷指令地址等复用，不写入页面或日志。 */
export function getAppAccessKey(): string {
  try { return (localStorage.getItem(KEY_LS) || '').trim(); } catch { return ''; }
}

let lastLockNotice = 0;
function notifyLocked(): void {
  const now = Date.now();
  if (now - lastLockNotice < 60000) return; // 60秒节流，401风暴不刷屏
  lastLockNotice = now;
  try { window.dispatchEvent(new CustomEvent('xy-app-locked')); } catch { /* 无所谓 */ }
}

function isApiPath(input: any): boolean {
  try {
    // 二〇三批·潜伏修：URL对象分支原来只取pathname——fetch(new URL('https://别家/api/x'))也会被当同源、
    // 把接入密钥带出门。跨域URL保留完整href，走下面的origin前缀判定自然不命中。
    const u = typeof input === 'string' ? input : input instanceof URL ? (input.origin === location.origin ? input.pathname + input.search : input.href) : typeof input?.url === 'string' ? input.url : '';
    return u.startsWith('/api/') || u.startsWith(`${location.origin}/api/`);
  } catch { return false; }
}

const rawFetch = window.fetch.bind(window);
window.fetch = ((input: any, init?: RequestInit) => {
  try {
    if (isApiPath(input)) {
      const k = getAppAccessKey();
      if (k) {
        const deviceId = getAppDeviceId();
        if (typeof Request !== 'undefined' && input instanceof Request && !init) {
          const h = new Headers(input.headers);
          // 第五八五〇批：开屏/设置里的“验证一把新钥匙”会显式带候选 x-app-key。
          // 包装层只补缺，不得拿 localStorage 里的旧错钥覆盖候选值，否则设备永远无法自救换钥。
          if (!h.has('x-app-key')) h.set('x-app-key', k);
          if (deviceId && !h.has('x-pgy-device-id')) h.set('x-pgy-device-id', deviceId);
          input = new Request(input, { headers: h });
        } else {
          // Request+init同传时按Fetch规范init.headers整包替换——先垫上原Request自带的headers再set，别弄丢
          const base = (typeof Request !== 'undefined' && input instanceof Request && !init?.headers) ? input.headers : init?.headers;
          const h = new Headers(base || {});
          if (!h.has('x-app-key')) h.set('x-app-key', k);
          if (deviceId && !h.has('x-pgy-device-id')) h.set('x-pgy-device-id', deviceId);
          init = { ...(init || {}), headers: h };
        }
      }
      return rawFetch(input, init).then((r) => {
        // 401+appLock 标记 = 服务器上了锁而这台设备钥匙缺/错 → 顶部横幅指路，别让功能"静默失灵"
        if (r.status === 401) { r.clone().json().then((d) => { if (d?.error === 'appLock') notifyLocked(); }).catch(() => {}); }
        return r;
      });
    }
  } catch { /* 包装层任何意外都退回原始 fetch，绝不拦请求 */ }
  return rawFetch(input, init);
}) as typeof window.fetch;

/** 聊天 WebSocket 连接时取钥匙拼查询串用（ws.ts 调用）。没填返回 ''。 */
export function appKeyQuery(): string {
  const k = getAppAccessKey();
  return k ? `?appkey=${encodeURIComponent(k)}` : '';
}
export { notifyLocked };
