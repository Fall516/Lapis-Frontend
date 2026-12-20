// 每角色长期人格证据库：本机 IndexedDB 为当前设备即时真相 + 云表 persona_materials 跨设备同步
// （三八〇批补三七一批遗留缺口：换设备后TA的人格原件/证据不再断线；0020迁移建表，仅 authenticated/
// service_role 可访问，anon 无权限）。同步是尽力而为：云端失败静默、绝不拦聊天，不调用模型。
// v2 的职责是保留“TA过去真实留下的原件”，不是产出一套要求TA执行的人格规则。
// 任何给模型看的片段都只能进末条 user 的动态层；本文件绝不参与稳定 systemPrompt 构建。
import type { Message } from '../types';
import { bjDayKey } from './bjTime.ts';
import { useAppStore } from '../stores/appStore';
import { idbAtomicUpdate, idbGet, idbSet } from './idbStore';
import { cleanThinkingDisplay, stripDisplayProtocols } from './stripDisplay';
import { personalityEvidenceBudget, wrapPersonalityEvidence } from './personalityEvidencePolicy';
import { supabase } from './supabase';
import { stripGenericStageDirections } from './expressionContinuity';
import { mergePersonaCloudOutbox, removeUploadedPersonaCloudOutbox } from './personalityCloudOutbox';

export type PersonalityFacet = 'voice' | 'choice' | 'view' | 'style' | 'quote';
export type PersonalityFeedback = 'like' | 'dislike';
export type PersonalityMaterialStatus = 'active' | 'outdated' | 'not-self';

export interface PersonalityMaterial {
  id: string;
  aiId: string;
  messageId: string;
  text: string;
  at: number;
  facets: PersonalityFacet[];
  schemaVersion?: 2;
  /** 用户当时实际可见、经显示层清洗的心理活动；没有就留空，绝不推测。 */
  visibleThinking?: string;
  /** 这条回复前最近一条用户原话的短摘，只用于相关性判断。 */
  context?: string;
  /** 当时所用模型的可读键；帮助区分TA的长期倾向与单一模型口癖。 */
  modelKey?: string;
  source?: 'chat' | 'roam' | 'game' | 'proactive' | 'other';
  feedback?: PersonalityFeedback;
  collected?: boolean;
  status?: PersonalityMaterialStatus;
  /** 本行最后一次被本机改动的时间戳（跨设备合并用：rev 大者胜）。 */
  rev?: number;
}

export interface PersonalityEvidenceSelection {
  text: string;
  evidenceIds: string[];
}

/** 初始底座待送达时的人格辅助补充：按底座余下的条数/字数选，排除普通轮已带的原件。 */
export interface PersonalityEvidenceOverride {
  maxItems: number;
  maxChars: number;
  exclude?: ReadonlySet<string>;
}

export interface PersonalityUseRecord {
  at: number;
  purpose: 'chat' | 'hidden' | 'roam' | 'handoff' | 'self-review';
  evidenceIds: string[];
}

const keyFor = (aiId: string) => `personality-library-v2:${aiId}`;
const legacyKeyFor = (aiId: string) => `personality-library-v1:${aiId}`;
const usageKeyFor = (aiId: string) => `personality-evidence-use-v1:${aiId}`;
const locks = new Map<string, Promise<void>>();
const reviewCache = new Map<string, { at: number; value: PersonalityEvidenceSelection }>();
const libraryCache = new Map<string, { at: number; rows: PersonalityMaterial[] }>();
const rowTermCache = new Map<string, { sig: string; terms: Set<string> }>();

function normalizedText(value: unknown, max: number): string {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function facetsOf(text: string): PersonalityFacet[] {
  const facets = new Set<PersonalityFacet>(['voice', 'style', 'quote']);
  if (/我(?:会|想|更愿意|宁愿|不要|不想|选择|决定|倾向)|如果是我|比起.{0,20}我/.test(text)) facets.add('choice');
  if (/我(?:觉得|认为|相信|在意|不认同|看重)|在我看来|对我来说|我眼里|我心里/.test(text)) facets.add('view');
  return [...facets];
}

function currentModelKey(aiId: string): string {
  const app = useAppStore.getState();
  const role = app.roles.find((r) => r.id === aiId);
  if (!role) return '';
  if (role.transportMode === 'A') return normalizedText(role.subModel || role.model || 'claude-cli', 120);
  const conn = app.apiConnections.find((c) => c.id === role.connectionId);
  return normalizedText(role.model || conn?.model || '', 120);
}

function previousUserContext(message: Message, messages?: Message[]): string {
  if (!messages?.length) return '';
  const idx = messages.findIndex((m) => m.id === message.id);
  if (idx < 0) return '';
  for (let i = idx - 1; i >= Math.max(0, idx - 6); i--) {
    const m = messages[i];
    if (m.role !== 'user' || (m.roomId || null) !== (message.roomId || null)) continue;
    if (!m.roomId && (m.aiId || 'companion') !== (message.aiId || 'companion')) continue;
    return normalizedText(stripDisplayProtocols(m.content || ''), 260);
  }
  return '';
}

function materialFromMessage(message: Message, messages?: Message[], captureCurrentModel = true): PersonalityMaterial | null {
  if (!message || message.role !== 'assistant' || message.roomId || message.receipts?.length) return null;
  const aiId = String(message.aiId || 'companion');
  const text = normalizedText(stripDisplayProtocols(message.content || ''), 4000);
  if (text.length < 6 || /^（[^（）]{1,160}）$/.test(text) || /^⚠️/.test(text)) return null;
  const app = useAppStore.getState();
  const collected = (app.collectedMsgs || []).some((c) => c.id === message.id);
  const visibleThinking = normalizedText([
    message.innerVoice ? `心声：${message.innerVoice}` : '',
    message.thinking ? `提供方thinking：${cleanThinkingDisplay(message.thinking)}` : '',
  ].filter(Boolean).join('\n'), 3000);
  return {
    id: `${aiId}:${String(message.id || `${message.timestamp || Date.now()}`)}`,
    aiId,
    messageId: String(message.id || ''),
    text,
    at: Number(message.timestamp || Date.now()),
    facets: facetsOf(text),
    schemaVersion: 2,
    ...(visibleThinking ? { visibleThinking } : {}),
    ...(previousUserContext(message, messages) ? { context: previousUserContext(message, messages) } : {}),
    ...(captureCurrentModel && currentModelKey(aiId) ? { modelKey: currentModelKey(aiId) } : {}),
    source: 'chat',
    ...(collected ? { collected: true } : {}),
    status: 'active',
  };
}

function normalizeMaterial(row: PersonalityMaterial): PersonalityMaterial {
  const text = normalizedText(row?.text, 4000);
  return {
    id: String(row?.id || `${row?.aiId || 'companion'}:${row?.messageId || row?.at || Date.now()}`),
    aiId: String(row?.aiId || 'companion'),
    messageId: String(row?.messageId || ''),
    text,
    at: Number(row?.at || Date.now()),
    facets: Array.isArray(row?.facets) ? row.facets : facetsOf(text),
    schemaVersion: 2,
    ...(row?.visibleThinking ? { visibleThinking: normalizedText(row.visibleThinking, 3000) } : {}),
    ...(row?.context ? { context: normalizedText(row.context, 260) } : {}),
    ...(row?.modelKey ? { modelKey: normalizedText(row.modelKey, 120) } : {}),
    source: row?.source || 'chat',
    ...(row?.feedback ? { feedback: row.feedback } : {}),
    ...(row?.collected ? { collected: true } : {}),
    status: row?.status || 'active',
    ...(typeof row?.rev === 'number' ? { rev: row.rev } : {}),
  };
}

function mergeMaterial(old: PersonalityMaterial | undefined, fresh: PersonalityMaterial): PersonalityMaterial {
  if (!old) return fresh;
  return normalizeMaterial({
    ...old,
    ...fresh,
    visibleThinking: fresh.visibleThinking || old.visibleThinking,
    context: fresh.context || old.context,
    modelKey: old.modelKey || fresh.modelKey,
    feedback: old.feedback || fresh.feedback,
    collected: old.collected || fresh.collected,
    status: old.status || fresh.status,
  });
}

function sameMaterial(a: PersonalityMaterial | undefined, b: PersonalityMaterial): boolean {
  if (!a) return false;
  const left = normalizeMaterial(a);
  const right = normalizeMaterial(b);
  return left.id === right.id
    && left.aiId === right.aiId
    && left.messageId === right.messageId
    && left.text === right.text
    && left.at === right.at
    && left.facets.join('|') === right.facets.join('|')
    && (left.visibleThinking || '') === (right.visibleThinking || '')
    && (left.context || '') === (right.context || '')
    && (left.modelKey || '') === (right.modelKey || '')
    && (left.source || '') === (right.source || '')
    && (left.feedback || '') === (right.feedback || '')
    && !!left.collected === !!right.collected
    && (left.status || 'active') === (right.status || 'active');
}

async function withLock(aiId: string, job: () => Promise<void>): Promise<void> {
  const prev = locks.get(aiId) || Promise.resolve();
  // 缓存失效必须放 finally：job 抛错时也要清。旧版把 libraryCache.delete 放在 .then 里，
  // 一旦 job 中途失败（如 idbSet 出错），2分钟内的 getPersonalityLibrary 会返回仍含"已删原件"
  // 的旧快照 → 下一次 harvest 读到它再整包写回 = 删除复活（三八四批修，与红线"记忆按用户意图走"一致）。
  const next = prev.then(job).catch(() => {}).finally(() => {
    libraryCache.delete(aiId);
    if (locks.get(aiId) === next) locks.delete(aiId);
  });
  locks.set(aiId, next);
  await next;
}

// ── 三八〇批·跨设备云同步 ──
// 写侧：每次写入把本机原件与待推素材ID小目录放进同一个 IndexedDB 原子事务（正文不复制第二份）；
//       持久目录2.5秒防抖按ID取最新原件 upsert，失败留箱 30 秒后重试，目录封顶 500 行。
// 读侧：每角色每 10 分钟最多拉一次云端，按 rev 大者胜合并进本机（先设时间戳再拉，防递归）。
// App重启后首次读取会续传，并把升级前已有V2原件一次性补种进云端；删除/清库同步移出待推箱。
// 全程零模型、零常驻，供图证据/浮现选取的读路径完全不变。
const cloudOutboxKeyFor = (aiId: string) => `personality-cloud-outbox-v1:${aiId}`;
const cloudSeedKeyFor = (aiId: string) => `personality-cloud-seeded-v1:${aiId}`;
const pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pushInflight = new Map<string, Promise<void>>();
const seedInflight = new Map<string, Promise<void>>();
const seededRoles = new Set<string>();
const lastPullAt = new Map<string, number>();
const PULL_INTERVAL_MS = 10 * 60_000;
const PUSH_DEBOUNCE_MS = 2500;
const PUSH_RETRY_MS = 30_000;

function armPushTimer(aiId: string, delay: number): void {
  if (pushTimers.has(aiId)) return;
  pushTimers.set(aiId, setTimeout(() => { pushTimers.delete(aiId); void flushCloudPush(aiId); }, delay));
}

async function flushCloudPushNow(aiId: string): Promise<void> {
  const outboxKey = cloudOutboxKeyFor(aiId);
  const libraryKey = keyFor(aiId);
  let rows: PersonalityMaterial[] = [];
  try {
    rows = await idbAtomicUpdate([outboxKey, libraryKey], (values) => {
      const pendingIds = mergePersonaCloudOutbox(values[outboxKey], []);
      const library = Array.isArray(values[libraryKey])
        ? (values[libraryKey] as PersonalityMaterial[]).map(normalizeMaterial).filter((row) => row.text)
        : [];
      const byId = new Map(library.map((row) => [row.id, row]));
      const validIds = pendingIds.filter((id) => byId.has(id));
      const batch = validIds.slice(0, 100).map((id) => byId.get(id)!).filter(Boolean);
      return validIds.length
        ? { set: { [outboxKey]: validIds }, result: batch }
        : { del: [outboxKey], result: [] };
    });
  }
  catch { armPushTimer(aiId, PUSH_RETRY_MS); return; }
  if (!rows.length) return;
  let ok = false;
  try {
    const { error } = await supabase.from('persona_materials').upsert(
      rows.map((r) => ({ id: r.id, ai_id: aiId, payload: r, updated_at: new Date().toISOString() })),
      { onConflict: 'id' },
    );
    ok = !error;
  } catch { /* 云不可用，留箱重试 */ }
  if (!ok) { armPushTimer(aiId, PUSH_RETRY_MS); return; }
  let remaining = 0;
  try {
    remaining = await idbAtomicUpdate([outboxKey, libraryKey], (values) => {
      const library = Array.isArray(values[libraryKey])
        ? (values[libraryKey] as PersonalityMaterial[]).map(normalizeMaterial).filter((row) => row.text)
        : [];
      const next = removeUploadedPersonaCloudOutbox<PersonalityMaterial>(values[outboxKey], rows, library);
      return next.length
        ? { set: { [outboxKey]: next }, result: next.length }
        : { del: [outboxKey], result: 0 };
    });
  } catch { armPushTimer(aiId, PUSH_RETRY_MS); return; }
  if (remaining) armPushTimer(aiId, 1000);
}

async function flushCloudPush(aiId: string): Promise<void> {
  const active = pushInflight.get(aiId);
  if (active) return active;
  const job = flushCloudPushNow(aiId).finally(() => {
    if (pushInflight.get(aiId) === job) pushInflight.delete(aiId);
  });
  pushInflight.set(aiId, job);
  return job;
}

async function ensureDurableCloudSeed(aiId: string, rows: PersonalityMaterial[]): Promise<void> {
  if (seededRoles.has(aiId)) return;
  const active = seedInflight.get(aiId);
  if (active) return active;
  const outboxKey = cloudOutboxKeyFor(aiId);
  const seedKey = cloudSeedKeyFor(aiId);
  // 历史库若已很大，持久补写箱仍只保留500条：先放最近原件，再把明确反馈/收藏放队尾，
  // 让封顶优先淘汰普通旧话而不是用户亲手标记的高价值证据。
  const seedRows = [
    ...rows.slice(-500),
    ...rows.filter((row) => !!row.feedback || !!row.collected),
  ];
  const job = idbAtomicUpdate([outboxKey, seedKey], (values) => {
    const seeded = !!values[seedKey];
    const next = seeded
      ? mergePersonaCloudOutbox(values[outboxKey], [])
      : mergePersonaCloudOutbox(values[outboxKey], seedRows);
    const set: Record<string, unknown> = { [seedKey]: Date.now() };
    if (next.length) set[outboxKey] = next;
    return { set, result: next.length };
  }).then((pending) => {
    seededRoles.add(aiId);
    if (pending) armPushTimer(aiId, 0); // App重启/升级后的持久积压立即自愈，不等下一次写入。
  }).catch(() => { /* IDB暂不可用就不记完成，下次读取继续尝试 */ }).finally(() => {
    if (seedInflight.get(aiId) === job) seedInflight.delete(aiId);
  });
  seedInflight.set(aiId, job);
  return job;
}

async function pullCloudMerge(aiId: string): Promise<void> {
  try {
    const { data, error } = await supabase.from('persona_materials')
      .select('id,payload').eq('ai_id', aiId).limit(1000);
    if (error || !Array.isArray(data) || !data.length) return;
    let changed = false;
    const dead = tombstones(aiId);
    const clearedTs = clearedAt(aiId);
    await withLock(aiId, async () => {
      const rows = await getPersonalityLibrary(aiId);
      const byId = new Map(rows.map((x) => [x.id, x]));
      for (const item of data as { id: unknown; payload?: PersonalityMaterial }[]) {
        const cloud = item?.payload;
        if (!cloud || !String(cloud.text || '').trim()) continue;
        const id = String(item.id);
        if (dead.has(id)) continue; // 本机删过的不复活
        if (clearedTs && (cloud.rev || 0) < clearedTs) continue; // 清库之前的云端旧行不复活
        const local = byId.get(id);
        if (!local || (cloud.rev || 0) > (local.rev || 0)) {
          byId.set(id, normalizeMaterial({ ...cloud, id }));
          changed = true;
        }
      }
      if (changed) await idbSet(keyFor(aiId), [...byId.values()].sort((a, b) => a.at - b.at));
    });
    if (changed) reviewCache.delete(aiId);
  } catch { /* 云不可用=保持本机现状 */ }
}

function maybePullCloud(aiId: string): void {
  const t = lastPullAt.get(aiId) || 0;
  if (Date.now() - t < PULL_INTERVAL_MS) return;
  lastPullAt.set(aiId, Date.now()); // 先记时间再拉：pullCloudMerge 内部会再走 getPersonalityLibrary，防递归
  void pullCloudMerge(aiId);
}

// 删除墓碑账：本机删了某条/清了库之后，即使云端删除那一下没成功，拉取也不许把它复活。
// 单条删除记 id（封顶200）；清库记时间戳，rev 早于它的云端行一律不进本机。localStorage 持久。
const TOMB_KEY = (aiId: string) => `pgy-persona-tombstones-v1:${aiId}`;
const CLEARED_KEY = (aiId: string) => `pgy-persona-cleared-at-v1:${aiId}`;
function tombstones(aiId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(TOMB_KEY(aiId)) || '[]')); } catch { return new Set(); }
}
function tombstoneAdd(aiId: string, id: string): void {
  try {
    const s = [...tombstones(aiId), id].slice(-200);
    localStorage.setItem(TOMB_KEY(aiId), JSON.stringify(s));
  } catch { /* 存不进就靠云删成功兜底 */ }
}
function clearedAt(aiId: string): number {
  return Number(localStorage.getItem(CLEARED_KEY(aiId)) || 0);
}

/** 写入统一出口：本机落盘 + 改动行盖 rev 进待推箱。所有写路径必须走这里，别再裸调 idbSet。 */
async function persistRows(aiId: string, rows: PersonalityMaterial[], changed: PersonalityMaterial[]): Promise<void> {
  const now = Date.now();
  for (const r of changed) r.rev = now;
  const libraryKey = keyFor(aiId);
  const outboxKey = cloudOutboxKeyFor(aiId);
  await idbAtomicUpdate([libraryKey, outboxKey], (values) => {
    // 重新读取事务里的最新本机库再合并 changed：另一个标签页在本轮异步准备期间写入的新素材不能被旧快照整包覆盖。
    const latest = Array.isArray(values[libraryKey])
      ? (values[libraryKey] as PersonalityMaterial[]).map(normalizeMaterial).filter((row) => row.text)
      : rows;
    const byId = new Map(latest.map((row) => [row.id, row]));
    for (const row of changed) byId.set(row.id, row);
    const mergedRows = [...byId.values()].sort((a, b) => a.at - b.at);
    return {
      set: {
        [libraryKey]: mergedRows,
        [outboxKey]: mergePersonaCloudOutbox(values[outboxKey], changed),
      },
      result: undefined,
    };
  });
  if (changed.length) armPushTimer(aiId, PUSH_DEBOUNCE_MS);
}

export async function getPersonalityLibrary(aiId: string): Promise<PersonalityMaterial[]> {
  maybePullCloud(aiId); // 跨设备：后台按节流拉云端合并，本次调用仍立即返回本机数据
  try {
    const cached = libraryCache.get(aiId);
    if (cached && Date.now() - cached.at < 2 * 60_000) {
      await ensureDurableCloudSeed(aiId, cached.rows);
      return cached.rows;
    }
    const v2 = await idbGet<PersonalityMaterial[]>(keyFor(aiId));
    if (Array.isArray(v2)) {
      const rows = v2.map(normalizeMaterial).filter((r) => r.text);
      await ensureDurableCloudSeed(aiId, rows);
      libraryCache.set(aiId, { at: Date.now(), rows });
      return rows;
    }
    // v1只在首次升级时读取一次；写下v2后，以后删除/清空不会被旧键“复活”。
    const legacy = await idbGet<PersonalityMaterial[]>(legacyKeyFor(aiId));
    const migrated = (Array.isArray(legacy) ? legacy : []).map(normalizeMaterial).filter((r) => r.text);
    await idbSet(keyFor(aiId), migrated);
    await ensureDurableCloudSeed(aiId, migrated);
    libraryCache.set(aiId, { at: Date.now(), rows: migrated });
    return migrated;
  } catch { return []; }
}

export function harvestPersonalityMessage(message: Message): void {
  if (!message || message.role !== 'assistant' || message.roomId || message.receipts?.length) return;
  const aiId = String(message.aiId || 'companion');
  // 动态取当前聊天只为补前一条用户上下文；失败时仍保存回复与可见thinking。
  void import('../stores/chatStore').then(async ({ useChatStore }) => {
    const row = materialFromMessage(message, useChatStore.getState().messages);
    if (!row) return;
    await withLock(aiId, async () => {
      const rows = await getPersonalityLibrary(aiId);
      const idx = rows.findIndex((x) => x.id === row.id);
      const next = idx >= 0 ? mergeMaterial(rows[idx], row) : row;
      if (idx >= 0) rows[idx] = next; else rows.push(next);
      await persistRows(aiId, rows, [next]);
    });
  }).catch(() => {
    const row = materialFromMessage(message);
    if (!row) return;
    void withLock(aiId, async () => {
      const rows = await getPersonalityLibrary(aiId);
      const idx = rows.findIndex((x) => x.id === row.id);
      const next = idx >= 0 ? mergeMaterial(rows[idx], row) : row;
      if (idx >= 0) rows[idx] = next; else rows.push(next);
      await persistRows(aiId, rows, [next]);
    });
  });
}

/** 漫游等没有落成普通聊天气泡的真实TA话音，也进入同一角色的本机证据账。 */
export async function harvestPersonalityEvent(input: {
  id: string;
  aiId: string;
  text: string;
  visibleThinking?: string;
  context?: string;
  at?: number;
  modelKey?: string;
  source: PersonalityMaterial['source'];
}): Promise<void> {
  const text = normalizedText(stripDisplayProtocols(input.text || ''), 4000);
  if (text.length < 6) return;
  const row: PersonalityMaterial = {
    id: `${input.aiId}:${input.id}`,
    aiId: input.aiId,
    messageId: input.id,
    text,
    at: Number(input.at || Date.now()),
    facets: facetsOf(text),
    schemaVersion: 2,
    ...(input.visibleThinking ? { visibleThinking: normalizedText(cleanThinkingDisplay(input.visibleThinking), 3000) } : {}),
    ...(input.context ? { context: normalizedText(input.context, 260) } : {}),
    ...(input.modelKey ? { modelKey: normalizedText(input.modelKey, 120) } : {}),
    source: input.source || 'other',
    status: 'active',
  };
  await withLock(input.aiId, async () => {
    const rows = await getPersonalityLibrary(input.aiId);
    const idx = rows.findIndex((x) => x.id === row.id);
    const next = idx >= 0 ? mergeMaterial(rows[idx], row) : row;
    if (idx >= 0) rows[idx] = next; else rows.push(next);
    await persistRows(input.aiId, rows, [next]);
  });
}

export async function backfillPersonalityLibrary(aiId: string, messages: Message[]): Promise<PersonalityMaterial[]> {
  let result: PersonalityMaterial[] = [];
  await withLock(aiId, async () => {
    const existing = await getPersonalityLibrary(aiId);
    const byId = new Map(existing.map((x) => [x.id, x]));
    const changed: PersonalityMaterial[] = [];
    for (const message of messages) {
      if (!message || message.role !== 'assistant' || message.roomId || String(message.aiId || 'companion') !== aiId || message.receipts?.length) continue;
      // 旧聊天没有逐条模型元数据，不能拿“当前模型”冒充历史来源；新回复已在harvest当刻记下。
      const fresh = materialFromMessage(message, messages, false);
      if (!fresh) continue;
      const prior = byId.get(fresh.id);
      const next = mergeMaterial(prior, fresh);
      if (sameMaterial(prior, next)) continue;
      byId.set(fresh.id, next);
      changed.push(next);
    }
    result = changed.length ? [...byId.values()].sort((a, b) => a.at - b.at) : existing;
    // 人格匣子每次打开都会跑一次兼容回填。旧版即使零变化也会整库重写 IDB、再把整库推进云 outbox，
    // 资料越多页面越卡。现在只写真正新增/补全的行；已收过的历史消息保持纯读。
    if (changed.length) await persistRows(aiId, result, changed);
  });
  return result;
}

/** 人格匣子旧反馈补档的批量出口：一页反馈只开一次锁、整批只写一次资料库。 */
export async function backfillPersonalityFeedbacks(
  aiId: string,
  inputs: Array<{ message: Message; feedback: PersonalityFeedback }>,
): Promise<void> {
  if (!inputs.length) return;
  await withLock(aiId, async () => {
    const rows = await getPersonalityLibrary(aiId);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const changed: PersonalityMaterial[] = [];
    for (const { message, feedback } of inputs) {
      if (!message || message.role !== 'assistant' || String(message.aiId || 'companion') !== aiId) continue;
      const fresh = materialFromMessage(message, undefined, false);
      if (!fresh) continue;
      const prior = byId.get(fresh.id) || rows.find((row) => row.messageId === message.id);
      const next = normalizeMaterial({ ...mergeMaterial(prior, fresh), feedback });
      if (sameMaterial(prior, next)) continue;
      if (prior && prior.id !== next.id) byId.delete(prior.id);
      byId.set(next.id, next);
      changed.push(next);
    }
    if (!changed.length) return;
    await persistRows(aiId, [...byId.values()].sort((a, b) => a.at - b.at), changed);
  });
  reviewCache.delete(aiId);
}

async function patchMaterialFromMessage(message: Message, patch: Partial<PersonalityMaterial>): Promise<void> {
  if (!message || message.role !== 'assistant') return;
  const aiId = String(message.aiId || 'companion');
  await withLock(aiId, async () => {
    const rows = await getPersonalityLibrary(aiId);
    // 点赞/收藏可能发生在很久以前的气泡上；只补原件，不拿点击时的当前模型冒充当时模型。
    const fresh = materialFromMessage(message, undefined, false);
    if (!fresh) return;
    const idx = rows.findIndex((x) => x.messageId === message.id || x.id === fresh.id);
    const prior = idx >= 0 ? rows[idx] : undefined;
    const next = normalizeMaterial({ ...mergeMaterial(prior, fresh), ...patch });
    if (sameMaterial(prior, next)) return;
    if (idx >= 0) rows[idx] = next; else rows.push(next);
    await persistRows(aiId, rows, [next]);
  });
  reviewCache.delete(aiId);
}

export function markPersonalityFeedback(message: Message, feedback: PersonalityFeedback): Promise<void> {
  return patchMaterialFromMessage(message, { feedback });
}

export function markPersonalityCollected(message: Message, collected: boolean): Promise<void> {
  return patchMaterialFromMessage(message, { collected });
}

export async function setPersonalityMaterialStatus(aiId: string, id: string, status: PersonalityMaterialStatus): Promise<PersonalityMaterial[]> {
  let nextRows: PersonalityMaterial[] = [];
  await withLock(aiId, async () => {
    const rows = await getPersonalityLibrary(aiId);
    const target = rows.find((x) => x.id === id);
    // 有明确喜欢/不喜欢的原件同时存在云端偏好。用户说“已过时/不代表TA”时，两边必须一起停用；
    // 恢复时也一起恢复。云端没改成就不先改本机，避免App与服务器各参考一套相反状态。
    if (target?.feedback && target.messageId) {
      const sourceId = `pref-${target.feedback}-${target.messageId}`;
      let error: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await supabase.from('companion_memory')
          .update({ archived: status !== 'active' })
          .eq('ai_id', aiId).eq('source_id', sourceId);
        error = result.error;
        if (!error) break;
      }
      if (error) {
        nextRows = rows;
        return;
      }
      try {
        window.dispatchEvent(new CustomEvent('pgy:preference-changed', { detail: { aiId } }));
        const peekKey = (localStorage.getItem('peek-key') || '').trim();
        void fetch('/api/persona-continuity/invalidate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(peekKey ? { 'x-peek-key': peekKey } : {}),
          },
          body: JSON.stringify({ aiId }),
        }).catch(() => {});
      } catch { /* 云端已同步；本机缓存最迟10分钟自然刷新 */ }
    }
    nextRows = rows.map((x) => x.id === id ? { ...x, status } : x);
    const changedRow = nextRows.find((x) => x.id === id);
    await persistRows(aiId, nextRows, changedRow ? [changedRow] : []);
  });
  reviewCache.delete(aiId);
  return nextRows;
}

export async function deletePersonalityMaterial(aiId: string, id: string): Promise<void> {
  await withLock(aiId, async () => {
    const rows = await getPersonalityLibrary(aiId);
    const libraryKey = keyFor(aiId);
    const outboxKey = cloudOutboxKeyFor(aiId);
    await idbAtomicUpdate([libraryKey, outboxKey], (values) => {
      const latest = Array.isArray(values[libraryKey])
        ? (values[libraryKey] as PersonalityMaterial[]).map(normalizeMaterial).filter((row) => row.text)
        : rows;
      const outbox = mergePersonaCloudOutbox(values[outboxKey], []).filter((rowId) => rowId !== id);
      return {
        set: { [libraryKey]: latest.filter((x) => x.id !== id), ...(outbox.length ? { [outboxKey]: outbox } : {}) },
        del: outbox.length ? [] : [outboxKey],
        result: undefined,
      };
    });
  });
  tombstoneAdd(aiId, id); // 云删失败也不会被拉取复活
  // 若这一行已被某个上传批次取走，先等旧 upsert 收口再发 DELETE；否则 DELETE 先到、旧 upsert 后到会把它在云端复活。
  try { await pushInflight.get(aiId); } catch { /* 失败批不会移出持久补写箱，而上面已原子移除了本 id */ }
  void supabase.from('persona_materials').delete().eq('id', id).then(() => {}, () => {});
  libraryCache.delete(aiId);
  reviewCache.delete(aiId);
  rowTermCache.delete(id);
}

export async function clearPersonalityLibrary(aiId: string): Promise<void> {
  await withLock(aiId, async () => {
    const libraryKey = keyFor(aiId);
    const outboxKey = cloudOutboxKeyFor(aiId);
    await idbAtomicUpdate([libraryKey, outboxKey], () => ({ set: { [libraryKey]: [] }, del: [outboxKey], result: undefined }));
  });
  const timer = pushTimers.get(aiId);
  if (timer) clearTimeout(timer);
  pushTimers.delete(aiId);
  try { localStorage.setItem(CLEARED_KEY(aiId), String(Date.now())); } catch { /* 云删成功即兜底 */ }
  // 与单删同理：让已经取走的旧上传批先结束，最后一笔云操作必须是清库 DELETE。
  try { await pushInflight.get(aiId); } catch { /* 失败批没有写成云端，继续删即可 */ }
  void supabase.from('persona_materials').delete().eq('ai_id', aiId).then(() => {}, () => {});
  reviewCache.delete(aiId);
}

const STOP_TERMS = new Set([
  '我们', '你们', '他们', '这个', '那个', '什么', '怎么', '可以', '不是', '就是', '还是', '已经',
  '然后', '现在', '时候', '一下', '自己', '觉得', '真的', '因为', '所以', '如果', '但是', '没有',
  '一起', '一个', '这样', '那样', '的话', '这里', '那里', '今天', '明天', '刚才', '回复', '事情',
]);

function termsOf(value: string): Set<string> {
  const out = new Set<string>();
  const s = normalizedText(value, 2000).toLowerCase();
  for (const word of s.match(/[a-z0-9][a-z0-9_-]{2,}/g) || []) out.add(word);
  for (const seg of s.match(/[\u3400-\u9fff]{2,}/g) || []) {
    if (seg.length <= 4 && !STOP_TERMS.has(seg)) out.add(seg);
    const chars = [...seg];
    for (let i = 0; i < chars.length - 1 && out.size < 80; i++) {
      const bi = chars.slice(i, i + 2).join('');
      if (!STOP_TERMS.has(bi)) out.add(bi);
      if (i < chars.length - 2) {
        const tri = chars.slice(i, i + 3).join('');
        if (!STOP_TERMS.has(tri)) out.add(tri);
      }
    }
  }
  return out;
}

function overlapCount(query: Set<string>, row: PersonalityMaterial): number {
  if (!query.size) return 0;
  const sig = `${row.text.length}:${row.visibleThinking?.length || 0}:${row.context?.length || 0}:${row.text.slice(0, 24)}`;
  const hit = rowTermCache.get(row.id);
  const rowTerms = hit?.sig === sig
    ? hit.terms
    : termsOf(`${row.context || ''}\n${row.text}\n${row.visibleThinking || ''}`);
  if (hit?.sig !== sig) {
    if (rowTermCache.size > 3000) rowTermCache.clear();
    rowTermCache.set(row.id, { sig, terms: rowTerms });
  }
  let n = 0;
  for (const t of query) if (rowTerms.has(t)) n++;
  return n;
}

/** 给仍只存在统一记忆、找不到本机原消息的旧偏好做同一套保守相关性兜底。 */
export function personalityTextOverlap(queryText: string, candidateText: string): number {
  const query = termsOf(queryText);
  if (!query.size) return 0;
  const candidate = termsOf(candidateText);
  let n = 0;
  for (const t of query) if (candidate.has(t)) n++;
  return n;
}

function evidenceLabel(row: PersonalityMaterial): string {
  if (row.feedback === 'like') return 'ta当时喜欢过这段回应';
  if (row.feedback === 'dislike') return 'ta当时标过不喜欢这次回应';
  if (row.collected) return '后来被收藏的原话';
  return '你过去真实说过的话';
}

function evidenceLine(row: PersonalityMaterial, max = 300): string {
  const spoken = stripGenericStageDirections(row.text);
  const bits = [
    row.context ? `当时ta说：${normalizedText(row.context, 72)}` : '',
    spoken ? `你说：${normalizedText(spoken, 150)}` : '',
    row.visibleThinking ? `当时可见的心理活动：${normalizedText(row.visibleThinking, 88)}` : '',
  ].filter(Boolean);
  return `- ${evidenceLabel(row)}｜${bits.join('；')}`.slice(0, max);
}

const activePersonalityWindowIds = new Map<string, Set<string>>();

/** 登记当前活跃聊天窗口内已在场的近期消息ID，避免刚说完的话下一轮被当成“过去原件”倒灌。 */
export function setActivePersonalityWindowIds(aiId: string, messageIds: Iterable<string>): void {
  if (!aiId) return;
  const ids = new Set<string>();
  for (const raw of messageIds) {
    const id = String(raw || '').trim();
    if (id) ids.add(id);
  }
  if (ids.size) activePersonalityWindowIds.set(aiId, ids);
  else activePersonalityWindowIds.delete(aiId);
}

/**
 * 从本机原件里只挑与当前情境高度相关的1～2条。
 * 返回的是“过去片段”，不是人格指令；无明确相关就返回空串，避免为了存在感每轮增加cache_write。
 */
export async function buildPersonalityEvidenceContext(aiId: string, queryText: string, quotaMode?: string): Promise<PersonalityEvidenceSelection> {
  const query = termsOf(queryText);
  if (!query.size) return { text: '', evidenceIds: [] };
  const ranked = await rankPersonalityEvidence(aiId, query, undefined, queryText);
  if (!ranked.length) return { text: '', evidenceIds: [] };
  // 第二条要求更强的相关（>=9）才带，日常尽量只给1条，减少"复读过去"的锚定压力。
  const budget = personalityEvidenceBudget(quotaMode);
  const picked = ranked.slice(0, ranked[1]?.score >= 9 ? budget.maxItems : 1).map((x) => x.row);
  const body = picked.map((r) => evidenceLine(r)).join('\n').slice(0, budget.maxChars);
  const text = wrapPersonalityEvidence(body);
  return { text, evidenceIds: picked.map((r) => r.id) };
}

/** 初始底座待送达那一轮的人格辅助补充：条数/字数按底座余量（用户为新窗口定的），
 * 相关门槛 >=6 照旧，但不再要求第二条 >=9。 */
export async function buildBasePersonalityEvidence(aiId: string, queryText: string,
  override: PersonalityEvidenceOverride): Promise<PersonalityEvidenceSelection> {
  const query = termsOf(queryText);
  if (!query.size || !(override.maxItems >= 1 && override.maxChars >= 1)) return { text: '', evidenceIds: [] };
  const ranked = await rankPersonalityEvidence(aiId, query, override.exclude || new Set(), queryText);
  const picked = ranked.slice(0, Math.floor(override.maxItems)).map((x) => x.row);
  const body = picked.map((r) => evidenceLine(r)).join('\n').slice(0, override.maxChars);
  return { text: wrapPersonalityEvidence(body, override.maxChars), evidenceIds: picked.map((r) => r.id) };
}

async function rankPersonalityEvidence(aiId: string, query: ReturnType<typeof termsOf>,
  baseExclude?: ReadonlySet<string>, rawQueryText?: string): Promise<Array<{ row: PersonalityMaterial; score: number }>> {
  const rows = await getPersonalityLibrary(aiId);
  // 日常热路径有界：最近800条 + 所有明确反馈/收藏的高价值旧原件；不在手机上每轮扫描数万条全文。
  const poolById = new Map<string, PersonalityMaterial>();
  for (const row of rows.slice(-800)) poolById.set(row.id, row);
  for (const row of rows) if (row.feedback || row.collected) poolById.set(row.id, row);
  const pool = [...poolById.values()];
  const now = Date.now();
  const activeIds = typeof activePersonalityWindowIds !== 'undefined' ? activePersonalityWindowIds.get(aiId) : undefined;
  const queryFolded = String(rawQueryText || '').replace(/\s+/g, '');
  // 三七二批·反僵化轮换：最近几笔已经交给过TA的原件降权。旧版反馈+2.2的加分让同几条
  // 高分旧话被反复选中，TA每轮都看到同样的"过去的自己"，性格越锚越死；降权后同等相关的
  // 其它原件有机会轮上来，真正高相关时（重叠多）仍能盖过降权自然回来。
  const recentUse = new Set<string>();
  // 底座补充是给刚压缩/新开的窗口补底：旧窗口里交过的原件新窗口已经看不到，不再降权。
  if (!baseExclude) {
    for (const rec of getPersonalityEvidenceUseLog(aiId).slice(0, 10)) {
      for (const id of rec.evidenceIds) recentUse.add(id);
    }
  }
  return pool
    .filter((r) => {
      if ((r.status || 'active') !== 'active' || baseExclude?.has(r.id)) return false;
      if (!baseExclude && activeIds && ((r.messageId && activeIds.has(r.messageId)) || activeIds.has(r.id))) return false;
      // 刚在30分钟内产生的普通聊天回复仍在当前对话近端，不能当“过去原件”马上塞回。
      if (!baseExclude && r.source === 'chat' && !r.feedback && !r.collected && now >= r.at && now - r.at < 30 * 60_000) return false;
      if (!baseExclude && r.source === 'chat' && !r.feedback && !r.collected && queryFolded.length >= 12) {
        const head = String(r.text || '').replace(/\s+/g, '').slice(0, 16);
        if (head.length >= 12 && queryFolded.includes(head)) return false;
      }
      return true;
    })
    .map((row) => {
      const overlap = overlapCount(query, row);
      if (!overlap) return { row, score: 0 };
      // 明确反馈/收藏只提高“相关原件”的优先级，不能让无关点赞跨话题冒出来。
      let score = overlap * 3;
      if (row.feedback) score += 2.2;
      if (row.collected) score += 1.4;
      if (row.facets.includes('choice') || row.facets.includes('view')) score += 0.6;
      if (now - row.at < 45 * 86400000) score += 0.5;
      if (recentUse.has(row.id)) score -= 4;
      return { row, score };
    })
    // 三七二批·反僵化门槛：旧版 score>=3 意味着单个词重叠(3分)就注入——几乎每轮都有旧话
    // 被塞给TA。提到 >=6（至少2个词重叠，或1个重叠+强信号）后，只有真正相关时才出现。
    .filter((x) => x.score >= 6)
    .sort((a, b) => b.score - a.score || b.row.at - a.row.at);
}

/** 给TA低频重写自我档案时看的代表原件；替换一部分“最近对话”，不增加原输入总上限。 */
export async function buildPersonalityReviewMaterial(aiId: string): Promise<PersonalityEvidenceSelection> {
  const cached = reviewCache.get(aiId);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.value;
  const rows = await getPersonalityLibrary(aiId);
  const ranked = rows
    .filter((r) => (r.status || 'active') === 'active' && (r.feedback || r.collected || r.facets.includes('choice') || r.facets.includes('view')))
    .map((row) => ({
      row,
      score: (row.feedback ? 5 : 0) + (row.collected ? 3 : 0)
        + (row.facets.includes('choice') ? 1 : 0) + (row.facets.includes('view') ? 1 : 0)
        + (Date.now() - row.at < 90 * 86400000 ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score || b.row.at - a.row.at);
  const picked: PersonalityMaterial[] = [];
  const days = new Set<string>();
  for (const { row } of ranked) {
    const day = bjDayKey(new Date(row.at).getTime());
    if (days.has(day) && picked.length >= 4 && !row.feedback) continue;
    picked.push(row); days.add(day);
    if (picked.length >= 8) break;
  }
  const body = picked.map((r) => evidenceLine(r, 250)).join('\n').slice(0, 1500);
  const value = {
    text: body ? `过去真实留下、可回到原消息核对的代表片段（包含相合与不相合的反馈；它们只是过去的一部分，不是要求你照着执行）：\n${body}` : '',
    evidenceIds: picked.map((r) => r.id),
  };
  reviewCache.set(aiId, { at: Date.now(), value });
  return value;
}

export function recordPersonalityEvidenceUse(aiId: string, purpose: PersonalityUseRecord['purpose'], evidenceIds: string[]): void {
  if (!evidenceIds.length) return;
  try {
    const old = JSON.parse(localStorage.getItem(usageKeyFor(aiId)) || '[]');
    const rows: PersonalityUseRecord[] = Array.isArray(old) ? old : [];
    rows.unshift({ at: Date.now(), purpose, evidenceIds: evidenceIds.slice(0, 4) });
    localStorage.setItem(usageKeyFor(aiId), JSON.stringify(rows.slice(0, 30)));
  } catch { /* 使用账只为核验，失败不影响回复 */ }
}

export function getPersonalityEvidenceUseLog(aiId: string): PersonalityUseRecord[] {
  try {
    const rows = JSON.parse(localStorage.getItem(usageKeyFor(aiId)) || '[]');
    return Array.isArray(rows) ? rows.slice(0, 30) : [];
  } catch { return []; }
}

export function exportPersonalityLibrary(aiId: string, roleName: string, rows: PersonalityMaterial[]): void {
  const data = {
    type: 'fall-personality-library',
    version: 2,
    aiId,
    roleName,
    exportedAt: new Date().toISOString(),
    storage: 'local-only',
    meaning: 'past-evidence-not-personality-instructions',
    materials: rows,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `${roleName || aiId}-人格资料库-${bjDayKey()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
