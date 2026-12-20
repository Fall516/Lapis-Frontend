// Vite 8.1 的 preloadError 带原 Error：CSS 有固定文案带确切地址；JS 原生 import() 错误在
// Safari 不带地址。数字 ID 只用于页面内提示，不持久化。
// 归属原则：只有能证明属于谁的失败，才允许在「它自己」重取成功后撤提示；无法证明一律保留人工入口。
//  · CSS：按地址归档，交 preloadAutoRecovery 等网络就绪后原地重挂；
//  · 无地址 JS：每个返回空模块的 lazySafe 尝试，必在自己的在途窗口内带一条自己的失败事件。
//    ①窗口内恰好一条事件的空尝试＝该事件确属它；②其余空尝试与其余事件（除带地址 CSS 外）
//    在重叠组内数目恰好相等时，才确定全属这些懒加载，且须它们全员重取成功才撤回。
//    任何一份最终失败、混入别处失败或数目对不上，一律保留。
const CSS_PRELOAD_ERROR = /Unable to preload CSS for (\S+)/;
const JS_IMPORT_ERROR = /dynamically imported module|Importing a module script failed|module script/i;
const MESSAGE_URL = /(?:https?:\/\/|\/assets\/)[^\s'"]+/;

export interface PreloadResourceFailure { id: number; url: string }

// 只含结构的观测（不含地址全文、query、用户内容），供设备回传账区分提示条来自哪类失败。
export type PreloadNoticeKind = 'css' | 'js' | 'lazy' | 'unknown';
export type PreloadNoticeResult = 'shown' | 'auto-withdrawn' | 'kept' | 'deploy-404';
export interface PreloadNoticeNote { result: PreloadNoticeResult; kind: PreloadNoticeKind; asset: string; tries: number; count: number }
let noticeObserver: ((note: PreloadNoticeNote) => void) | null = null;
const noticeAssets = new Map<number, string>();

export function setPreloadNoticeObserver(observer: ((note: PreloadNoticeNote) => void) | null): void {
  noticeObserver = observer;
}

export function notePreloadNotice(note: PreloadNoticeNote): void {
  try { noticeObserver?.(note); } catch { /* 观测失败不影响提示与恢复 */ }
}

/** 只取文件名；不合规（含 query/奇异字符）一律记 '?'，没有地址记 '-'。 */
export function preloadAssetBasename(url: string | undefined): string {
  if (!url) return '-';
  try {
    const name = new URL(url, 'http://asset.invalid').pathname.split('/').pop() || '';
    return /^[A-Za-z0-9._-]{1,80}$/.test(name) ? name : '?';
  } catch { return '?'; }
}

export interface LazyPreloadOwner { readonly onRecovered?: (id: number) => void }
interface Owner extends LazyPreloadOwner { state: 'pending' | 'ok' | 'failed'; joints: Set<Joint>; attempts: number }
interface Attempt { owner?: Owner; empty: boolean; events: number[] }
interface Group { attempts: Attempt[]; events: number[] }
interface Joint { ids: number[]; waiting: Set<Owner> }

let nextId = 0;
const activeAttempts = new Map<number, Attempt>();
let openGroup: Group | null = null;
const resources = new Map<number, PreloadResourceFailure>();
const resourceListeners = new Set<(failure: PreloadResourceFailure) => void>();

export function createLazyPreloadOwner(onRecovered?: (id: number) => void): LazyPreloadOwner {
  const owner: Owner = { onRecovered, state: 'pending', joints: new Set(), attempts: 0 };
  return owner;
}

export function beginLazyPreloadAttempt(owner?: LazyPreloadOwner): number {
  const id = ++nextId;
  if (owner) (owner as Owner).attempts += 1;
  if (!openGroup) openGroup = { attempts: [], events: [] };
  const attempt: Attempt = { owner: owner as Owner | undefined, empty: false, events: [] };
  openGroup.attempts.push(attempt);
  activeAttempts.set(id, attempt);
  return id;
}

/** 结束一次尝试；重叠组随最后一个尝试结束而关闭，返回此刻被确证归属给组内懒加载的提示 ID。 */
export function endLazyPreloadAttempt(id: number, outcome: { empty?: boolean } = {}): number[] {
  const attempt = activeAttempts.get(id);
  if (!attempt) return [];
  activeAttempts.delete(id);
  attempt.empty = outcome.empty === true;
  if (activeAttempts.size > 0 || !openGroup) return [];
  const closed = openGroup;
  openGroup = null;
  return attributeClosedGroup(closed);
}

function attributeClosedGroup(group: Group): number[] {
  const empties = group.attempts.filter((attempt) => attempt.empty);
  if (!empties.length) return [];
  const claimed = new Map<number, Attempt>();
  for (const attempt of empties) {
    if (attempt.events.length !== 1) continue;
    const id = attempt.events[0];
    // 同一事件被两个空尝试独占认领＝前提不成立（有空模块没带自己的事件），整组不归属。
    if (claimed.has(id)) return [];
    claimed.set(id, attempt);
  }
  const attributed: number[] = [];
  for (const [id, attempt] of claimed) if (attempt.owner && bind([id], [attempt.owner])) attributed.push(id);
  const claimers = new Set(claimed.values());
  const restAttempts = empties.filter((attempt) => !claimers.has(attempt));
  const restEvents = group.events.filter((id) => !claimed.has(id));
  const inRestWindow = (id: number) => restAttempts.some((attempt) => attempt.events.includes(id));
  if (restAttempts.length && restEvents.length === restAttempts.length
    && restAttempts.every((attempt) => attempt.owner && attempt.events.length > 0) && restEvents.every(inRestWindow)
    && bind(restEvents, restAttempts.map((attempt) => attempt.owner as Owner))) attributed.push(...restEvents);
  return attributed;
}

function bind(ids: number[], members: Owner[]): boolean {
  const owners = new Set(members);
  const failed = [...owners].find((owner) => owner.state === 'failed');
  if (failed) {
    noteLazy('kept', ids, failed);
    return false;
  }
  const joint: Joint = { ids, waiting: new Set([...owners].filter((owner) => owner.state !== 'ok')) };
  if (!joint.waiting.size) deliver(ids, members[members.length - 1]);
  else for (const owner of joint.waiting) owner.joints.add(joint);
  return true;
}

/** 一次 lazySafe 加载的最终结局：成功则清掉它在各组的等待，组内全员成功才撤回；失败则该组永不撤回。 */
export function settleLazyPreloadOwner(handle: LazyPreloadOwner, ok: boolean): void {
  const owner = handle as Owner;
  if (owner.state !== 'pending') return;
  owner.state = ok ? 'ok' : 'failed';
  for (const joint of owner.joints) {
    if (!ok) {
      for (const other of joint.waiting) if (other !== owner) other.joints.delete(joint);
      joint.waiting.clear();
      noteLazy('kept', joint.ids, owner);
      continue;
    }
    joint.waiting.delete(owner);
    if (!joint.waiting.size) deliver(joint.ids, owner);
  }
  owner.joints.clear();
}

function noteLazy(result: PreloadNoticeResult, ids: number[], owner?: Owner): void {
  const asset = noticeAssets.get(ids[0]) || '-';
  for (const id of ids) noticeAssets.delete(id);
  notePreloadNotice({ result, kind: 'lazy', asset, tries: owner?.attempts || 0, count: ids.length });
}

function deliver(ids: number[], owner?: Owner): void {
  noteLazy('auto-withdrawn', ids, owner);
  for (const id of ids) {
    resources.delete(id);
    try {
      if (owner?.onRecovered) owner.onRecovered(id);
      else dispatchRecovered(id);
    } catch { /* 提示层异常不能破坏已加载的页面 */ }
  }
}

function dispatchRecovered(id: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('pgy:preload-recovered', { detail: { provisionalId: id } }));
}

/** 样式表已原地重挂成功：撤回对应提示（只撤给定 ID）。 */
export function withdrawPreloadNotices(ids: Iterable<number>): void {
  for (const id of ids) {
    resources.delete(id);
    try { dispatchRecovered(id); } catch { /* 同上 */ }
  }
}

export function pendingPreloadResources(): PreloadResourceFailure[] {
  return [...resources.values()];
}

export function subscribePreloadResources(listener: (failure: PreloadResourceFailure) => void): () => void {
  resourceListeners.add(listener);
  return () => { resourceListeners.delete(listener); };
}

export function registerPreloadFailure(error: unknown): number {
  const noticeId = ++nextId;
  const message = error instanceof Error ? error.message : String(error || '');
  const css = message.match(CSS_PRELOAD_ERROR)?.[1];
  if (css) {
    notePreloadNotice({ result: 'shown', kind: 'css', asset: preloadAssetBasename(css), tries: 0, count: 1 });
    archive({ id: noticeId, url: css });
    return noticeId;
  }
  const js = JS_IMPORT_ERROR.test(message);
  const asset = js ? preloadAssetBasename(message.match(MESSAGE_URL)?.[0]) : '-';
  noticeAssets.set(noticeId, asset);
  if (noticeAssets.size > 64) noticeAssets.delete(noticeAssets.keys().next().value as number);
  notePreloadNotice({ result: 'shown', kind: js ? 'js' : 'unknown', asset, tries: 0, count: 1 });
  // 非 CSS 一律计入在途窗口（含无法识别的文案），数目对不上就不归属。
  openGroup?.events.push(noticeId);
  for (const attempt of activeAttempts.values()) attempt.events.push(noticeId);
  return noticeId;
}

function archive(failure: PreloadResourceFailure): void {
  resources.set(failure.id, failure);
  for (const listener of [...resourceListeners]) {
    try { listener(failure); } catch { /* 恢复调度异常不影响提示本身 */ }
  }
}
