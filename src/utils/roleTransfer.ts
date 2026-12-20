// 单角色「整包导出 / 导入」：把一个角色的配置、聊天记录、云端记忆和所有板块数据、
// 游戏进度打成一个 JSON 文件，可以在另一台设备（或删号重来后）恢复成新角色，
// 也可以并入现有角色（只补数据、不动对方的配置）。
// 与 cache.ts 的整库备份不同：这里按 ai_id 精确过滤，只带走"这一个人"的东西。
import { supabase } from './supabase';
import { restoreRoleReasoningSettings } from './roleReasoningSettings';
import { bjShift } from './bjTime.ts';
import { cacheGetConversationMessagesBefore, cacheImportBackupMessages } from './cache';
import { memInsert } from './memoryService';
import { saveModuleSummary } from './summaryGen';
import { rebuildImportedMemoryDerivatives } from './memoryV2';
import { captureExistingLegacyIds, MEMORY_BRAIN_TABLES, restoreMemoryBrain } from './memoryRestore';
import { getAppAccessKey } from './appKey';
import { idbGet, idbSet } from './idbStore';
import { prepareBackupArchive } from './backupArchive';
import { serializeBackupToParts } from './backupSerialize';
import { useAppStore, type Role, type Preset, type Worldbook, type RegexScript } from '../stores/appStore';
import type { Message } from '../types';

export const ROLE_EXPORT_TYPE = 'starlight-role-export';

// 按 ai_id 导出的 Supabase 表（= 这个角色在云端的全部"记忆与内容"）。
// 故意不带：app_usage / pending_messages / commands —— 全局遥测或临时队列，不属于某个角色。
const ROLE_TABLES = [
  'companion_memory', 'memory_events', 'memory_items_v2', 'memory_sources_v2', 'memory_links_v2', 'memory_continuity_cards',
  'companion_state', 'module_summaries', 'mood_entries', 'concerns',
  'shared_reading', 'song_requests', 'companion_wallet', 'mumble_entries', 'forum_posts',
  'todo_items', 'diary_entries', 'daily_qa', 'countdown_items', 'blind_poems',
  'companion_wishlist', 'dream_records', 'pomodoro_records', 'wallet_transactions',
  'reading_notes', 'pet_state', 'doi_diary',
  // 二八三批·探子#1补漏：时光胶囊(写给未来的信)是真实的按角色用户内容，一直漏在单角色导出外——
  // 换机/删号重来就丢。cache.ts 的整库备份早点名过这张表(concerns/time_capsules/forum_posts),
  // 那两张已补进这里、独漏 time_capsules。追加型表，走下方内容指纹去重，重复导入零膨胀。
  'time_capsules',
  // 三八〇批·人格证据库上云：角色迁移把TA的人格原件一起带走（id 主键天然幂等）。
  'persona_materials',
  // 角色主动互动节奏、唤醒连接、人格演变史与历史会话都属于这个角色的持久资产。
  'role_rhythm', 'auto_wake_config', 'persona_evolution_log', 'session_log',
  'memory_guard_config', 'companion_inventory',
];
// 实库里的两张旧版表没有 ai_id：它们是历史name的全局配置/资产，而不是现代多角色表。
// 导出端只随 companion 携带；导入端必须保持原列形，不能凭空塞 ai_id。
const LEGACY_NAME_GLOBAL_TABLES = new Set(['memory_guard_config', 'companion_inventory']);
const DERIVED_MEMORY_RESTORE_TABLES = new Set<string>(MEMORY_BRAIN_TABLES);

// "一个角色一行（或自然键）"的表：导入时用 UPSERT，重复导入不报错也不翻倍。
const UPSERT_CONFLICT: Record<string, string> = {
  companion_state: 'ai_id',
  companion_wallet: 'ai_id',
  pet_state: 'ai_id',
  // 二八三批·探子#3：module_summaries 移出 onConflict 名单——这张表在没跑 migrations/0013 的库上没有
  // (ai_id,module) 唯一约束,onConflict upsert 会抛 42P10(summaryGen.ts 明令禁止)。改由下方特判走
  // saveModuleSummary(先查后改),任何库都不会失败。
  mood_entries: 'ai_id,date,updated_by',
  memory_events: 'ai_id,source_kind,source_ref',
  auto_wake_config: 'ai_id',
  role_rhythm: 'ai_id',
  memory_guard_config: 'key',
};

// 表名 → 大白话名字（报错/汇总给用户看，不出现英文表名）
const TABLE_LABELS: Record<string, string> = {
  companion_memory: '旧版记忆', memory_events: '共同时间线', memory_items_v2: '长期记忆V2', memory_links_v2: '记忆关联',
  memory_sources_v2: '记忆来源', memory_continuity_cards: '连续性卡片',
  companion_state: '状态', module_summaries: '板块摘要',
  mood_entries: '心情', concerns: '挂念', shared_reading: '共读', song_requests: '点歌',
  companion_wallet: '钱包', mumble_entries: '碎碎念', forum_posts: '论坛', todo_items: '待办',
  diary_entries: '日记', daily_qa: '每日一问', countdown_items: '倒数日', blind_poems: '盲盒诗',
  companion_wishlist: '心愿单', dream_records: '梦境', pomodoro_records: '番茄钟',
  wallet_transactions: '钱包流水', reading_notes: '读书笔记', pet_state: '宠物', doi_diary: '私密日记',
  time_capsules: '时光胶囊',
  role_rhythm: '旧版角色节律（兼容）', auto_wake_config: '自动唤醒设置', persona_evolution_log: '人格演变史', session_log: '历史会话',
  memory_guard_config: '记忆质检设置', companion_inventory: '角色资产',
};

// 每角色的本地游戏、漫游、人格证据与游戏助手状态。老功能用横线，新功能用冒号。
interface RoleLocalKeySpec { prefix: string; label: string; separator: '-' | ':' }
const ROLE_LOCAL_KEYS: RoleLocalKeySpec[] = [
  { prefix: 'arcade', label: '街机', separator: '-' },
  { prefix: 'fishing', label: '钓鱼', separator: '-' },
  { prefix: 'farming', label: '种田', separator: '-' },
  { prefix: 'office', label: '办公', separator: '-' },
  { prefix: 'roaming-data', label: '漫游', separator: '-' },
  { prefix: 'game-earn', label: '游戏收益', separator: '-' },
  { prefix: 'game-assistant-vars', label: '游戏助手变量', separator: ':' },
  { prefix: 'game-assistant-mvu-ready', label: '游戏助手MVU状态', separator: ':' },
  { prefix: 'tavo-vars', label: '酒馆变量', separator: ':' },
  { prefix: 'personality-evidence-use-v1', label: '人格证据使用记录', separator: ':' },
  { prefix: 'pgy-persona-tombstones-v1', label: '人格证据删除记录', separator: ':' },
  { prefix: 'pgy-persona-cleared-at-v1', label: '人格证据清理时间', separator: ':' },
];
const ROLE_IDB_KEYS = [
  { prefix: 'roam-postcards-', label: '漫游明信片' },
  { prefix: 'personality-library-v2:', label: '人格证据库' },
] as const;
const roleLocalKey = (spec: RoleLocalKeySpec, roleId: string) => `${spec.prefix}${spec.separator}${roleId}`;

export interface RoleExportFile {
  __type: typeof ROLE_EXPORT_TYPE;
  version: 1 | 2 | 3;
  exportedAt: string;
  includesChatMedia?: boolean;
  role: Role;
  presets: Preset[];          // 只带该角色绑定的那几个（按值带走，导入端可原样补库）
  worldbooks: Worldbook[];
  regexScripts: RegexScript[];
  messages: Message[];        // v2 起聊天图片原件完整随包；v1 老包可能带 _imgOmitted
  supabase: Record<string, any[]>;
  localStorage: Record<string, any>;
  indexedDb?: Record<string, any>;
}

export interface ImportResult {
  targetRoleId: string;
  targetRoleName: string;
  createdNew: boolean;
  chat: number;          // 恢复的聊天条数
  memory: number;        // 真正新增的记忆条数（memInsert 三重去重后）
  tables: number;        // 恢复了多少张板块表
  tableRows: number;     // 板块数据写入行数
  skippedDup: number;    // 因重复被跳过的条数（记忆 + 板块）
  games: string[];       // 恢复/合并了哪些游戏进度
  notes: string[];       // 温和提示（如"通道要重新选"）
  errors: string[];      // 大白话错误，出错不中断
}

// ---------- 小工具 ----------

const ROLE_SECRET_KEY_RE = /^(api[_-]?key|bark[_-]?key|authorization|password|cookie|client[_-]?secret|access[_-]?token|refresh[_-]?token|private[_-]?key)$/i;
function sanitizeRoleRows(table: string, rows: any[]): any[] {
  return rows.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
    const clean: Record<string, any> = {};
    for (const [key, value] of Object.entries(row)) {
      const connectionField = table === 'auto_wake_config' && ['base_url', 'model', 'icon_url', 'system_prompt'].includes(key);
      if (!ROLE_SECRET_KEY_RE.test(key) && !connectionField) clean[key] = value;
    }
    return clean;
  });
}

// 行指纹：去掉易变字段（id / ai_id）后按字段名排序序列化 → 内容相同就判重复
function fingerprint(row: any): string {
  const keys = Object.keys(row).filter((k) => k !== 'id' && k !== 'ai_id').sort();
  const o: any = {};
  for (const k of keys) o[k] = row[k];
  return JSON.stringify(o);
}

// 数组"按内容"求并集（元素可能是对象，不能直接用 Set）
function unionArr(a: any[], b: any[]): any[] {
  const seen = new Set(a.map((x) => JSON.stringify(x)));
  const out = [...a];
  for (const x of b) {
    const k = JSON.stringify(x);
    if (!seen.has(k)) { seen.add(k); out.push(x); }
  }
  return out;
}

// 目标角色现有多少条记忆（导入前后各数一次 → 差值就是"去重后真正新增"）
async function countMemory(aiId: string): Promise<number> {
  const { count } = await supabase.from('companion_memory').select('id', { count: 'exact', head: true }).eq('ai_id', aiId);
  return count ?? 0;
}

// 名字撞了就加 (2)(3)… 直到不撞
function uniqueRoleName(base: string, roles: Role[]): string {
  const name = base.trim() || '导入角色';
  if (!roles.some((r) => r.name === name)) return name;
  for (let n = 2; ; n++) {
    const cand = `${name}(${n})`;
    if (!roles.some((r) => r.name === cand)) return cand;
  }
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function dumpRoleMessages(roleId: string, onProgress?: (stage: string) => void): Promise<Message[]> {
  let beforeTs: number | undefined;
  const pages: Message[][] = [];
  let count = 0;
  for (let pageNo = 0; pageNo < 10000; pageNo++) {
    const page = await cacheGetConversationMessagesBefore<Message>({ aiId: roleId }, beforeTs, 500);
    if (page.items.length) {
      pages.unshift(page.items);
      count += page.items.length;
      onProgress?.(`正在读取这个角色的聊天与原图（${count} 条）…`);
    }
    if (!page.hasMore || !page.items.length) return pages.flat();
    if (pageNo === 9999) throw new Error('角色聊天记录过多，未能完整读完');
    beforeTs = page.items[0].timestamp;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return pages.flat();
}

async function dumpRoleCloud(roleId: string): Promise<Record<string, any[]>> {
  const ctl = new AbortController();
  const timeout = setTimeout(() => ctl.abort(), 120_000);
  try {
    const response = await fetch(`/api/backup/role?aiId=${encodeURIComponent(roleId)}`, { signal: ctl.signal });
    if (response.status === 401 || response.status === 403) {
      throw new Error('接入密钥不正确，请在「设置→系统体检与自愈」重新填写后再导出');
    }
    if (!response.ok) throw new Error(`角色云端数据接口暂不可用（HTTP ${response.status}）`);
    const payload = await response.json();
    const errors = payload?.errors && typeof payload.errors === 'object' ? Object.keys(payload.errors) : [];
    const tables = payload?.tables && typeof payload.tables === 'object' ? payload.tables : {};
    const missing = ROLE_TABLES.filter((table) => !Array.isArray(tables[table]));
    const failed = [...new Set([...errors, ...missing])];
    if (failed.length) {
      throw new Error(`完整角色包没有生成：${failed.map((table) => TABLE_LABELS[table] || table).join('、')}读取失败，请稍后重试`);
    }
    const result: Record<string, any[]> = {};
    for (const table of ROLE_TABLES) result[table] = sanitizeRoleRows(table, tables[table]);
    return result;
  } catch (error: any) {
    if (error?.name === 'AbortError') throw new Error('角色云端数据超过2分钟仍未读完，已停止且没有生成残缺文件');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// ---------- 导出 ----------

export interface PreparedRoleExport {
  blob: Blob;
  filename: string;
  rawBytes: number;
  savedBytes: number;
  compressed: boolean;
}

export async function buildRoleExport(roleId: string, onProgress?: (stage: string) => void): Promise<PreparedRoleExport> {
  if (!getAppAccessKey()) {
    throw new Error('当前网址还没有接入密钥，不能导出完整角色包。请先在「设置→系统体检与自愈」填写密钥；旧 HTTP 与现在的 HTTPS 不共用浏览器存储。');
  }
  const st = useAppStore.getState();
  const role = st.roles.find((r) => r.id === roleId);
  if (!role) throw new Error('没找到这个角色');

  // 手机本地聊天和服务器云表是两条互不依赖的车道，并行读取；云端 35 张表由服务器
  // 有界并发后一次回传，不再让手机逐表绕 db-proxy。任一表失败仍阻止残缺包。
  onProgress?.('正在并行读取角色聊天与全部功能数据…');
  const [messages, sb] = await Promise.all([
    dumpRoleMessages(roleId, onProgress),
    dumpRoleCloud(roleId),
  ]);

  // 本地游戏/漫游/人格进度
  const ls: Record<string, any> = {};
  for (const spec of ROLE_LOCAL_KEYS) {
    const key = roleLocalKey(spec, roleId);
    const raw = localStorage.getItem(key);
    if (raw == null) continue;
    try { ls[key] = JSON.parse(raw); } catch { ls[key] = raw; }
  }

  const indexedDb: Record<string, any> = {};
  try {
    await Promise.all(ROLE_IDB_KEYS.map(async ({ prefix }) => {
      const key = `${prefix}${roleId}`;
      const value = await idbGet(key);
      if (value !== undefined) indexedDb[key] = value;
    }));
  } catch {
    throw new Error('完整角色包没有生成：漫游明信片或人格证据库读取失败，请关闭其他旧页面后重试。');
  }

  // 角色绑定的预设/世界书/正则：按值整个带走（对方设备没有的话可以原样补上）
  const file: RoleExportFile = {
    __type: ROLE_EXPORT_TYPE,
    version: 3,
    exportedAt: new Date().toISOString(),
    includesChatMedia: true,
    role: { ...role },
    presets: role.presetId ? st.presets.filter((p) => p.id === role.presetId) : [],
    worldbooks: st.worldbooks.filter((w) => role.worldbookIds?.includes(w.id)),
    regexScripts: st.regexScripts.filter((r) => role.regexIds?.includes(r.id)),
    messages,
    supabase: sb,
    localStorage: ls,
    indexedDb,
  };

  const b = bjShift();
  const ymd = `${b.getUTCFullYear()}${String(b.getUTCMonth() + 1).padStart(2, '0')}${String(b.getUTCDate()).padStart(2, '0')}`;
  onProgress?.('正在分段装箱，避免大文件卡住页面…');
  const parts = await serializeBackupToParts(file as unknown as Record<string, unknown>);
  const jsonBlob = new Blob(parts, { type: 'application/json' });
  const archive = await prepareBackupArchive(jsonBlob, onProgress, { speedFirst: true });
  const filename = `Fall角色-${role.name}-${ymd}.json${archive.compressed ? '.gz' : ''}`;
  onProgress?.('角色包已装好，等待一键保存…');
  return {
    blob: archive.blob,
    filename,
    rawBytes: archive.rawBytes,
    savedBytes: archive.savedBytes,
    compressed: archive.compressed,
  };
}

/** 兼容旧调用：新界面改走全局后台任务；这里仍保留直接下载能力。 */
export async function exportRole(roleId: string, onProgress?: (stage: string) => void): Promise<void> {
  const ready = await buildRoleExport(roleId, onProgress);
  downloadBlob(ready.blob, ready.filename);
}

// ---------- 解析与概览 ----------

/** 校验文件格式；不对就抛出大白话错误 */
export function parseRoleExport(text: string): RoleExportFile {
  let obj: any;
  try { obj = JSON.parse(text); } catch { throw new Error('这个文件打不开，可能不是备份文件或已损坏'); }
  if (!obj || obj.__type !== ROLE_EXPORT_TYPE || !obj.role?.name) {
    throw new Error('这不是「角色导出」的备份文件（整库备份请去设置页恢复）');
  }
  if (typeof obj.version === 'number' && obj.version > 3) {
    throw new Error('这个备份文件来自更新版本的应用，请先升级再导入');
  }
  return obj as RoleExportFile;
}

/** 给导入确认弹窗看的三个数字 */
export function summarizeExport(data: RoleExportFile): { chat: number; memory: number; modules: number } {
  const sb = data.supabase || {};
  const modules = Object.keys(sb).filter((t) => t !== 'companion_memory' && Array.isArray(sb[t]) && sb[t].length > 0).length;
  return {
    chat: Array.isArray(data.messages) ? data.messages.length : 0,
    memory: Array.isArray(sb.companion_memory) ? sb.companion_memory.length : 0,
    modules,
  };
}

// ---------- 导入 ----------

export async function importRole(
  data: RoleExportFile,
  target: { mode: 'new' } | { mode: 'existing'; roleId: string },
  onProgress?: (stage: string) => void,
): Promise<ImportResult> {
  const errors: string[] = [];
  const notes: string[] = [];
  let skippedDup = 0;

  // ① 定目标角色。
  // 新建：连接/预设等引用是"这台设备"的 id，不能照抄——预设/世界书/正则按值补库后再接线；
  //       connectionId（API 连接）不随包，导入后请自己重选一次通道。
  // 并入现有角色：绝不动对方的配置，只补数据。
  let targetId: string;
  let createdNew = false;
  if (target.mode === 'new') {
    const st = useAppStore.getState();
    const name = uniqueRoleName(data.role.name, st.roles);
    targetId = st.addRole(name);
    createdNew = true;

    // 预设/世界书/正则：包里带了对象 → 本地没有同 id 的才补进库；有同 id 的直接引用
    for (const p of data.presets || []) {
      if (p?.id && !useAppStore.getState().presets.some((x) => x.id === p.id)) {
        useAppStore.setState((s) => ({ presets: [...s.presets, p] }));
      }
    }
    for (const w of data.worldbooks || []) {
      if (w?.id && !useAppStore.getState().worldbooks.some((x) => x.id === w.id)) {
        useAppStore.setState((s) => ({ worldbooks: [...s.worldbooks, w] }));
      }
    }
    for (const g of data.regexScripts || []) {
      if (g?.id && !useAppStore.getState().regexScripts.some((x) => x.id === g.id)) {
        useAppStore.setState((s) => ({ regexScripts: [...s.regexScripts, g] }));
      }
    }

    const r = data.role;
    const now = useAppStore.getState();
    // 角色字段持续增加，手抄白名单会让新开关悄悄漏包。v3 起复制全部角色字段，
    // 只剥这台设备上的连接引用、源 id/name，再把可移植的预设/世界书/正则接回。
    const portableRole: Partial<Role> = { ...r };
    for (const key of [
      'id', 'name', 'connectionId', 'lastClaudeConnectionId', 'lastGptConnectionId',
      'lastApiConnectionId', 'bgConnectionId', 'systemAiConnectionId',
    ] as const) delete portableRole[key];
    now.updateRole(targetId, {
      ...portableRole,
      // 这些高价值字段显式列出，既是迁移契约也防未来改 spread 时无意漏掉；其余新字段由上面的
      // portableRole 自动跟随。连接 id 仍已在 spread 前剥离。
      color: r.color,
      avatar: r.avatar,
      transportMode: r.transportMode,
      model: r.model,
      persona: r.persona,
      identityWorldbook: r.identityWorldbook ? { ...r.identityWorldbook } : undefined,
      proactiveClosenessEnabled: !!r.proactiveClosenessEnabled,
      fragileHeartEnabled: !!r.fragileHeartEnabled,
      innerVoiceEnabled: r.innerVoiceEnabled,
      memoryContextCount: r.memoryContextCount,
      chatBackground: r.chatBackground,
      bubbleMode: r.bubbleMode,
      chatDisplayMode: r.chatDisplayMode,
      gameCardOpacity: r.gameCardOpacity,
      gameCardFontSize: r.gameCardFontSize,
      gameCardContentWidth: r.gameCardContentWidth,
      gameCardTextColor: r.gameCardTextColor,
      gameCardActionColor: r.gameCardActionColor,
      gameCardQuoteColor: r.gameCardQuoteColor,
      tavernTheme: r.tavernTheme,
      themeSchemeOverride: r.themeSchemeOverride,
      gameAssistant: r.gameAssistant,
      minecraftCompanion: r.minecraftCompanion ? { ...r.minecraftCompanion } : undefined,
      tavernCreatorNotes: r.tavernCreatorNotes,
      tavernFirstMessage: r.tavernFirstMessage,
      tavernAlternateGreetings: r.tavernAlternateGreetings,
      subModel: r.subModel,
      lastClaudeTransportMode: r.lastClaudeTransportMode,
      lastClaudeModel: r.lastClaudeModel,
      lastGptTransportMode: r.lastGptTransportMode,
      lastGptModel: r.lastGptModel,
      pinned: r.pinned,
      // 接线：只有确实在库里的 id 才绑上（补库失败/包里没带就留空）
      presetId: r.presetId && now.presets.some((p) => p.id === r.presetId) ? r.presetId : undefined,
      worldbookIds: (r.worldbookIds || []).filter((id) => now.worldbooks.some((w) => w.id === id)),
      regexIds: (r.regexIds || []).filter((id) => now.regexScripts.some((x) => x.id === id)),
    });
    notes.push('说话用的连接不随包携带，请在「编辑」里给这个角色重新选一次连接');
  } else {
    targetId = target.roleId;
    const exists = useAppStore.getState().roles.find((r) => r.id === targetId);
    if (!exists) throw new Error('没找到要并入的角色');
  }
  const targetRoleName = useAppStore.getState().roles.find((r) => r.id === targetId)?.name || data.role.name;
  const importedRole = useAppStore.getState().roles.find(role => role.id === targetId);
  if (importedRole && target.mode === 'new') {
    if (!await restoreRoleReasoningSettings(importedRole, data.role)) errors.push('思考设置已恢复到本机，但云端尚未同步；可在模型选择中重试保存');
  }

  // ② 聊天记录。同 id（同一个角色恢复）保留原消息 id；不同 id（并入别的角色 / 新建角色）
  //    换成带目标标记的新 id，绝不撞掉源角色的记录。
  //    一一八二批：裸 cacheSet put 逐条覆盖改走一一八〇守恒闸 cacheImportBackupMessages——
  //    v1 老角色包可能剥过图；同机导入绝不能用无图旧行顶掉图片原件或回滚新正文。
  //    现在判缺→只add→回读核验，
  //    任一行写失败整笔回滚：本机已有的一字节不动、缺的原样补回，重复导入幂等不翻倍。
  //    chat 计数随语义改为「真正新增条数」，本机已有的计入 skippedDup 如实展示。
  onProgress?.('聊天记录');
  let chat = 0;
  try {
    const sameId = targetId === data.role.id;
    const msgs = Array.isArray(data.messages) ? data.messages : [];
    // 预处理在进闸前做完：归属改写到目标角色、掐掉备份时可能带着的"打字中"状态、异ID改号。
    const rows = msgs.map((m) => {
      const msg: any = { ...m, aiId: targetId };
      delete msg.isStreaming; // 备份时可能正在打字，导入后不能停在"打字中"
      if (!sameId) msg.id = `imp-${targetId.slice(-6)}-${m.id}`;
      return msg;
    });
    const restored = await cacheImportBackupMessages(rows);
    chat = restored.written;
    skippedDup += restored.existing;
    if (restored.rejected > 0) {
      errors.push(`聊天记录: ${restored.rejected} 条无编号消息没法入库（其余已守恒恢复：新增 ${restored.written} 条、本机已有 ${restored.existing} 条原样保留）`);
    }
  } catch {
    errors.push('聊天记录没能全部恢复（其余部分不受影响）');
  }

  // ③ 记忆：必须走 memInsert（自带三重去重，重复导入不会灌爆记忆库）。
  //    导入前后各数一次总数，差值 = 去重后真正新增。
  onProgress?.('记忆');
  let memory = 0;
  const memRows = Array.isArray(data.supabase?.companion_memory) ? data.supabase.companion_memory : [];
  let preexistingLegacyIds: Set<string> | null = null;
  try {
    preexistingLegacyIds = await captureExistingLegacyIds([targetId]);
  } catch {
    errors.push('完整记忆关系恢复前置快照失败；为避免旧备份覆盖目标角色，本次不倒灌V2关系');
  }
  if (memRows.length) {
    try {
      const before = await countMemory(targetId);
      // 只保留记忆本体字段：id/embedding 是旧库的，带过去会撞主键/维度不符
      const clean = memRows.map((r: any) => ({
        ai_id: targetId,
        category: r.category,
        content: r.content,
        importance: r.importance,
        archived: r.archived,
        source_id: r.source_id,
        created_at: r.created_at,
        valence: r.valence,
        arousal: r.arousal,
      }));
      let pendingWrite = false;
      for (let i = 0; i < clean.length; i += 50) {
        if (!(await memInsert(targetId, clean.slice(i, i + 50)))) pendingWrite = true;
      }
      const after = await countMemory(targetId);
      memory = Math.max(0, after - before);
      if (pendingWrite) {
        errors.push('一部分长期记忆暂未落库，已进入补写队列；本次没有把它们误算成重复');
      } else {
        skippedDup += Math.max(0, memRows.length - memory);
      }
    } catch {
      errors.push('记忆没能全部恢复（已恢复的部分不受影响）');
    }
  }

  // ④ 其余板块表。
  //    单行表（状态/钱包/宠物/摘要/心情）→ UPSERT；
  //    追加型表 → 先拉目标角色现有行做内容指纹，只插"没有过的"，重复导入零膨胀。
  const tableNames = Object.keys(data.supabase || {}).filter((t) =>
    t !== 'companion_memory' && ROLE_TABLES.includes(t) && !DERIVED_MEMORY_RESTORE_TABLES.has(t)
  );
  let tables = 0;
  let tableRows = 0;
  for (let ti = 0; ti < tableNames.length; ti++) {
    const table = tableNames[ti];
    const rows = data.supabase[table];
    if (!Array.isArray(rows) || rows.length === 0) continue;
    onProgress?.(`板块数据（${ti + 1}/${tableNames.length}）`);
    try {
      const oc = UPSERT_CONFLICT[table];
      const legacyGlobal = LEGACY_NAME_GLOBAL_TABLES.has(table);
      // 统一清洗：去掉旧库自增 id；真正按角色的表换成目标 ai_id。两张旧版全局表实库
      // 没有 ai_id，按原结构恢复，否则刚修好的导出会在导入时再次撞同一列错误。
      const clean = rows.map((r: any) => {
        const c: any = legacyGlobal ? { ...r } : { ...r, ai_id: targetId };
        delete c.id;
        if (legacyGlobal) delete c.ai_id;
        if (table === 'forum_posts') c.parent_id = null; // 楼层引用的是旧库数字 id，换库后对不上，只能置空
        return c;
      });
      // 自动唤醒/漫游通道含本机连接与 Bark 凭据，不能从包里倒灌。开关和频次已在 Role
      // 对象中恢复，末尾由 syncAutoWakeConfig 按目标设备当前连接重新生成安全配置行。
      if (table === 'auto_wake_config') { tables++; continue; }
      // 二八三批·探子#3：module_summaries 逐行走 saveModuleSummary(先查后改)，避开被 summaryGen 明令禁止的
      // onConflict upsert(没跑0013的库会抛42P10整块失败)。是派生数据，先查后改天然幂等、重复导入不翻倍。
      if (table === 'module_summaries') {
        let n = 0;
        for (const r of clean) {
          if (!r.module) continue;
          const fields: any = { ...r };
          delete fields.id; delete fields.ai_id; delete fields.module;
          const { error } = await saveModuleSummary(targetId, String(r.module), fields);
          if (!error) n++;
        }
        if (n) { tables++; tableRows += n; }
        continue;
      }
      if (oc) {
        // 单行/自然键表：直接 UPSERT，重复导入=更新
        const { error } = await supabase.from(table).upsert(clean, { onConflict: oc });
        if (error) throw error;
        tables++;
        tableRows += clean.length;
      } else {
        // 追加型表：按内容指纹去重后再插
        const existing = new Set<string>();
        for (let from = 0; ; from += 1000) {
          let query = supabase.from(table).select('*');
          if (!legacyGlobal) query = query.eq('ai_id', targetId);
          const { data: ex, error } = await query.range(from, from + 999);
          if (error) throw error;
          if (!ex || ex.length === 0) break;
          for (const e of ex) existing.add(fingerprint(e));
          if (ex.length < 1000) break;
        }
        const seen = new Set<string>();
        const fresh = clean.filter((r: any) => {
          const k = fingerprint(r);
          if (existing.has(k) || seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        skippedDup += clean.length - fresh.length;
        for (let i = 0; i < fresh.length; i += 200) {
          const { error } = await supabase.from(table).insert(fresh.slice(i, i + 200));
          if (error) throw error;
        }
        if (fresh.length || clean.length) tables++;
        tableRows += fresh.length;
      }
    } catch {
      errors.push(`「${TABLE_LABELS[table] || table}」这一块没恢复成功，已跳过`);
    }
  }
  if (preexistingLegacyIds) {
    const brain = await restoreMemoryBrain(data.supabase || {}, {
      targetRoleId: targetId,
      sourceRoleId: data.role.id,
      preexistingLegacyIds,
    });
    tables += brain.restoredTables;
    tableRows += brain.restored;
    if (brain.errors.length) errors.push(...brain.errors);
    else if (brain.unmappedLegacy || brain.droppedReferences) {
      errors.push(`完整记忆关系已恢复，但有${brain.unmappedLegacy}条旧编号未匹配、${brain.droppedReferences}个失效引用被安全跳过`);
    }
  }
  if (memRows.length || Array.isArray(data.supabase?.memory_events)) {
    onProgress?.('重建记忆关系');
    const rebuildErrors = await rebuildImportedMemoryDerivatives(targetId);
    if (rebuildErrors.length) errors.push(`记忆关系没有全部重建：${rebuildErrors.join('；')}`);
    else notes.push('长期记忆、共同时间线和跨板块接力关系已按新库标识重新接好');
  }

  // ⑤ 游戏/漫游/人格本地进度：目标没有 → 直接写入；目标已有 → 街机/钓鱼做聪明合并（金币取大、图鉴取并集），
  //    其余保留目标现有进度不覆盖（宁可少拿也不冲掉人家玩出来的）。
  onProgress?.('游戏进度');
  const games: string[] = [];
  for (const spec of ROLE_LOCAL_KEYS) {
    const { prefix, label } = spec;
    try {
      const srcKey = roleLocalKey(spec, data.role.id);
      const val = data.localStorage?.[srcKey];
      if (val === undefined) continue;
      const targetKey = roleLocalKey(spec, targetId);
      const existingRaw = localStorage.getItem(targetKey);
      if (existingRaw == null) {
        localStorage.setItem(targetKey, typeof val === 'string' ? val : JSON.stringify(val));
        games.push(label);
      } else if (prefix === 'arcade') {
        // 街机档案合并：金币取大、奖杯/道具并集、每个游戏的次数取大
        const cur = JSON.parse(existingRaw);
        const inc: any = typeof val === 'string' ? JSON.parse(val) : val;
        const plays: Record<string, number> = { ...(cur?.plays || {}) };
        for (const [k, v] of Object.entries(inc?.plays || {})) plays[k] = Math.max(Number(plays[k]) || 0, Number(v) || 0);
        const merged = {
          ...cur,
          coins: Math.max(Number(cur?.coins) || 0, Number(inc?.coins) || 0),
          trophies: unionArr(cur?.trophies || [], inc?.trophies || []),
          plays,
          items: unionArr(cur?.items || [], inc?.items || []),
        };
        localStorage.setItem(targetKey, JSON.stringify(merged));
        games.push(`${label}(已合并)`);
      } else if (prefix === 'fishing') {
        // 钓鱼合并：图鉴并集、总数取大
        const cur = JSON.parse(existingRaw);
        const inc: any = typeof val === 'string' ? JSON.parse(val) : val;
        const merged = {
          ...cur,
          dex: unionArr(cur?.dex || [], inc?.dex || []),
          total: Math.max(Number(cur?.total) || 0, Number(inc?.total) || 0),
        };
        localStorage.setItem(targetKey, JSON.stringify(merged));
        games.push(`${label}(已合并)`);
      } else {
        // 其余进度目标已有 → 保留现有，不覆盖
        notes.push(`「${label}」进度这边已经有了，保留了现有的，没有覆盖`);
      }
    } catch {
      errors.push(`「${label}」进度没恢复成功，已跳过`);
    }
  }

  // 漫游明信片与人格证据正文体积可能很大，存于 IndexedDB，也随 v3 角色包迁移。
  onProgress?.('漫游明信片与人格证据库');
  for (const { prefix, label } of ROLE_IDB_KEYS) {
    const sourceKey = `${prefix}${data.role.id}`;
    const value = data.indexedDb?.[sourceKey];
    if (value === undefined) continue;
    const targetKey = `${prefix}${targetId}`;
    try {
      const existing = await idbGet(targetKey);
      if (existing === undefined) {
        await idbSet(targetKey, value);
        games.push(label);
      } else {
        notes.push(`「${label}」这边已经有内容，保留了现有的，没有覆盖`);
      }
    } catch {
      errors.push(`「${label}」没恢复成功，已跳过`);
    }
  }

  try {
    const targetRole = useAppStore.getState().roles.find((role) => role.id === targetId);
    if (targetRole) {
      const { syncAutoWakeConfig } = await import('./autoWake');
      await syncAutoWakeConfig(targetRole);
    }
  } catch {
    errors.push('自动唤醒/漫游通道没有立即重建，请在角色编辑页保存一次连接');
  }

  // ⑥ 清掉目标角色的页面数据缓存（<角色id>-data-*），让各板块下次进入时重拉刚导入的数据、立刻可见。
  //    注意别误删 roaming-data-*（那是漫游进度本体，不是页面缓存）。
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`${targetId}-data-`)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch { /* 清缓存失败不影响导入结果 */ }

  return { targetRoleId: targetId, targetRoleName, createdNew, chat, memory, tables, tableRows, skippedDup, games, notes, errors };
}
