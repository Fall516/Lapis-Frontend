export type DraftEntry = [conv: string, text: string];

/**
 * 一七一〇批：聊天草稿跨运行持久化。六〇二批把草稿按会话隔离进了内存 Map（切角色
 * 不串稿、页内导航不丢），但 iOS 对 PWA 的回收非常勤——切出去回个消息、锁个屏，
 * 整个 JS 上下文说杀就杀，打了一半的长段落随之蒸发；本项目部署又极频繁，每次
 * 「有新版本→点我载入」的整页重载同样清空内存草稿。这里给那张 Map 挂一层
 * localStorage 镜像：写点防抖（连续打字不刷盘），pagehide/切后台立即落盘兜住
 * 突然回收，冷启动时整账还原。发送/清空会把对应键从账本删掉并同样落盘，不会
 * 出现「话已发出、重启后草稿还魂」的鬼稿。存储失败（隐私模式/配额）静默降级回
 * 六〇二的纯内存行为——本模块是渐进增强，绝不拦输入主链路。
 */
const STORAGE_KEY = 'pgy-chat-drafts-v1';
/** 单条草稿落盘上限：足够放一整段长信；再长的（异常粘贴）只留头部。 */
export const DRAFT_TEXT_MAX = 8000;
/** 与 MessageInput 的 DRAFT_CONVS_MAX 同值：账本最多记这么多个会话的草稿。 */
export const DRAFT_ENTRIES_MAX = 48;
/** 整本账的字符预算（localStorage 配额按 UTF-16 计，这里同口径粗算），超了先丢最旧的。 */
const TOTAL_CHAR_BUDGET = 64 * 1024;
const FLUSH_DEBOUNCE_MS = 400;

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): DraftStorage | null {
  try {
    return window.localStorage;
  } catch {
    // Safari 隐私模式等环境连访问 localStorage 本身都可能抛错。
    return null;
  }
}

/** 解析持久化账本：坏形状整体判空，坏条目逐条丢弃，超长截断，超量只留最新（尾部）。 */
export function decodeDraftEntries(raw: string | null | undefined): DraftEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: DraftEntry[] = [];
    for (const entry of parsed) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'string') continue;
      const conv = entry[0];
      const text = entry[1].slice(0, DRAFT_TEXT_MAX);
      if (!conv || !text) continue;
      out.push([conv, text]);
    }
    return out.slice(-DRAFT_ENTRIES_MAX);
  } catch {
    return [];
  }
}

/** 序列化账本：清洗+封顶后仍超预算时从最旧端逐条丢；空账返回 null（调用方删键）。 */
export function encodeDraftEntries(entries: Iterable<DraftEntry>): string | null {
  const clean: DraftEntry[] = [];
  for (const entry of entries) {
    if (!Array.isArray(entry)) continue;
    const conv = typeof entry[0] === 'string' ? entry[0] : '';
    const text = typeof entry[1] === 'string' ? entry[1].slice(0, DRAFT_TEXT_MAX) : '';
    if (!conv || !text) continue;
    clean.push([conv, text]);
  }
  let kept = clean.slice(-DRAFT_ENTRIES_MAX);
  if (!kept.length) return null;
  let encoded = JSON.stringify(kept);
  while (kept.length > 1 && encoded.length > TOTAL_CHAR_BUDGET) {
    kept = kept.slice(1);
    encoded = JSON.stringify(kept);
  }
  return encoded;
}

export function readPersistedDrafts(storage: DraftStorage | null = defaultStorage()): DraftEntry[] {
  if (!storage) return [];
  try {
    return decodeDraftEntries(storage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

export function writePersistedDrafts(
  entries: Iterable<DraftEntry>,
  storage: DraftStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const encoded = encodeDraftEntries(entries);
    if (encoded === null) storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, encoded);
  } catch {
    // 配额满/隐私模式写失败：静默降级回纯内存草稿，绝不影响输入。
  }
}

/**
 * 防抖落盘器：schedule() 供每次键入调用（连续打字只在停顿后写一次盘）；
 * flush() 供 pagehide/切后台调用（立即落盘并取消在途定时器，兜住 iOS 突然回收）。
 */
export function createDraftFlusher(
  getEntries: () => DraftEntry[],
  storage: DraftStorage | null = defaultStorage(),
): { schedule: () => void; flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    writePersistedDrafts(getEntries(), storage);
  };
  const schedule = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(flush, FLUSH_DEBOUNCE_MS);
  };
  return { schedule, flush };
}

/** 把 flush 挂上「即将不可见」的两个信号；SSR/测试环境（无 window）零副作用。 */
export function installDraftLifecycleFlush(flush: () => void): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}
