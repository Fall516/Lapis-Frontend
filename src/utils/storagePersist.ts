// 二三七〇批·本机数据保险栓：向浏览器申请「持久存储」，给整库聊天史上保险。
// 病根：聊天全史/能力痕迹/收藏图片/录音/书全在 IndexedDB(companion_cache)+localStorage，
// 而全项目从没调过 navigator.storage.persist()——默认是 best-effort 存储，磁盘紧张时
// Chrome 按 LRU 静默整库清除、Safari 非常驻场景有 7 天脚本存储回收（ITP）。清了虽有
// GitHub 备份可拉回，但对用户就是一次"记忆全没了"的心脏骤停。persist() 一句话把本源
// 标成 persistent，浏览器此后不主动清（用户手清除外）。零网络、零提示词/缓存触碰。
// 注：iOS 主屏 PWA / 高互动 Chrome 站点会静默批准；拒绝也无害（维持现状，可再申请）。

export interface StoragePersistState {
  supported: boolean; // 浏览器有没有 navigator.storage.persisted/persist 这套 API
  persisted: boolean; // 已经是持久存储（=已上保险）
  usage: number;      // 本源已用字节数；拿不到= -1
  quota: number;      // 浏览器给本源的配额字节数；拿不到= -1
}

/** 与浏览器 StorageManager 同形的最小注入面，测试喂假体、生产走真 navigator。 */
export interface NavigatorStorageLike {
  storage?: {
    persisted?: () => Promise<boolean>;
    persist?: () => Promise<boolean>;
    estimate?: () => Promise<{ usage?: number; quota?: number }>;
  };
}

function liveNavigator(): NavigatorStorageLike | undefined {
  return typeof navigator !== 'undefined' ? (navigator as NavigatorStorageLike) : undefined;
}

/** 读当前保险状态（含占用/配额）。任何一步不支持或抛错都给保守值，绝不抛出。 */
export async function readStoragePersistState(nav: NavigatorStorageLike | undefined = liveNavigator()): Promise<StoragePersistState> {
  const s = nav?.storage;
  const supported = !!(s && typeof s.persisted === 'function' && typeof s.persist === 'function');
  let persisted = false;
  if (supported) {
    try { persisted = !!(await s!.persisted!()); } catch { /* 保守当未持久 */ }
  }
  let usage = -1;
  let quota = -1;
  if (s && typeof s.estimate === 'function') {
    try {
      const e = await s.estimate();
      if (Number.isFinite(e?.usage)) usage = Number(e.usage);
      if (Number.isFinite(e?.quota)) quota = Number(e.quota);
    } catch { /* 拿不到就显示 — */ }
  }
  return { supported, persisted, usage, quota };
}

/** 主动申请持久存储。true=批准（含本来就已持久）；false=被拒或不支持。绝不抛出。 */
export async function requestPersistentStorage(nav: NavigatorStorageLike | undefined = liveNavigator()): Promise<boolean> {
  const s = nav?.storage;
  if (!s || typeof s.persist !== 'function') return false;
  try {
    if (typeof s.persisted === 'function' && (await s.persisted())) return true;
    return !!(await s.persist());
  } catch {
    return false;
  }
}

/**
 * 开机保险栓：已持久=零动作；未持久才申请一次。被拒不重试不打扰（下次开机再试一次，
 * 随着使用互动积累浏览器会转批）。返回值仅供测试断言。
 */
export async function ensurePersistentStorageAtBoot(nav: NavigatorStorageLike | undefined = liveNavigator()): Promise<'already' | 'granted' | 'denied' | 'unsupported'> {
  const s = nav?.storage;
  if (!s || typeof s.persist !== 'function' || typeof s.persisted !== 'function') return 'unsupported';
  try {
    if (await s.persisted()) return 'already';
    return (await s.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/** 字节数人话化：设置卡「本机已存 1.2 GB · 浏览器额度 58 GB」用。负数/非法= '—'。 */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${Math.round(n)} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return gb >= 100 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
}
