import { beginSettingsRestore, isSettingsRestoreActive, settingsRestoreRevision, settingsRestoreRequestIsCurrent } from './settingsRestoreGate';
// ── 四三二〇批·设置档自动云备份（用户0813「设置必须长期有效，退出App/清后台都不能丢」）──
// 痛点史：透明度/模糊度/主题/角色设置曾因 ①localStorage 配额满静默丢写（3850 已有影子保险兜同机场景）
// ②换网址(HTTP→HTTPS)=全新空档案 ③系统清站点数据 而"搞着搞着就没了"。影子保险只救同机同源；
// 本模块把设置档整体存服务器一份：任何设备/网址/被清空的档案，填过接入密钥后自动拉回来。
// 备份内容 = fall-app 主档（主题方案/透明度模糊度/角色/通道/开关…全部 persist 状态，解析成对象
// 上送——服务器每日 GitHub 快照会递归剥 apiKey 等凭据字段，对象形态才剥得到）+ 主页/空间自定义散键。
// 刻意不备份：peek-key（恢复端本来就要先有钥匙才拉得到，存进包里=凭据多落一处）、
// 键盘视口记忆/待发件箱等设备态（kbroot 车道实证陈旧翻转记忆会造成输入框跳动，绝不能跨设备复活）。
// 节拍：设置一变→2分钟防抖推送（两次推送至少隔10分钟）+ 切后台即推 + 开机45秒对账推 + 6小时保险推；
// 全部先算指纹，与上次推成的一致=零请求。恢复：开机发现主档整个不存在（新网址/被清空）且已有接入
// 密钥 → 自动拉服务器档案写回 → markSettingsArchiveExternallyWritten()（3850 纪律：影子绝不反盖）→
// 整页重载一次生效；密钥还没填时每20秒守望一次（最多30分钟），用户在体检页填完钥匙即自动接力。
// 四六三〇批：悬案跨会话化——freshBoot 落盘「恢复未定论」标记，存续期一切自动推送封死（防会话2填钥
// 后默认档反推砸云端好备份）；非fresh会话 resumeUnresolvedRestore 接回：云档严格早于本源出生且本源
// ≤48h 自动覆盖接回，否则设置页亮牌二选一。服务器侧异源覆盖前轮转一代 .prev（GET ?prev=1 可救）。
import { serializeLiveAppSettingsForBackup, useAppStore, IMG_FIELDS, IMG_IDB_KEY, collectImgMap } from '../stores/appStore';
import { SETTINGS_ARCHIVE_KEY, getLastExternalArchiveWriteAt, readSettingsModeChoice } from './settingsArchiveGuard';
import { getAppAccessKey } from './appKey';
import { CLIENT_ERROR_ENDPOINT } from './clientErrorReport';
import { restoreBackupSettings } from './backupSettingsRestore';
import { synchronizeRestoredSettings, settingsRestoreEpoch } from './settingsRestoreEpoch';
import { navigateWhenVisible } from './reloadRecovery';
import { planUploadPart, uploadBlob } from './uploadBlobChannel';
import { LARGE_BODY_BYTES } from '../../shared/largeUploadRegistry.mjs';
import { autoConflictCopyDue, conflictCopyRetryDelay, conflictCopySaveRetryable, conflictCopyUploadRetryable, CONFLICT_COPY_SPACE_FULL_STATUS, type AutoConflictCopyRecord } from './settingsConflictCopyPolicy';

// 主档之外值得长期保存的用户自定义散键（HomePage/SpacePage 等直写 localStorage 的部分）。
// 名单只进不出：删键=老备份里的该键恢复时会被跳过（apply 只写快照里存在的键），无兼容包袱。
export const SETTINGS_EXTRA_KEYS = [
  'home-title',            // 主页标题（长按可改，默认 Lapis）
  'home-layout-custom',    // 主页块位置/缩放自定义
  'home-text-custom',      // 主页中段文字/字号自定义
  'space-text-custom',     // 空间页文字自定义
  'space-tiles-v2',        // 空间页瓦片布局（哪些功能摆在哪）
  'pgy-game-order-v1',     // 小游戏排序
  'xy-globalsearch-semantic-v1', // 全局搜索语义开关
  'xy-memcenter-semantic-v1',    // 记忆中心语义开关
  'pgy-reminder-feedback-v1',    // PWA提醒：总开关、声音、震动、亮光、系统通知、提前提醒
  'pgy-planner-sharing-v1',      // 时间规划是否给所有角色看见
  // ── 四六三〇批·N8全设置持久化审计补漏：以下用户设置/珍贵资产散键此前不在名单里，
  // 换网址/清站点即无声蒸发（tiles在名单里文件夹却不在＝恢复后布局残缺的病根）──
  'pgy-compact-ui-preferences-v1',      // 收起底部UI栏偏好（4080散键保险的正本）
  'pgy-role-interaction-preferences-v1',// 角色互动开关（用户直令"对角色的操作都要保存"）
  'theme-scheme-meta',                  // 主题方案排序/元信息
  'space-folders',                      // 空间页文件夹装什么（v6可编辑分组）
  'home-folders',                       // 主页文件夹分组
  'persona-legacy',                     // 人格传承快照+亲笔信（花过额度的珍贵资产；文本有界：每角色自动1+手动≤3份）
] as const;

// 单键体积护栏：超过此值的散键本次跳过（只丢这一键，绝不拖垮整包——服务器3MB上限一旦413，
// 主档+其余散键就全都推不上去了）。名单里最大的 persona-legacy 正常量级几十KB，400K=异常膨胀。
export const EXTRA_KEY_MAX_CHARS = 400_000;

// 主页便签环 home-note-ring-{aiId} 是每角色一条的动态键，静态名单写不下，按前缀单独收/还。
const HOME_NOTE_RING_PREFIX = 'home-note-ring-';

const LAST_HASH_LS = 'settings-cloud-last-hash';
const RESTORE_RELOAD_SS = 'settings-cloud-restore-reloaded';
// ── 四六三〇批·恢复未定论标记（跨会话，localStorage）──
// 4320的恢复闸(restoreGateClosed)是模块内存态，只活一个会话：新网址会话1无钥→守望30分钟到期/用户中途
// 关页，会话2起 freshBoot=false（本地已有开机默认档）→自动恢复永不再试+推送闸默认开→用户一填钥匙，
// 45秒对账推就拿新址默认档把云端唯一好备份砸掉（服务器单文件，一推即永灭）。
// 此标记在 freshBoot 会话落盘（值=首次开机时刻毫秒），存续期间自动推送一律不放行；
// 清除口子：恢复成功/云端确认为空/外部导入让路(4660)/用户手动「立即备份」(本机为准)/手动「云端覆盖本机」。
// 会话≥2的接回逻辑见 resumeUnresolvedRestore()：拿云档 receivedAt 与本源出生时刻消歧，48小时内自动接回，
// 超窗只亮牌不动手（长住本源可能已重新定制过，静默覆盖=制造新的"设置被重置"）。
const UNRESOLVED_LS = 'settings-cloud-unresolved-v1';
// 换址接回自动窗：出生标记距今≤48小时且云档严格更老（receivedAt<出生时刻）才自动覆盖恢复。
const UNRESOLVED_AUTO_RESTORE_MS = 48 * 3600 * 1000;

/** 本源"恢复未定论"标记：>0=首次开机时刻毫秒；0=没有（已定论或从未fresh过）。 */
export function settingsCloudUnresolvedSince(): number {
  try { return Number(localStorage.getItem(UNRESOLVED_LS)) || 0; } catch { return 0; }
}
// 1024·reviewer②：出生证据——只有 freshBoot 落标记时同写一份相同时刻；0917–1024 间普通冲突落下的旧标记没有它。
const UNRESOLVED_BIRTH_LS = 'settings-cloud-unresolved-birth-v1';
function setUnresolvedMarker(): void {
  try {
    if (!localStorage.getItem(UNRESOLVED_LS)) {
      const at = String(Date.now());
      localStorage.setItem(UNRESOLVED_LS, at);
      try { localStorage.setItem(UNRESOLVED_BIRTH_LS, at); } catch { reportCloudPushIssue('unresolved-without-birth', 'birth'); }
    }
  } catch { /* 写不进＝回到4320原行为（单会话闸），不更糟；缺出生证据时下个会话按冲突处理（安全侧） */ }
}
function clearUnresolvedMarker(): void {
  try { localStorage.removeItem(UNRESOLVED_LS); localStorage.removeItem(UNRESOLVED_BIRTH_LS); } catch { /* 清不掉只是多挡几轮自动推送，安全侧 */ }
}
function unresolvedMarkerHasBirthEvidence(): boolean {
  try { const since = localStorage.getItem(UNRESOLVED_LS); return !!since && localStorage.getItem(UNRESOLVED_BIRTH_LS) === since; } catch { return false; }
}
// ── 1024·F11③：普通推送冲突标记（与换址悬案分开）──
// 0917 起首绑时云端内容不同 / 409 旧 base 也落了 UNRESOLVED_LS，而 resumeUnresolvedRestore 把它当「本源出生时刻」：
// 冲突发生时云档必然更早，下个会话 48h 内就会用云端旧档把本机较新的设置静默盖掉。冲突只暂停自动推送并在设置页亮牌，
// 绝不触发自动接回；任一次推送成功 / 手动立即备份 / 手动或自动恢复 / 本机导入时定论清除。
const CONFLICT_LS = 'settings-cloud-conflict-v1';
const CONFLICT_COPY_HASH_LS = 'settings-cloud-conflict-copy-hash-v1';
const LARGE_SNAPSHOT_SAVED_AT_PREFIX = 'settings-cloud-large-snapshot-saved-at-v1:';
const CONFLICT_COPY_AUTO_LS = 'settings-cloud-conflict-copy-auto-v1';
const CONFLICT_COPY_FULL_LS = 'settings-cloud-conflict-copy-full-v1';
// 1206：localStorage 接近 5MB 配额时写标记可能静默失败，保留本页内存兜底防无限上传风暴。
let memConflictSince = 0;
let memConflictCopyAuto: AutoConflictCopyRecord | null = null;
let memConflictCopyFullSince = 0;
let chatYieldProbe: (() => boolean) | null = null;
/** 注册聊天在途让路探针：在途私聊发消息/上传期间，自动设置云备份暂缓，不与聊天抢上行。 */
export function setSettingsCloudBackupYieldProbe(probe: (() => boolean) | null): void {
  chatYieldProbe = probe;
}
function shouldYieldToChat(): boolean {
  try { return !!chatYieldProbe?.(); } catch { return false; }
}
/** 本机与云端推送冲突：>0=首次冲突时刻毫秒；0=没有。 */
export function settingsCloudConflictSince(): number {
  try { return Number(localStorage.getItem(CONFLICT_LS)) || memConflictSince; } catch { return memConflictSince; }
}
function setConflictMarker(): void {
  if (!memConflictSince) memConflictSince = Date.now();
  try { if (!localStorage.getItem(CONFLICT_LS)) localStorage.setItem(CONFLICT_LS, String(memConflictSince)); } catch { /* 写不进＝本会话靠内存兜底与返回错误挡住 */ }
}
function clearConflictMarker(): void {
  memConflictSince = 0;
  memConflictCopyAuto = null;
  memConflictCopyFullSince = 0;
  try { localStorage.removeItem(CONFLICT_LS); localStorage.removeItem(CONFLICT_COPY_FULL_LS); } catch { /* 清不掉只是多挡几轮自动推送，安全侧 */ }
}

export interface SettingsSnapshot {
  v: 1;
  savedAt: number;
  origin: string;
  archive: Record<string, unknown>;
  extras: Record<string, string>;
}

// FNV-1a 32位（够做"变没变"指纹；不承担任何安全职责）
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildSettingsSnapshot(): SettingsSnapshot | null {
  try { synchronizeRestoredSettings(); } catch { return null; }
  if (isSettingsRestoreActive()) return null;
  let archive: Record<string, unknown> | null = null;
  try {
    const raw = localStorage.getItem(SETTINGS_ARCHIVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    archive = parsed;
    // 云保险与手动整库备份同样以运行中 store 为准。若 localStorage 刚写败，不能把
    // 页面里已经打开的角色细项、二次折叠、昼夜配色等悄悄备成上一版。
    const live = JSON.parse(serializeLiveAppSettingsForBackup(useAppStore.getState() as any, raw));
    parsed.state = live.state;
    parsed.version = live.version;
  } catch { return null; }
  const extras: Record<string, string> = {};
  for (const k of SETTINGS_EXTRA_KEYS) {
    try {
      const v = localStorage.getItem(k);
      if (typeof v === 'string' && v && v.length <= EXTRA_KEY_MAX_CHARS) extras[k] = v; // 超限跳过该键，绝不拖垮整包
    } catch { /* 单键读不到就不带 */ }
  }
  // 主页便签环是每角色一条的动态键，静态名单覆盖不到，按前缀收进来（同一护栏/容错纪律）。
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(HOME_NOTE_RING_PREFIX)) continue;
      const v = localStorage.getItem(k);
      if (typeof v === 'string' && v && v.length <= EXTRA_KEY_MAX_CHARS) extras[k] = v;
    }
  } catch { /* 收不到就不带 */ }
  return { v: 1, savedAt: Date.now(), origin: location.origin, archive: archive!, extras };
}

export function snapshotHash(s: SettingsSnapshot): string {
  // savedAt 不参与指纹：内容没变就不算变
  return fnv1a(JSON.stringify({ archive: s.archive, extras: s.extras }));
}

/** 清理陈旧的大快照稳定时间戳键，最多保留当前指纹对应的一枚，防止 localStorage 随失败推送持续膨胀。 */
export function pruneTransportSnapshots(keepHash = ''): number {
  let removed = 0;
  try {
    const keepKey = keepHash ? LARGE_SNAPSHOT_SAVED_AT_PREFIX + keepHash : '';
    const stale: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LARGE_SNAPSHOT_SAVED_AT_PREFIX) && k !== keepKey) stale.push(k);
    }
    for (const k of stale) {
      localStorage.removeItem(k);
      removed += 1;
    }
  } catch { /* 清理失败不影响主流程 */ }
  return removed;
}

function stableTransportSnapshot(snap: SettingsSnapshot): SettingsSnapshot {
  const hash = snapshotHash(snap);
  const key = LARGE_SNAPSHOT_SAVED_AT_PREFIX + hash;
  pruneTransportSnapshots(hash);
  try {
    const existing = Number(localStorage.getItem(key));
    if (Number.isSafeInteger(existing) && existing > 0) return { ...snap, savedAt: existing };
    localStorage.setItem(key, String(snap.savedAt));
  } catch { /* 内容仍可上传；重试可能需要重新传分片 */ }
  return snap;
}

function clearTransportSnapshot(snap: SettingsSnapshot): void {
  try { localStorage.removeItem(LARGE_SNAPSHOT_SAVED_AT_PREFIX + snapshotHash(snap)); } catch { /* 后续只会复用相同的时间戳 */ }
}

export interface CloudBackupResult { ok: boolean; skipped?: string; savedAt?: number; bytes?: number; error?: string }
export interface SettingsConflictCopySummary { id: string; createdAt: number; baseVersion: string; cloudVersion: string; bytes: number }

let pushing = false;
let lastPushAttemptAt = 0;
let autoPushFailures = 0;
let autoPushBackoffUntil = 0;
const CLOUD_BASE_KEY = 'settings-cloud-base-v1';
let cloudBase: { epoch: string; version: string } | null = null;
let explicitRestoreEpoch: string | null = null;
try { cloudBase = JSON.parse(localStorage.getItem(CLOUD_BASE_KEY) || 'null'); } catch { /* unbound */ }
function rememberCloudBase(version: string, epoch: string): void {
  cloudBase = { version, epoch };
  try { localStorage.setItem(CLOUD_BASE_KEY, JSON.stringify(cloudBase)); } catch { /* memory still binds this tab */ }
}

/** 云端副本空间已满的时刻（毫秒）；0=没有。设置页据此提示现有副本都保留。 */
export function settingsCloudConflictCopyFullSince(): number {
  try { return Number(localStorage.getItem(CONFLICT_COPY_FULL_LS)) || memConflictCopyFullSince; } catch { return memConflictCopyFullSince; }
}

function rememberConflictCopyAttempt(spaceFull: boolean): void {
  const record: AutoConflictCopyRecord = { since: settingsCloudConflictSince(), at: Date.now() };
  memConflictCopyAuto = record;
  if (spaceFull) memConflictCopyFullSince = record.at;
  else memConflictCopyFullSince = 0;
  try {
    localStorage.setItem(CONFLICT_COPY_AUTO_LS, JSON.stringify(record));
    if (spaceFull) localStorage.setItem(CONFLICT_COPY_FULL_LS, String(record.at));
    else localStorage.removeItem(CONFLICT_COPY_FULL_LS);
  } catch { /* 记不上还有本会话内存兜底 */ }
}

function autoConflictCopyRecord(): AutoConflictCopyRecord | null {
  let disk: AutoConflictCopyRecord | null = null;
  try {
    const record = JSON.parse(localStorage.getItem(CONFLICT_COPY_AUTO_LS) || 'null');
    if (Number.isFinite(record?.since) && Number.isFinite(record?.at)) disk = record;
  } catch { /* fall through to memory */ }
  const mem = memConflictCopyAuto;
  if (!disk) return mem;
  if (!mem) return disk;
  const currentSince = settingsCloudConflictSince();
  if (mem.since === currentSince && disk.since !== currentSince) return mem;
  if (disk.since === currentSince && mem.since !== currentSince) return disk;
  return mem.at >= disk.at ? mem : disk;
}

let lastConflictCopyAttemptAt = 0;
let conflictCopyBusy = false;
let conflictCopyFailures = 0;
let conflictCopyRetryAt = 0;
type ConflictCopySaveResult = { ok: true; id: string } | { ok: false; error: string; retryable: boolean };
async function saveConflictSnapshot(
  snap: SettingsSnapshot,
  cloudVersion = '',
  baseVersion = cloudBase?.version || '',
  opts?: { automatic?: boolean; preUploadedSha256?: string; status?: Awaited<ReturnType<typeof settingsCloudStatus>> },
): Promise<ConflictCopySaveResult> {
  if (!getAppAccessKey()) return { ok: false, error: '缺少接入密钥', retryable: false };
  if (conflictCopyBusy) return { ok: false, error: '另一份冲突副本仍在保存', retryable: true };
  conflictCopyBusy = true;
  lastConflictCopyAttemptAt = Date.now();
  try {
    let sha256 = opts?.preUploadedSha256 || '';
    if (!sha256) {
      const transportSnap = stableTransportSnapshot(snap);
      const bytes = new TextEncoder().encode(JSON.stringify({ snapshot: transportSnap }));
      if (opts?.automatic) {
        const conflictSince = settingsCloudConflictSince();
        const fullSince = settingsCloudConflictCopyFullSince();
        if (conflictSince > 0 && fullSince >= conflictSince) {
          rememberConflictCopyAttempt(true);
          clearTransportSnapshot(snap);
          return { ok: false, error: '设置冲突副本空间已满；现有副本均保留，当前副本仍在本机', retryable: false };
        }
        const preStatus = opts.status ?? await settingsCloudStatus();
        const hasExactCapacity = Number.isFinite(preStatus?.conflictCopiesBytes) && Number.isFinite(preStatus?.conflictCopiesMaxBytes);
        const knownFull = hasExactCapacity
          ? Number(preStatus!.conflictCopiesBytes) + bytes.byteLength + 512 > Number(preStatus!.conflictCopiesMaxBytes)
          : preStatus?.conflictCopiesFull === true;
        if (knownFull) {
          rememberConflictCopyAttempt(true);
          clearTransportSnapshot(snap);
          return { ok: false, error: '设置冲突副本空间已满；现有副本均保留，当前副本仍在本机', retryable: false };
        }
      }
      const part = await planUploadPart('application/json', bytes);
      const uploaded = await uploadBlob(fetch, part, { stillWanted: () => !isSettingsRestoreActive() });
      if (!uploaded.ok) {
        if (uploaded.status === CONFLICT_COPY_SPACE_FULL_STATUS) rememberConflictCopyAttempt(true);
        if (uploaded.status === CONFLICT_COPY_SPACE_FULL_STATUS) clearTransportSnapshot(snap);
        return { ok: false, error: `分片上传未确认（${uploaded.kind}${uploaded.status ? ` ${uploaded.status}` : ''}）`,
          retryable: conflictCopyUploadRetryable(uploaded.kind, uploaded.status) };
      }
      sha256 = part.sha256;
    }
    const response = await fetch('/api/settings-backup/conflict-copies', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sha256, baseVersion, cloudVersion }),
      signal: AbortSignal.timeout(30000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true || typeof result.copy?.id !== 'string') {
      if (response.status === CONFLICT_COPY_SPACE_FULL_STATUS) rememberConflictCopyAttempt(true);
      if (response.status === CONFLICT_COPY_SPACE_FULL_STATUS) clearTransportSnapshot(snap);
      return { ok: false, error: result?.error || `HTTP ${response.status}`,
        retryable: conflictCopySaveRetryable(response.status) };
    }
    try { localStorage.setItem(CONFLICT_COPY_HASH_LS, snapshotHash(snap)); } catch { /* 云端副本已确认；记不上只会幂等重传 */ }
    rememberConflictCopyAttempt(false);
    conflictCopyFailures = 0;
    conflictCopyRetryAt = 0;
    clearTransportSnapshot(snap);
    return { ok: true, id: result.copy.id };
  } catch (error: any) {
    return { ok: false, error: error?.message || '冲突副本保存失败',
      retryable: error instanceof TypeError || error?.name === 'AbortError' || error?.name === 'TimeoutError' };
  }
  finally { conflictCopyBusy = false; }
}

export async function settingsCloudSaveConflictCopy(): Promise<CloudBackupResult> {
  if (settingsCloudConflictSince() === 0) return { ok: false, error: '当前没有待处理的设置冲突' };
  const snap = buildSettingsSnapshot();
  if (!snap) return { ok: false, error: '本机设置档还没建立或读取失败' };
  const status = await settingsCloudStatus();
  const saved = await saveConflictSnapshot(snap, status?.version || '');
  scheduleConflictCopyRetry(saved);
  return saved.ok ? { ok: true, skipped: 'conflict-copy-saved' }
    : { ok: false, error: `本机设置仍保留；冲突副本未确认：${saved.error}` };
}

export async function settingsCloudConflictCopies(): Promise<{ ok: boolean; copies: SettingsConflictCopySummary[]; error?: string }> {
  if (!getAppAccessKey()) return { ok: false, copies: [], error: '缺少接入密钥' };
  try {
    const response = await fetch('/api/settings-backup/conflict-copies', { signal: AbortSignal.timeout(20000) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true || !Array.isArray(result.copies)) {
      return { ok: false, copies: [], error: result?.error || `HTTP ${response.status}` };
    }
    return { ok: true, copies: result.copies };
  } catch (error: any) { return { ok: false, copies: [], error: error?.message || '副本列表暂时无法读取' }; }
}


export async function settingsCloudBackupNow(opts?: { force?: boolean; reconcile?: boolean }): Promise<CloudBackupResult> {
  try { synchronizeRestoredSettings(); } catch (error: any) { return { ok: false, error: error.message }; }
  if (isSettingsRestoreActive()) return { ok: true, skipped: 'restoring' };
  const restoreRevision = settingsRestoreRevision();
  if (!getAppAccessKey()) return { ok: false, error: '先在设置→系统体检里填一次接入密钥（云保险与查岗共用同一把）' };
  if (pushing) {
    if (autoPushEnabled()) schedulePush(DEBOUNCE_MS);
    return { ok: true, skipped: 'busy' };
  }
  const snap = buildSettingsSnapshot();
  if (!snap) return { ok: false, error: '本机设置档还没建立（或读取失败），没有可备份的内容' };
  const hash = snapshotHash(snap);
  // A verified cloud mismatch invalidates the local hash shortcut, but never
  // adopts a different cloud base or bypasses the existing conflict policy.
  if (!opts?.force && !opts?.reconcile) {
    try { if (localStorage.getItem(LAST_HASH_LS) === hash) return { ok: true, skipped: 'unchanged' }; } catch { /* 读不到照推 */ }
  }
  pushing = true;
  lastPushAttemptAt = Date.now();
  try {
    const epoch = settingsRestoreEpoch();
    const explicit = !!opts?.force || explicitRestoreEpoch === epoch;
    if (explicit || !cloudBase || cloudBase.epoch !== epoch) {
      const response = await fetch('/api/settings-backup', { signal: AbortSignal.timeout(30000) });
      const remote = await response.json();
      if (!response.ok || typeof remote.version !== 'string') return { ok: false, error: '云端版本未能确认，本机设置已保留' };
      if (!settingsRestoreRequestIsCurrent(restoreRevision)) return { ok: true, skipped: 'superseded-by-restore' };
      const same = remote.snapshot && snapshotHash(remote.snapshot) === hash;
      if (!explicit && !remote.empty && !same) {
        setConflictMarker();
        const protectedCopy = await saveConflictSnapshot(snap, String(remote.version || ''), cloudBase?.version || '', { automatic: true });
        scheduleConflictCopyRetry(protectedCopy);
        return { ok: false, error: protectedCopy.ok
          ? '云端已有不同设置；本机修改已另存为冲突副本，请选择立即备份或用云端覆盖本机'
          : `云端已有不同设置；本机修改仍留在本设备，冲突副本暂未确认（${protectedCopy.error}），请稍后重试` };
      }
      rememberCloudBase(remote.version, epoch);
    }
    const baseVersion = cloudBase!.version;
    let backupBody = JSON.stringify({ snapshot: snap, hash, baseVersion });
    let uploadedBlobSha256 = '';
    if (new TextEncoder().encode(backupBody).byteLength > LARGE_BODY_BYTES) {
      if (!explicit) {
        const preStatus = await settingsCloudStatus();
        if (preStatus?.ok && !preStatus.empty && typeof preStatus.version === 'string' && preStatus.version !== baseVersion) {
          setConflictMarker(); explicitRestoreEpoch = null;
          const protectedCopy = await saveConflictSnapshot(snap, preStatus.version, baseVersion, { automatic: true, status: preStatus });
          scheduleConflictCopyRetry(protectedCopy);
          if (protectedCopy.ok) return { ok: false, error: '云端设置已有新版本；本机设置已另存为冲突副本' };
          return { ok: false, error: `云端设置已有新版本；本机设置仍留在本设备，冲突副本暂未确认（${protectedCopy.error}）` };
        }
      }
      const transportSnap = stableTransportSnapshot(snap);
      const part = await planUploadPart('application/json', new TextEncoder().encode(JSON.stringify({ snapshot: transportSnap })));
      const uploaded = await uploadBlob(fetch, part);
      if (!uploaded.ok) return { ok: false, error: `设置快照分片未确认（${uploaded.kind}${uploaded.status ? ` ${uploaded.status}` : ''}）；本机设置已保留` };
      uploadedBlobSha256 = part.sha256;
      backupBody = JSON.stringify({ snapshotBlobSha256: part.sha256, hash, baseVersion });
    }
    const r = await fetch('/api/settings-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: backupBody,
      signal: AbortSignal.timeout(30000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 409 || r.status === 428) {
        setConflictMarker(); explicitRestoreEpoch = null;
        const protectedCopy = await saveConflictSnapshot(snap, String(d?.version || ''), baseVersion, {
          automatic: !explicit,
          ...(uploadedBlobSha256 ? { preUploadedSha256: uploadedBlobSha256 } : {}),
        });
        scheduleConflictCopyRetry(protectedCopy);
        if (protectedCopy.ok) return { ok: false, error: `${d?.error || `HTTP ${r.status}`}；本机设置已另存为冲突副本` };
        return { ok: false, error: `${d?.error || `HTTP ${r.status}`}；本机设置仍留在本设备，冲突副本暂未确认（${protectedCopy.error}）` };
      }
      return { ok: false, error: d?.error || `HTTP ${r.status}` };
    }
    if (typeof d.version !== 'string') return { ok: false, error: '云端尚未确认设置版本，本机修改已保留' };
    if (!settingsRestoreRequestIsCurrent(restoreRevision)) return { ok: true, skipped: 'superseded-by-restore' };
    rememberCloudBase(d.version, epoch);
    clearTransportSnapshot(snap);
    explicitRestoreEpoch = null;
    autoPushFailures = 0;
    autoPushBackoffUntil = 0;
    clearConflictMarker(); // CAS 通过＝云端就是本机绑定的那一代，冲突已不存在
    try { localStorage.setItem(LAST_HASH_LS, hash); } catch { /* 记不上下次多推一次，无害 */ }
    // 手动「立即备份」推成=用户拍板本机为准，本源恢复悬案就此定论（自动推送在未定论期根本进不来这里）
    if (opts?.force) clearUnresolvedMarker();
    return { ok: true, savedAt: d.savedAt, bytes: d.bytes, skipped: d.skipped };
  } catch (e: any) {
    return { ok: false, error: e?.message || '备份失败' };
  } finally { pushing = false; }
}

export async function settingsCloudStatus(): Promise<{
  ok: boolean; empty?: boolean; version?: string; receivedAt?: number; bytes?: number;
  conflictCopiesBytes?: number; conflictCopiesMaxBytes?: number; conflictCopiesFull?: boolean;
} | null> {
  if (!getAppAccessKey()) return null;
  try {
    const r = await fetch('/api/settings-backup/status', { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

export interface CloudRestoreResult { ok: boolean; restoredKeys?: number; receivedAt?: number; error?: string; warnings?: string[] }

/** 把已通过门禁取得的精确设置快照写回本设备；供云端当前档和 GitHub 指定代恢复共用。 */
export async function restoreSettingsSnapshot(
  snap: SettingsSnapshot,
  opts?: { noReload?: boolean; source?: 'manual' | 'automatic'; keepConflict?: boolean },
): Promise<CloudRestoreResult> {
  if (isSettingsRestoreActive()) return { ok: false, error: '正在导入备份，云端设置恢复已让路' };
  if (!snap?.archive || typeof snap.archive !== 'object' || Array.isArray(snap.archive)) {
    return { ok: false, error: '设置快照格式不完整' };
  }
  try {
    const extras: Record<string, string> = {};
    for (const [key, value] of Object.entries(snap.extras || {})) {
      if ((SETTINGS_EXTRA_KEYS.includes(key as any) || key.startsWith(HOME_NOTE_RING_PREFIX)) && typeof value === 'string') extras[key] = value;
    }
    const live = useAppStore.getState() as any;
    const retainedImages = { ...Object.fromEntries(IMG_FIELDS.map((field) => [field, live[field]])),
      __roleImages: collectImgMap(live.roles), __roomImages: collectImgMap(live.rooms), __userAvatar: live.userProfile.avatar || '' };
    const release = beginSettingsRestore();
    let restored: number;
    const heartbeatSync: Array<Promise<string | undefined>> = [];
    try {
      restored = await restoreBackupSettings({ __localStorage__: { ...extras, [SETTINGS_ARCHIVE_KEY]: JSON.stringify(snap.archive) }, __starlightIdb__: { [IMG_IDB_KEY]: retainedImages } },
        (completion) => { heartbeatSync.push(completion); }, opts?.source === 'manual' ? { heartbeatIntent: 'explicit-restore' } : undefined);
    }
    finally { release(); }
    clearUnresolvedMarker();
    if (opts?.keepConflict) setConflictMarker();
    else clearConflictMarker();
    // 自动接回旧档只恢复本机，不能把旧开关反推服务器。手动恢复等待有限控制请求，警告时留页供重试。
    const warnings = (await Promise.all(heartbeatSync)).filter((warning): warning is string => !!warning);
    try { localStorage.setItem(LAST_HASH_LS, snapshotHash({ ...snap, archive: snap.archive, extras: snap.extras || {} })); } catch { /* 无碍 */ }
    if (!opts?.noReload && warnings.length === 0) {
      try { sessionStorage.setItem(RESTORE_RELOAD_SS, '1'); } catch { /* 无碍 */ }
      setTimeout(() => { void navigateWhenVisible(); }, 250);
    }
    return { ok: true, restoredKeys: restored, ...(warnings.length ? { warnings } : {}) };
  } catch (e: any) { return { ok: false, error: e?.message || '设置恢复失败' }; }
}

/**
 * 从服务器拉回设置档。overwrite=false（自动恢复路径）只在本机主档整个不存在时动手；
 * 手动恢复（设置页按钮，用户已确认）传 overwrite=true 覆盖当前设置。
 * 写回顺序：主档 → 散键 → markSettingsArchiveExternallyWritten()（3850 纪律）→ 指纹对齐 → 整页重载。
 */
export async function settingsCloudRestoreNow(opts?: { overwrite?: boolean; noReload?: boolean; source?: 'manual' | 'automatic' }): Promise<CloudRestoreResult> {
  if (isSettingsRestoreActive()) return { ok: false, error: '正在导入备份，云端设置恢复已让路' };
  const restoreRevision = settingsRestoreRevision();
  const startedModeChoice = readSettingsModeChoice();
  if (!getAppAccessKey()) return { ok: false, error: '先填接入密钥' };
  let hasLocal = false;
  try { hasLocal = !!localStorage.getItem(SETTINGS_ARCHIVE_KEY); } catch { /* 读失败按无档处理 */ }
  if (hasLocal && !opts?.overwrite) return { ok: false, error: '本机已有设置档；要用云端覆盖请走设置页手动恢复' };
  try {
    const r = await fetch('/api/settings-backup', { signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: d?.error || `HTTP ${r.status}` };
    if (!d?.ok || !d?.snapshot?.archive || typeof d.snapshot.archive !== 'object') {
      return { ok: false, error: '服务器上还没有设置备份' };
    }
    // Recheck after the network wait: an old cloud response must not overwrite the selected file.
    if (!settingsRestoreRequestIsCurrent(restoreRevision)) return { ok: false, error: '云端旧设置已让路给刚导入的备份' };
    let snapshot = d.snapshot as SettingsSnapshot;
    const modeChoice = readSettingsModeChoice();
    const savedState = snapshot.archive.state;
    // Only an automatic response that waited across a new explicit choice yields
    // these three fields. Manual cloud restore and every other archive field keep
    // their existing semantics; the existing transaction writes the merged archive.
    if (opts?.source === 'automatic' && modeChoice && modeChoice !== startedModeChoice
      && savedState && typeof savedState === 'object' && !Array.isArray(savedState)) {
      snapshot = { ...snapshot, archive: { ...snapshot.archive, state: { ...savedState, ...modeChoice } } };
    }
    const restored = await restoreSettingsSnapshot(snapshot, { noReload: opts?.noReload, source: opts?.source });
    if (restored.ok && snapshot !== d.snapshot) {
      // The preserved local choice is not yet on the server. Keep the remote
      // fingerprint so the existing backup cadence can publish that difference.
      try { localStorage.setItem(LAST_HASH_LS, snapshotHash(d.snapshot)); } catch { /* next backup can retry */ }
    }
    if (restored.ok && typeof d.version === 'string') rememberCloudBase(d.version, settingsRestoreEpoch());
    return { ...restored, receivedAt: d.receivedAt };
  } catch (e: any) {
    return { ok: false, error: e?.message || '恢复失败' };
  }
}

export async function settingsCloudRestoreConflictCopyNow(id: string): Promise<CloudRestoreResult> {
  if (settingsCloudConflictSince() === 0) return { ok: false, error: '当前没有待处理的设置冲突' };
  if (!getAppAccessKey()) return { ok: false, error: '先填接入密钥' };
  if (isSettingsRestoreActive()) return { ok: false, error: '正在导入备份，请稍后再试' };
  const restoreRevision = settingsRestoreRevision();
  try {
    const response = await fetch(`/api/settings-backup/conflict-copies?id=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(120000) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true || !result.copy?.snapshot?.archive) {
      return { ok: false, error: result?.error || `HTTP ${response.status}` };
    }
    if (!settingsRestoreRequestIsCurrent(restoreRevision)) return { ok: false, error: '恢复已让路给刚开始的其他设置恢复' };
    const local = buildSettingsSnapshot();
    if (!local) return { ok: false, error: '当前本机设置无法读取；没有覆盖任何内容' };
    const localHash = snapshotHash(local);
    const target = result.copy.snapshot as SettingsSnapshot;
    if (localHash !== snapshotHash(target)) {
      const protectedCopy = await saveConflictSnapshot(local, String(result.copy.cloudVersion || ''));
      scheduleConflictCopyRetry(protectedCopy);
      if (!protectedCopy.ok) return { ok: false, error: `本机当前设置尚未另存（${protectedCopy.error}），没有覆盖任何内容` };
    }
    const latestLocal = buildSettingsSnapshot();
    if (!latestLocal || snapshotHash(latestLocal) !== localHash) {
      return { ok: false, error: '恢复期间本机设置又有变化；已保留原件，请重新点一次恢复' };
    }
    const restored = await restoreSettingsSnapshot(target, { source: 'manual', keepConflict: true });
    if (restored.ok) setConflictMarker();
    return restored;
  } catch (error: any) { return { ok: false, error: error?.message || '冲突副本恢复失败；本机设置仍保留' }; }
}

// ── 自动值守 ──
let inited = false;
let dirtyTimer: ReturnType<typeof setTimeout> | null = null;
let conflictCopyTimer: ReturnType<typeof setTimeout> | null = null;
// 二〇二六〇九一三批·新鲜度：服务器拼装(发送后离开根治)要读最新角色设定，同步不能等2分钟。
// 防抖收紧到2秒+最小间隔30秒；哈希去重仍是第一道闸——内容没变就是零请求，不会拖累滑杆/编辑。
const DEBOUNCE_MS = 2 * 1000;      // 设置停止变化2秒后推
const MIN_PUSH_GAP_MS = 30 * 1000; // 两次自动推送至少隔30秒
const HIDDEN_PUSH_GAP_MS = 10 * 1000; // 切后台推送的最小间隔

// 恢复闸：freshBoot（真·新档案）会话在「云端到底有没有旧档」有结论之前禁止一切自动推送——
// 否则恢复请求一次网络失败，45秒开机对账推就会把出厂默认反推上去，砸掉用户唯一的好备份。
// 放行时机：云端确认为空（没东西可砸）/ 恢复成功（马上整页重载）/ 备份导入让路(4660)。
// 四六三〇批注：守望30分钟到期只松这枚会话闸；盘上「未定论标记」仍封着自动推送（跨会话），
// 悬案由下个会话的 resumeUnresolvedRestore 接回或用户在设置页拍板——"到期当新档"的旧口径作废。
let restoreGateClosed = false;

function autoPushEnabled(): boolean {
  // 四六三〇批：未定论标记在＝本源还没跟云端对上户口，自动推送一律不放行（手动「立即备份」不走此闸，
  // 用户拍板即定论）。防的是跨会话场景：会话1守望到期后，会话2一填钥匙45秒对账推把云端好备份砸掉。
  return !isSettingsRestoreActive() && !restoreGateClosed && settingsCloudUnresolvedSince() === 0
    && settingsCloudConflictSince() === 0
    && !!useAppStore.getState().settingsCloudBackupEnabled && !!getAppAccessKey();
}

// 1024：云保险 10-12 起停更了 11 天没人知道（只有设置页一行小字）。自动推送失败或被冲突/悬案暂停时，
// 每会话上报一次原因（只有状态与服务器返回的错误短语，零设置内容）。
// 按闸分开：出生证据写不进（birth）不能占掉推送失败/暂停（push）那一次上报。
const cloudIssueReported = new Set<string>();
function reportCloudPushIssue(reason: string, gate = 'push'): void {
  if (cloudIssueReported.has(gate) || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  cloudIssueReported.add(gate);
  const days = (at: number) => (at ? `${Math.max(0, Math.round((Date.now() - at) / 86_400_000))}d` : '0');
  const body = JSON.stringify({ k: 'storage', m: `settings-cloud ${reason}`.slice(0, 200), p: 'settings-cloud', v: 'auto',
    s: `conflict=${days(settingsCloudConflictSince())} unresolved=${days(settingsCloudUnresolvedSince())} base=${cloudBase ? 1 : 0}` });
  void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
}
// 只报固定错误码，不带服务器/本地错误原文
function cloudErrorCode(error = ''): string {
  const http = /HTTP (\d{3})/.exec(error)?.[1];
  if (http) return http;
  for (const [re, code] of [[/新版本/, '409'], [/更新页面/, '428'], [/不同设置/, 'mismatch'], [/过大/, '413'], [/接入密钥|密钥/, 'no-key'],
    [/还没建立|读取失败/, 'no-archive'], [/版本未能确认|尚未确认/, 'version-unconfirmed'], [/较密/, '429'], [/恢复设置|恢复/, 'restoring']] as const) {
    if (re.test(error)) return code;
  }
  return /timeout|abort/i.test(error) ? 'timeout' : /fetch|network/i.test(error) ? 'network' : 'other';
}
function autoPush(): void {
  if (shouldYieldToChat()) { schedulePush(15_000); return; }
  void settingsCloudBackupNow().then((r) => {
    if (r.ok) {
      autoPushFailures = 0;
      autoPushBackoffUntil = 0;
    } else {
      autoPushFailures = Math.min(autoPushFailures + 1, 6);
      autoPushBackoffUntil = Date.now() + Math.min(MIN_PUSH_GAP_MS * 2 ** (autoPushFailures - 1), 15 * 60_000);
      reportCloudPushIssue(`push-failed code=${cloudErrorCode(r.error)}`);
    }
  });
}

function schedulePush(delay: number): void {
  if (dirtyTimer) clearTimeout(dirtyTimer);
  dirtyTimer = setTimeout(() => {
    dirtyTimer = null;
    if (!autoPushEnabled()) return;
    if (shouldYieldToChat()) { schedulePush(15_000); return; }
    const wait = Math.max(lastPushAttemptAt + MIN_PUSH_GAP_MS, autoPushBackoffUntil) - Date.now();
    if (wait > 0) { schedulePush(wait + 1000); return; }
    autoPush();
  }, delay);
}

function scheduleConflictCopy(delay: number): void {
  if (conflictCopyTimer) clearTimeout(conflictCopyTimer);
  conflictCopyTimer = setTimeout(() => {
    conflictCopyTimer = null;
    const conflictSince = settingsCloudConflictSince();
    if (conflictSince === 0 || !useAppStore.getState().settingsCloudBackupEnabled || !getAppAccessKey()) return;
    if (shouldYieldToChat()) { scheduleConflictCopy(15_000); return; }
    if (settingsCloudConflictCopyFullSince() >= conflictSince && settingsCloudConflictCopyFullSince() > 0) return;
    const snap = buildSettingsSnapshot();
    if (!snap) return;
    try { if (localStorage.getItem(CONFLICT_COPY_HASH_LS) === snapshotHash(snap)) return; } catch { /* 继续做幂等保存 */ }
    if (!autoConflictCopyDue(autoConflictCopyRecord(), settingsCloudConflictSince(), Date.now())) return;
    const wait = Math.max(lastConflictCopyAttemptAt + MIN_PUSH_GAP_MS, conflictCopyRetryAt) - Date.now();
    if (wait > 0) { scheduleConflictCopy(wait + 1000); return; }
    void saveConflictSnapshot(snap, '', cloudBase?.version || '', { automatic: true }).then((result) => {
      if (!result.ok) {
        reportCloudPushIssue(`conflict-copy-failed code=${cloudErrorCode(result.error)}`);
        scheduleConflictCopyRetry(result);
      }
    });
  }, delay);
}

function scheduleConflictCopyRetry(result: ConflictCopySaveResult): void {
  if (!result.ok && result.retryable && settingsCloudConflictSince() > 0) {
    const delay = conflictCopyRetryDelay(conflictCopyFailures++, MIN_PUSH_GAP_MS) + 1000;
    conflictCopyRetryAt = Date.now() + delay;
    scheduleConflictCopy(delay);
  }
}

/** A successfully imported local archive is the user's new choice; publish only if enabled. */
export function settingsRestoredLocally(): void {
  explicitRestoreEpoch = settingsRestoreEpoch();
  clearUnresolvedMarker();
  clearConflictMarker();
  restoreGateClosed = false;
  if (autoPushEnabled()) schedulePush(DEBOUNCE_MS);
}

async function attemptAutoRestore(freshBoot: boolean): Promise<void> {
  // 判据必须是调用方在 App 模块作用域定格的「出生快照」：挂载后现读 localStorage 会被
  // 开机链已写进的默认档骗到「已有档」（persist 只在 set() 时写盘，但开机链头几秒必有 set()）。
  // freshBoot=真·新档案 → 用覆盖语义拉回：此刻本机的"档"只是这一小会儿的出厂默认+开机噪声，
  // 服务器那份才是用户的真设置。
  if (!freshBoot) return;
  try {
    if (sessionStorage.getItem(RESTORE_RELOAD_SS)) return; // 本会话已恢复重载过，绝不循环
  } catch { /* sessionStorage 不可用时仍有 freshBoot 门槛：恢复重载后的新会话必非 freshBoot */ }
  restoreGateClosed = true;
  setUnresolvedMarker(); // 四六三〇批：悬案落盘跨会话生效——只要没定论，哪个会话都不许自动推送
  // 恢复尝试：成功=整页重载；「服务器还没有备份」=云端为空，开闸让本机成为第一份；
  // 网络类失败=重试三轮（15秒间隔）后保持关闸——宁可本会话不备份，绝不拿默认档砸旧备份。
  const tryRestore = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      // 四六六〇批：开火前给备份导入让路。无钥守望窗（最长30分钟）里用户完全来得及先用备份文件
      // 导入(importAllData 直写主档+打外部写标)再来填钥匙——此刻本机档案已是用户亲手选的状态，
      // 拿云端旧档覆盖+强制重载=把刚导入的一切静默砸掉。有外部直写=让路+放行推送，
      // 下一拍自动推送会把导入档送成云端新档（与「用户选谁谁说了算」总纪律一致）。
      if (getLastExternalArchiveWriteAt() > 0) { clearUnresolvedMarker(); restoreGateClosed = false; return; } // 导入=定论(4630)
      const r = await settingsCloudRestoreNow({ overwrite: true, source: 'automatic' });
      if (r.ok) return; // 250ms 后整页重载，闸保持关着也无所谓
      if (/还没有设置备份/.test(r.error || '')) { clearUnresolvedMarker(); restoreGateClosed = false; return; } // 云空=没东西可砸，本机当第一份
      await new Promise((res) => setTimeout(res, 15000));
    }
  };
  if (!getAppAccessKey()) {
    // 新档案上钥匙也还没填：守望30分钟（20秒一望，有界零常驻），体检页填完钥匙即自动接力恢复。
    // 没钥匙时 autoPushEnabled 本就为假。四六三〇批语义修订：到期只松本会话闸（模块态），
    // 未定论标记仍在盘上——跨会话推送继续封死，接回悬案交给下个会话的 resumeUnresolvedRestore()。
    // （4320原语义"到期开闸当新档"正是跨会话砸备份的破口：会话2一填钥匙默认档就反推上云。）
    let waited = 0;
    const iv = setInterval(() => {
      waited += 20000;
      if (waited >= 30 * 60000) { clearInterval(iv); restoreGateClosed = false; return; }
      if (getAppAccessKey()) {
        clearInterval(iv);
        void tryRestore();
      }
    }, 20000);
    return;
  }
  await tryRestore();
}

// ── 四六三〇批·跨会话接回悬案（freshBoot=false 但盘上有未定论标记的会话）──
// 场景：换新址后第一个会话没等到钥匙（守望到期/用户关页），本地已落了开机默认档。此后每次开机走这里：
//  · 云端为空 → 定论（本机成为第一份，开闸推送）；
//  · 云档严格早于本源出生（receivedAt < 标记时刻）且本源还年轻（≤48h）→ 判定为"换址前的旧设置"，
//    自动覆盖接回+整页重载（与 freshBoot 自动恢复同语义，只是晚了几个会话）；
//  · 云档比本源新（别的设备还在推）或本源已长住超48h（用户可能已在新址重新定制）→ 绝不静默动手，
//    保持推送封锁，设置页云保险卡亮"未接回"状态行，用户【用云端覆盖本机】或【立即备份】二选一定论。
// 无钥时同款30分钟有界守望（20秒一望），填钥即接力；到期不清标记（推送仍封，等下个会话再试）。
async function resumeUnresolvedRestore(): Promise<void> {
  if (settingsCloudUnresolvedSince() === 0) return;
  if (!unresolvedMarkerHasBirthEvidence()) {
    // 没有 freshBoot 出生证据＝旧版本里普通推送冲突落下的标记：转成冲突标记（仍封自动推送、设置页亮牌），绝不自动拿云端覆盖本机
    try { if (!localStorage.getItem(CONFLICT_LS)) localStorage.setItem(CONFLICT_LS, String(settingsCloudUnresolvedSince())); } catch { /* 写不进时下面清不清都不放行推送：unresolved 留着 */ return; }
    clearUnresolvedMarker();
    return;
  }
  try { if (sessionStorage.getItem(RESTORE_RELOAD_SS)) return; } catch { /* 判不了就继续，resolve内部各口子幂等 */ }
  restoreGateClosed = true; // 本会话推送闸同步关死（与盘上标记双保险）
  const resolveOnce = async (): Promise<void> => {
    if (getLastExternalArchiveWriteAt() > 0) { clearUnresolvedMarker(); restoreGateClosed = false; return; } // 导入=定论
    const st = await settingsCloudStatus();
    if (!st || !st.ok) return; // 网络失败：保持未定论，下个会话再试（宁可不推，绝不砸）
    if (st.empty) { clearUnresolvedMarker(); restoreGateClosed = false; return; }
    const since = settingsCloudUnresolvedSince();
    const receivedAt = Number(st.receivedAt) || 0;
    if (Date.now() - since <= UNRESOLVED_AUTO_RESTORE_MS && receivedAt > 0 && receivedAt < since) {
      const r = await settingsCloudRestoreNow({ overwrite: true, source: 'automatic' });
      if (r.ok) return; // 标记已在恢复内清除，250ms后整页重载
      return; // 拉失败：保持未定论
    }
    // 云档更新/本源长住：留给用户在设置页拍板（状态行见 SettingsCloudBackupCard）
  };
  if (!getAppAccessKey()) {
    let waited = 0;
    const iv = setInterval(() => {
      waited += 20000;
      if (waited >= 30 * 60000) { clearInterval(iv); return; }
      if (getAppAccessKey()) { clearInterval(iv); void resolveOnce(); }
    }, 20000);
    return;
  }
  await resolveOnce();
}

/** App 启动时挂一次：自动恢复检查 + 变更订阅推送 + 切后台推送 + 开机/保险节拍。幂等。 */
export function ensureSettingsCloudBackup(freshBoot = false): void {
  if (inited || typeof window === 'undefined') return;
  inited = true;
  const bootSnap = buildSettingsSnapshot();
  pruneTransportSnapshots(bootSnap ? snapshotHash(bootSnap) : '');
  void attemptAutoRestore(freshBoot);
  if (!freshBoot) void resumeUnresolvedRestore(); // 四六三〇批：非fresh会话接回换址悬案（无标记=空跑一次读盘）
  // 设置一变（zustand persist 同拍写档）→ 防抖推送。订阅整店变化：设置档本来就是整店快照。
  useAppStore.subscribe(() => {
    if (settingsCloudConflictSince() > 0) {
      if (useAppStore.getState().settingsCloudBackupEnabled && getAppAccessKey()) scheduleConflictCopy(DEBOUNCE_MS);
      return;
    }
    if (!autoPushEnabled()) return;
    schedulePush(DEBOUNCE_MS);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && settingsCloudConflictSince() > 0
      && useAppStore.getState().settingsCloudBackupEnabled && getAppAccessKey()) {
      if (shouldYieldToChat()) return;
      const snap = buildSettingsSnapshot();
      // iOS 切后台几秒内就会冻结连接；大体积(>LARGE_BODY_BYTES)冲突副本走前台闲时防抖，不在 hidden 发起 10 分片上传。
      if (snap && new TextEncoder().encode(JSON.stringify({ snapshot: snap })).byteLength <= LARGE_BODY_BYTES) scheduleConflictCopy(0);
      return;
    }
    if (document.visibilityState !== 'hidden' || !autoPushEnabled()) return;
    if (shouldYieldToChat() || Date.now() < autoPushBackoffUntil) return;
    if (Date.now() - lastPushAttemptAt < HIDDEN_PUSH_GAP_MS) return;
    const hiddenSnap = buildSettingsSnapshot();
    if (hiddenSnap && new TextEncoder().encode(JSON.stringify({ snapshot: hiddenSnap })).byteLength > LARGE_BODY_BYTES) return;
    autoPush(); // 指纹没变时内部自动跳过=零请求
  });
  window.setTimeout(() => {
    if (autoPushEnabled()) autoPush();
    else if (settingsCloudConflictSince() > 0 && useAppStore.getState().settingsCloudBackupEnabled && getAppAccessKey()) scheduleConflictCopy(0);
    else if (useAppStore.getState().settingsCloudBackupEnabled && getAppAccessKey() && (settingsCloudConflictSince() || settingsCloudUnresolvedSince())) reportCloudPushIssue('paused');
  }, 45000);
  window.setInterval(() => { if (autoPushEnabled()) autoPush(); }, 6 * 3600 * 1000);
}
