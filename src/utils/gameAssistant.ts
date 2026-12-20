import type { GameAssistantScript, RegexScript, Role, Worldbook, WorldbookEntry } from '../stores/appStore';
import { parse as parseYaml } from 'yaml';
import { isNamedArtifactFenceInfo, scanMarkdownCodeFences, type MarkdownCodeFence } from './markdownFences.ts';
import { prependCurrentActivityContext } from './currentActivityPrompt.ts';
import { isolatedFrameHostDocument } from './sandboxFrames.ts';
import { gameAssistantScriptChildren } from './gameAssistantSettings.ts';

const VAR_KEY_PREFIX = 'game-assistant-vars:';
const MVU_READY_KEY_PREFIX = 'game-assistant-mvu-ready:';
const MAX_VARIABLE_CHARS = 160_000;
const MAX_SCRIPT_CHARS = 180_000;
const MAX_TEMPLATE_CHARS = 96_000;
const SANDBOX_TIMEOUT_MS = 1800;

export type GameAssistantMessage = { role: 'system' | 'user' | 'assistant'; content: any; [key: string]: any };

export interface PreparedGameAssistantTurn {
  systemPrompt: string;
  messages: GameAssistantMessage[];
  variableChars: number;
  activityChars?: number;
  warning?: string;
}

export const GAME_ASSISTANT_SURFACE_CAPABILITY_BOUNDARY = '当前是游戏助手剧情卡：全部普通即时消息协议本轮不执行，也不要输出，包含语音条、记住/此刻记忆、深记、牵挂/牵挂了却、日记待办等共享空间、世界行动、画图/自拍、心声、联网搜索和手腕协议；卡片自己的剧情、变量、状态栏、正则协议和已经明确接通的智能家居仍照常。本轮明确提供的 iPhone 锁屏能力也是例外，按其当前权限和格式执行。本轮提供的表情包目录、图片引用与表情批注也照常可用。';

function isGameAssistantStateFenceCandidate(fence: Pick<MarkdownCodeFence, 'info' | 'language'>): boolean {
  return !isNamedArtifactFenceInfo(fence.info)
    && (!fence.language || /^(?:jsonc?|ya?ml|mvu|state|variables?)$/i.test(fence.language));
}

/**
 * 只有能被正面证明为变量协议的未命名围栏才是控制包；其余围栏（包括无语言和普通 JSON）
 * 一律按角色发给用户的自动命名文件处理。显式 filename/file/name 永远优先。
 */
export function isGameAssistantStateFence(
  fence: Pick<MarkdownCodeFence, 'info' | 'language'> & Partial<Pick<MarkdownCodeFence, 'body'>>,
  knownVariables: Record<string, unknown> = {},
): boolean {
  if (isNamedArtifactFenceInfo(fence.info)) return false;
  const language = String(fence.language || '').toLowerCase();
  if (language && !/^(?:jsonc?|ya?ml|mvu|state|variables?)$/.test(language)) return false;
  if (/^(?:mvu|state|variables?)$/.test(language)) return true;
  const body = String(fence.body || '').trim();
  if (!body) return false;
  let parsed: unknown;
  try { parsed = JSON.parse(body); }
  catch { try { parsed = parseYaml(body, { maxAliasCount: 20 }); } catch { return false; } }
  const patchRows = Array.isArray(parsed) ? parsed : (isRecord(parsed) && Array.isArray(parsed.patch) ? parsed.patch : []);
  if (patchRows.some((row) => isRecord(row) && typeof row.op === 'string' && (typeof row.path === 'string' || typeof row.to === 'string'))) return true;
  if (!isRecord(parsed)) return false;
  if (isRecord(parsed.stat_data) || isRecord(parsed.display_data)) return true;
  const knownKeys = new Set(Object.keys(canonicalGameAssistantVariables(knownVariables)));
  return Object.keys(canonicalGameAssistantVariables(parsed)).some((key) => knownKeys.has(key));
}

const GAME_ASSISTANT_NARRATIVE_FORMAT_HINT = [
  '界面显示约定：剧情正文请按自然段输出，段落之间保留一个空行。',
  '正文不要使用 Markdown 的星号、井号或横线作装饰；变量更新、状态栏占位符及卡片规定的控制协议仍严格按原格式输出。',
  '使用 details/summary 制作可折叠小剧场时，折叠状态不得设置固定高度或最小高度；仅在展开后由实际内容自然撑高。',
  '状态栏、正文与美化卡片之间不要输出空白占位 div、连续 br、固定高度间隔或大段无内容留白。',
  '无论上下文中共有多少层，本轮只输出最后一层（即本轮最新新增）的剧情；禁止复述任何更早正文，也不要输出任何“历史正文/历史原文”标题。',
].join('');

const GAME_ASSISTANT_VARIABLE_SYNC_HINT = [
  '变量同步约定：状态栏读取 stat_data。若角色卡提供了 [mvu_update]、UpdateVariable、JSONPatch 或 _.set 等变量协议，本轮发生的所有明确变化都必须严格按卡内既有协议输出更新，不能只写进剧情正文。',
  '开局表单写入的宿主档案也必须同步到 stat_data 中语义相同的已有路径；不要虚构不存在的路径，不要把变量协议放进 Markdown 代码围栏。',
  '若卡片没有规定更新格式但存在 stat_data，请在正文末尾输出 <mvu_update>{"已有根路径":{"本轮变化字段":"新值"}}</mvu_update>；只写本轮发生变化的已有路径，栏目名称和层级完全以当前变量树为准。',
].join('');

/** 内部显示分界：状态栏正则生成的 HTML 在前，纯剧情在后，绝不送进模型或写回消息。 */
export const GAME_ASSISTANT_NARRATIVE_BOUNDARY = '<!--tavo-game-assistant-narrative-->';

export function isGameAssistantWorldbookEntry(entry: Pick<WorldbookEntry, 'comment' | 'content'>): boolean {
  const mark = `${entry.comment || ''}\n${entry.content || ''}`.trimStart();
  return /^\s*(?:\[(?:GENERATE|RENDER)(?::[^\]]+)?\]|\[(?:InitialVariables|init[_ ]?var)\]|@INJECT\b|@@(?:generate|render|initial_variables)\b)/im.test(mark);
}

function clonePlain<T>(value: T): T {
  try { return JSON.parse(JSON.stringify(value)); } catch { return value; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const GAME_VARIABLE_ENVELOPE_KEYS = new Set(['stat_data', 'display_data', 'initial', 'local', 'message', 'global', 'cache']);

/**
 * 本应用内部只存 MVU 的 stat_data 正文；酒馆助手导出/旧本地数据有时已经带
 * `{ stat_data: {...} }` 外壳。统一拆壳，避免显示层再包一次后变成
 * `stat_data.stat_data.*`，让状态栏所有路径都落到“待生成”。
 */
export function canonicalGameAssistantVariables(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) return {};
  const envelope = isRecord(value.stat_data)
    ? value.stat_data
    : (isRecord(value.display_data) ? value.display_data : null);
  // 普通变量正文也可能合法地使用 global/cache 等字段名。只有真的看见
  // stat_data/display_data 外壳时才把这些 Helper 元数据键排除。
  if (!envelope) return clonePlain(value);
  const direct: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!GAME_VARIABLE_ENVELOPE_KEYS.has(key)) direct[key] = clonePlain(entry);
  }
  return deepMergeGameVariables(direct, envelope);
}

export function deepMergeGameVariables(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = clonePlain(base || {});
  for (const [key, value] of Object.entries(patch || {})) {
    out[key] = isRecord(out[key]) && isRecord(value)
      ? deepMergeGameVariables(out[key] as Record<string, unknown>, value)
      : clonePlain(value);
  }
  return out;
}

function parseScalar(raw: string): unknown {
  const value = raw.trim();
  if (!value) return {};
  if (/^(?:null|~)$/i.test(value)) return null;
  if (/^(?:true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) return value.slice(1, -1);
  try { return JSON.parse(value); } catch { return value; }
}

/** InitialVariables 可来自不同酒馆前端：JSON、完整 YAML、MVU 元数据数组都统一接住。 */
export function parseGameAssistantInitialVariables(text: string): Record<string, unknown> {
  const clean = String(text || '').trim().replace(/^```(?:json|ya?ml)?\s*/i, '').replace(/\s*```$/, '');
  if (!clean) return {};
  try {
    const parsed = JSON.parse(clean);
    return isRecord(parsed) ? parsed : {};
  } catch { /* 尝试标准 YAML */ }
  try {
    const parsed = parseYaml(clean, { maxAliasCount: 50 });
    if (isRecord(parsed)) return parsed;
  } catch { /* 最后用宽容的最小对象解析兜底坏格式 */ }
  const root: Record<string, unknown> = {};
  const stack: Array<{ indent: number; obj: Record<string, unknown> }> = [{ indent: -1, obj: root }];
  for (const line of clean.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const match = /^(\s*)([^:#][^:]*):(?:\s*(.*))?$/.exec(line);
    if (!match) continue;
    const indent = match[1].replace(/\t/g, '  ').length;
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const key = match[2].trim();
    if (!key) continue;
    const parent = stack[stack.length - 1].obj;
    if (!String(match[3] || '').trim()) {
      const child: Record<string, unknown> = {};
      parent[key] = child;
      stack.push({ indent, obj: child });
    } else parent[key] = parseScalar(match[3]);
  }
  return root;
}

export function collectGameAssistantInitialVariables(role: Role, worldbooks: Worldbook[]): Record<string, unknown> {
  let initial = canonicalGameAssistantVariables(role.gameAssistant?.initialVariables);
  const ids = new Set(role.worldbookIds || []);
  for (const book of worldbooks) {
    if (!ids.has(book.id)) continue;
    for (const entry of book.entries || []) {
      const comment = String(entry.comment || '');
      const decorated = /\[(?:InitialVariables|init[_ ]?var)\]/i.test(comment) || /@@initial_variables\b/i.test(`${comment}\n${entry.content || ''}`);
      if (decorated) initial = deepMergeGameVariables(initial, canonicalGameAssistantVariables(parseGameAssistantInitialVariables(entry.content || '')));
    }
  }
  return initial;
}

export function readGameAssistantVariables(roleId: string, initial: Record<string, unknown> = {}): Record<string, unknown> {
  let saved: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(`${VAR_KEY_PREFIX}${roleId}`) || '{}');
    if (isRecord(parsed)) saved = canonicalGameAssistantVariables(parsed);
  } catch { /* 坏快照按空处理，初始变量仍保留 */ }
  return deepMergeGameVariables(canonicalGameAssistantVariables(initial), saved);
}

export function writeGameAssistantVariables(roleId: string, variables: Record<string, unknown>): boolean {
  try {
    const raw = JSON.stringify(canonicalGameAssistantVariables(variables));
    if (raw.length > MAX_VARIABLE_CHARS) return false;
    localStorage.setItem(`${VAR_KEY_PREFIX}${roleId}`, raw);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('pgy:game-assistant-vars', { detail: { roleId } }));
    return true;
  } catch { return false; }
}

function hasGameAssistantMvuInitialized(roleId: string): boolean {
  try { return localStorage.getItem(`${MVU_READY_KEY_PREFIX}${roleId}`) === '1'; } catch { return false; }
}

function markGameAssistantMvuInitialized(roleId: string): void {
  try { localStorage.setItem(`${MVU_READY_KEY_PREFIX}${roleId}`, '1'); } catch { /* 状态快照本身仍然可用 */ }
}

function normalizeGameProfileKey(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/(?:当前|本轮|宿主|角色|玩家|主角)/g, '')
    .replace(/[\s_\-—–·:：,，。;；/\\|()（）\[\]【】<>《》“”'‘’]/g, '');
}

/** 唯一模式判据：打开游戏助手就进入游戏卡模式；旧 chatDisplayMode 不再参与行为。 */
export function isGameAssistantRole(role: Pick<Role, 'gameAssistant'> | null | undefined): boolean {
  return role?.gameAssistant?.enabled === true;
}

function normalizeGameProfilePath(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\s_\-—–·:：,，。;；/\\|()（）\[\]【】<>《》“”'‘’]/g, '');
}

const GAME_PROFILE_KEY_ALIASES = [
  ['姓名', '名字', '名称', 'name'],
  ['性别', '生理性别', 'gender', 'sex'],
  ['年龄', '世界年龄', '实际年龄', 'age'],
  ['身份', '世界身份', '职业', 'occupation', 'identity'],
  ['攻受倾向', '攻受属性', '攻受', 'position'],
  ['期望对象', '攻略对象性别', '对象性别', 'targetgender'],
  ['世界叠加机制', '叠加机制', '世界机制', 'worldmechanism'],
].map((group) => group.map(normalizeGameProfileKey));

function canonicalGameProfileKey(value: string): string {
  const normalized = normalizeGameProfileKey(value);
  return GAME_PROFILE_KEY_ALIASES.find((group) => group.includes(normalized))?.[0] || normalized;
}

function isMvuValueTuple(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length >= 2 && (typeof value[1] === 'string' || isRecord(value[1]));
}

interface GameProfileLeaf {
  path: string[];
  key: string;
  value: unknown;
}

interface GameProfileField {
  path: string[];
  key: string;
  value: unknown;
}

function collectGameProfileLeaves(value: Record<string, unknown>, path: string[] = [], out: GameProfileLeaf[] = []): GameProfileLeaf[] {
  for (const [key, child] of Object.entries(value)) {
    const nextPath = [...path, key];
    if (isRecord(child)) collectGameProfileLeaves(child, nextPath, out);
    else out.push({ path: nextPath, key, value: child });
  }
  return out;
}

function splitGameProfilePath(value: string): string[] {
  return String(value || '')
    .replace(/\[(?:"([^"]+)"|'([^']+)'|([^\]]+))\]/g, (_, double, single, bare) => `.${double || single || bare || ''}`)
    .split(/[./\\>›→]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseGameProfileFields(text: string): GameProfileField[] {
  const source = String(text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|span|strong|em)\b[^>]*>/gi, '');
  const fields = new Map<string, GameProfileField>();
  const put = (rawPath: string[], rawValue: unknown) => {
    const path = rawPath.map((part) => String(part || '').trim()).filter(Boolean);
    const key = path.at(-1) || '';
    const value = rawValue;
    if (!key || value == null || isRecord(value)) return;
    const cleanValue = typeof value === 'string' ? value.trim() : clonePlain(value);
    if (cleanValue === '') return;
    const identity = normalizeGameProfilePath(path.join('.')) || canonicalGameProfileKey(key);
    fields.set(identity, { path, key, value: cleanValue });
  };
  const visitJson = (value: Record<string, unknown>, path: string[] = []) => {
    for (const [key, child] of Object.entries(value)) {
      const nextPath = [...path, key];
      if (isRecord(child)) visitJson(child, nextPath);
      else put(nextPath, child);
    }
  };
  const jsonCandidate = source.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (jsonCandidate.startsWith('{') && jsonCandidate.endsWith('}')) {
    try {
      const parsed = JSON.parse(jsonCandidate);
      if (isRecord(parsed)) {
        visitJson(parsed);
        return [...fields.values()];
      }
    } catch { /* 继续按普通“字段：值”文本解析 */ }
  }
  const sectionStack: Array<{ indent: number; path: string[] }> = [];
  for (const line of source.split(/\r?\n/)) {
    const match = /^(\s*)(?:[-•]\s*)?[`*_'“”‘’「」『』【】]*([^:：\n]{1,80}?)[`*_'“”‘’「」『』【】]*\s*[:：]\s*([\s\S]{0,1000}?)\s*$/.exec(line);
    if (!match) continue;
    const indent = match[1].replace(/\t/g, '  ').length;
    while (sectionStack.length && indent <= sectionStack.at(-1)!.indent) sectionStack.pop();
    const label = match[2].trim();
    if (!label || /[。！？!?]/.test(label) || /^(?:https?|data|style|background|color|font|padding|margin|border)$/i.test(label)) continue;
    const explicitPath = splitGameProfilePath(label);
    const parentPath = explicitPath.length > 1 ? [] : (sectionStack.at(-1)?.path || []);
    const path = [...parentPath, ...explicitPath];
    const value = match[3].trim().replace(/^[`*_'“”‘’]+|[`*_'“”‘’]+$/g, '').trim();
    if (!value) {
      sectionStack.push({ indent, path });
      continue;
    }
    if (!value || /^(?:\{|\[\s*\{)/.test(value) || /<\/?(?:UpdateVariable|JSONPatch)\b/i.test(value)) continue;
    // 普通字段行先保留原串，再按目标 schema 的现有类型转换；避免编号 001 被误改成 1。
    put(path, value);
  }
  return [...fields.values()];
}

function coerceGameProfileValue(raw: unknown, current: unknown): unknown {
  const base = isMvuValueTuple(current) ? current[0] : current;
  if (Array.isArray(raw)) return clonePlain(raw);
  if (typeof raw !== 'string') {
    if (typeof base === 'string') return String(raw);
    if (typeof base === 'number' && typeof raw === 'number') return raw;
    if (typeof base === 'boolean' && typeof raw === 'boolean') return raw;
    return clonePlain(raw);
  }
  if (typeof base === 'number') {
    const normalized = raw.replace(/[,，]/g, '').trim();
    return /^-?\d+(?:\.\d+)?$/.test(normalized) ? Number(normalized) : raw;
  }
  if (typeof base === 'boolean' && /^(?:true|false|是|否)$/i.test(raw)) return /^(?:true|是)$/i.test(raw);
  if (base == null) return parseScalar(raw);
  return raw;
}

function replaceGameProfileLeaf(root: Record<string, unknown>, leaf: GameProfileLeaf, raw: unknown): void {
  let parent: any = root;
  for (let index = 0; index < leaf.path.length - 1; index++) parent = parent[leaf.path[index]];
  const key = leaf.path.at(-1) || leaf.key;
  if (isMvuValueTuple(parent[key])) {
    const tuple = clonePlain(parent[key]);
    tuple[0] = coerceGameProfileValue(isMvuValueTuple(raw) ? raw[0] : raw, tuple[0]);
    parent[key] = tuple;
  } else parent[key] = coerceGameProfileValue(raw, parent[key]);
}

/**
 * 酒馆开局表单通常先把“姓名：…”这类档案写入世界书，再 /send 触发生成。
 * `/setentryfield` 本身不会更新 MVU，因此按现有 stat_data 叶子做受限语义匹配：
 * 只改已经存在且唯一最匹配的路径，绝不凭表单字段发明新变量。
 */
export function mergeGameAssistantProfileVariables(
  variables: Record<string, unknown>,
  profileText: string,
): { variables: Record<string, unknown>; updatedPaths: string[] } {
  const next = clonePlain(canonicalGameAssistantVariables(variables));
  const leaves = collectGameProfileLeaves(next);
  const updatedPaths: string[] = [];
  for (const field of parseGameProfileFields(profileText)) {
    const fieldExact = normalizeGameProfileKey(field.key);
    const fieldPath = normalizeGameProfilePath(field.path.join('.'));
    const fieldCanonical = canonicalGameProfileKey(field.key);
    const ranked: Array<{ leaf: GameProfileLeaf; score: number }> = [];
    for (const leaf of leaves) {
      const leafExact = normalizeGameProfileKey(leaf.key);
      const leafCanonical = canonicalGameProfileKey(leaf.key);
      const leafPath = normalizeGameProfilePath(leaf.path.join('.'));
      let score = leafPath === fieldPath || leafPath.endsWith(fieldPath)
        ? 600
        : (leafExact === fieldExact || (leafExact.length >= 2 && fieldExact.endsWith(leafExact))
            ? 400
            : (leafCanonical === fieldCanonical ? 300 : 0));
      if (!score) continue;
      const joined = normalizeGameProfileKey(leaf.path.join('.'));
      if (/世界/.test(field.key) && leaf.path.some((part) => /世界/.test(part))) score += 40;
      if (/(?:宿主|角色|玩家|主角)/.test(field.key) && leaf.path.some((part) => /(?:宿主|角色|玩家|主角)/.test(part))) score += 40;
      if (/^(?:姓名|性别|年龄|身份)$/.test(fieldCanonical) && leaf.path.some((part) => /(?:宿主|角色|玩家|主角|档案)/.test(part))) score += 20;
      if (joined.endsWith(fieldExact)) score += 10;
      const fieldContext = field.path.slice(0, -1).map(normalizeGameProfileKey).filter(Boolean);
      for (const context of fieldContext) {
        if (leaf.path.slice(0, -1).some((part) => normalizeGameProfileKey(part) === context)) score += 80;
      }
      ranked.push({ leaf, score });
    }
    ranked.sort((a, b) => b.score - a.score || a.leaf.path.length - b.leaf.path.length);
    const best = ranked[0];
    if (!best) continue;
    // 同名叶子无法从表单路径中消歧时宁可不写，也不能把玩家资料灌进 NPC。
    const tied = ranked.filter((candidate) => candidate.score === best.score);
    if (tied.length > 1) continue;
    replaceGameProfileLeaf(next, best.leaf, field.value);
    updatedPaths.push(`/${best.leaf.path.join('/')}`);
  }
  return { variables: next, updatedPaths: [...new Set(updatedPaths)] };
}

export function syncGameAssistantProfileVariables(
  roleId: string,
  initial: Record<string, unknown>,
  profileText: string,
): number {
  const merged = mergeGameAssistantProfileVariables(readGameAssistantVariables(roleId, initial), profileText);
  return merged.updatedPaths.length && writeGameAssistantVariables(roleId, merged.variables) ? merged.updatedPaths.length : 0;
}

export function resetGameAssistantVariables(roleId: string): void {
  try {
    localStorage.removeItem(`${VAR_KEY_PREFIX}${roleId}`);
    localStorage.removeItem(`${MVU_READY_KEY_PREFIX}${roleId}`);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('pgy:game-assistant-vars', { detail: { roleId } }));
  } catch { /* ignore */ }
}

function flattenScripts(rows: GameAssistantScript[] | undefined, out: string[] = []): string[] {
  for (const raw of (rows || []) as unknown[]) {
    if (!raw) continue;
    // Tavern Helper 历史导出既有对象，也有 [名称, 代码] / 纯代码字符串；三种都接住。
    if (typeof raw === 'string') {
      // Helper 导出里的远程 ES module 不能放进 AsyncFunction，否则一条 import
      // 就会让整轮渲染回退。网络依赖仍不在沙箱执行，本地兼容层接管 MVU。
      if (raw.trim() && !/^\s*(?:import(?:\s|['"{*])|export\s)/m.test(raw)) out.push(raw);
      continue;
    }
    if (Array.isArray(raw)) {
      const code = [...raw].reverse().find((value) => typeof value === 'string' && value.trim());
      if (typeof code === 'string' && !/^\s*(?:import(?:\s|['"{*])|export\s)/m.test(code)) out.push(code);
      continue;
    }
    const row = raw as GameAssistantScript;
    if (row.enabled === false) continue;
    const code = [row.content, row.script, row.code].find((value) => typeof value === 'string' && value.trim());
    if (typeof code === 'string' && !/^\s*(?:import(?:\s|['"{*])|export\s)/m.test(code)) out.push(code);
    const children = gameAssistantScriptChildren(row);
    if (children) flattenScripts(children, out);
  }
  return out;
}

function sourceTemplate(role: Role): string {
  const source = role.gameAssistant?.source;
  if (!source) return '';
  return [
    source.systemPrompt ? `【角色卡·系统提示】\n${source.systemPrompt}` : '',
    source.description ? `【角色卡·定义】\n${source.description}` : '',
    source.personality ? `【角色卡·性格】\n${source.personality}` : '',
    source.scenario ? `【角色卡·场景】\n${source.scenario}` : '',
    source.mesExample ? `【角色卡·对话示例】\n${source.mesExample}` : '',
    source.postHistory ? `【角色卡·后置要求】\n${source.postHistory}` : '',
  ].filter(Boolean).join('\n\n').slice(0, MAX_TEMPLATE_CHARS);
}

function selectedSpecialEntries(role: Role, worldbooks: Worldbook[]): WorldbookEntry[] {
  const ids = new Set(role.worldbookIds || []);
  return worldbooks.flatMap((book) => ids.has(book.id) ? (book.entries || []) : [])
    .filter((entry) => isGameAssistantWorldbookEntry(entry) && !/\[(?:InitialVariables|init[_ ]?var)\]|@@initial_variables\b/i.test(`${entry.comment || ''}\n${entry.content || ''}`));
}

const SANDBOX_SRC = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; img-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'unsafe-eval'"><script>
(() => {
  const own = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const segs = (path) => Array.isArray(path) ? path.map(String) : String(path || '').replace(/^\\//, '').split(path && String(path).startsWith('/') ? '/' : '.').filter(Boolean).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  const statePath = (path) => { const parts = segs(path); if (/^(?:stat_data|display_data)$/i.test(parts[0] || '')) parts.shift(); return parts; };
  const getAt = (obj, path, fallback) => { let cur = obj; for (const key of segs(path)) { if (!own(cur) && !Array.isArray(cur)) return fallback; cur = cur[key]; if (cur === undefined) return fallback; } return cur; };
  const setAt = (obj, path, value) => { const ss = segs(path); if (!ss.length) return value; let cur = obj; ss.forEach((key, i) => { if (i === ss.length - 1) cur[key] = value; else { if (!own(cur[key]) && !Array.isArray(cur[key])) cur[key] = {}; cur = cur[key]; } }); return obj; };
  const mergeState = (target, patch) => { if (!own(patch)) return target; Object.keys(patch).forEach((key) => { const value = patch[key]; if (own(value) && own(target[key])) mergeState(target[key], value); else target[key] = value == null ? value : JSON.parse(JSON.stringify(value)); }); return target; };
  const delAt = (obj, path) => { const ss = segs(path); let cur = obj; for (let i = 0; i < ss.length - 1; i++) { cur = cur && cur[ss[i]]; if (!cur) return; } if (cur) Array.isArray(cur) ? cur.splice(Number(ss.at(-1)), 1) : delete cur[ss.at(-1)]; };
  const compile = (tpl) => {
    let code = "let __out=''; const print=(...v)=>{__out+=v.join('')};\\n";
    let at = 0; const re = /<%([%=#_-]?)([\\s\\S]*?)([-_]?)(?:%>)/g; let m;
    while ((m = re.exec(tpl))) {
      let plain = tpl.slice(at, m.index); if (m[1] === '_') plain = plain.replace(/[ \\t]*$/, '');
      code += '__out+=' + JSON.stringify(plain) + ';\\n';
      const body = m[2] || '';
      if (m[1] === '%') code += '__out+=' + JSON.stringify('<%' + body.replace(/%$/, '') + '%>') + ';\\n';
      else if (m[1] === '#') { /* EJS 注释 */ }
      else if (m[1] === '=') code += '__out+=__escapeOutput(String(await (' + body + ') ?? ""));\\n';
      else if (m[1] === '-') code += '__out+=String(await (' + body + ') ?? "");\\n';
      else code += body + '\\n';
      at = re.lastIndex;
      if (m[3] === '-' || m[3] === '_') while (at < tpl.length && /[\\r\\n]/.test(tpl[at])) at++;
    }
    code += '__out+=' + JSON.stringify(tpl.slice(at)) + '; return __out;';
    return code;
  };
  addEventListener('message', async (event) => {
    const d = event.data || {}; if (event.source !== parent || d.channel !== 'pgy-game-assistant-run') return;
    try {
      const local = own(d.variables) ? JSON.parse(JSON.stringify(d.variables)) : {};
      const initial = own(d.initial) ? JSON.parse(JSON.stringify(d.initial)) : {};
      const callbacks = new Map();
      const eventOn = (name, fn) => { if (typeof fn !== 'function') return; const list = callbacks.get(String(name)) || []; list.push(fn); callbacks.set(String(name), list); };
      const eventOnce = (name, fn) => { const wrap = (...args) => { const list = callbacks.get(String(name)) || []; callbacks.set(String(name), list.filter((x) => x !== wrap)); return fn(...args); }; eventOn(name, wrap); };
      const eventEmit = async (name, ...args) => { for (const fn of callbacks.get(String(name)) || []) await fn(...args); };
      const getvar = (path, fallback) => getAt(local, statePath(path), fallback);
      const setvar = (path, value) => { setAt(local, statePath(path), value); return value; };
      const addvar = (path, value) => { const next = Number(getvar(path, 0)) + Number(value || 0); setvar(path, next); return next; };
      const incvar = (path) => addvar(path, 1); const decvar = (path) => addvar(path, -1);
      const delvar = (path) => delAt(local, statePath(path));
      const variableEnvelope = () => Object.assign({}, local, { stat_data: local, display_data: local, initial, local, message: {}, global: {}, cache: {} });
      const variables = new Proxy(local, { get: (target, key) => {
        if (key === 'stat_data' || key === 'display_data' || key === 'local') return local;
        if (key === 'initial') return initial;
        return target[key];
      } });
      const env = Object.assign({}, d.context || {}, {
        variables, getvar, setvar, addvar, incvar, decvar, delvar,
        __escapeOutput: (text) => d.context?.runType === 'render' ? text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') : text,
        getchar: (field) => field ? getAt(d.context?.character || {}, field, '') : (d.context?.character || {}),
        getwi: (bookName, entryName) => {
          const books = d.context?.worldbooks || [];
          const entries = entryName == null ? books.flatMap((b) => b.entries || []) : (books.find((b) => b.name === bookName || b.id === bookName)?.entries || []);
          const name = entryName == null ? bookName : entryName;
          const entry = entries.find((e) => e.comment === name || e.id === name);
          return entry?.content || '';
        },
        getLocalVar: getvar, setLocalVar: setvar, getGlobalVar: getvar, setGlobalVar: setvar,
        getMessageVar: getvar, setMessageVar: setvar, getVariables: variableEnvelope,
        replaceVariables: (value) => String(value || '').replace(/\\{\\{getvar::([^}]+)}}/gi, (_, p) => String(getvar(p.trim(), ''))),
        parseJSON: (value, fallback = null) => { try { return JSON.parse(value); } catch { return fallback; } },
        eventOn, eventOnce, eventEmit, event_types: { APP_READY: 'APP_READY', CHAT_CHANGED: 'CHAT_CHANGED', GENERATION_STARTED: 'GENERATION_STARTED' },
        TavernHelper: { getVariables: variableEnvelope, setVariables: (next) => { if (own(next)) mergeState(local, own(next.stat_data) ? next.stat_data : (own(next.display_data) ? next.display_data : next)); return variableEnvelope(); }, eventOn, eventOnce, eventEmit },
        Mvu: {
          events: {
            VARIABLE_INITIALIZED: 'mag_variable_initialized', VARIABLE_UPDATE_STARTED: 'mag_variable_update_started',
            COMMAND_PARSED: 'mag_command_parsed', VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended',
            BEFORE_MESSAGE_UPDATE: 'mag_before_message_update', SINGLE_VARIABLE_UPDATED: 'mag_variable_updated'
          },
          getMvuData: variableEnvelope,
          replaceMvuData: async (next) => { if (own(next)) mergeState(local, own(next.stat_data) ? next.stat_data : (own(next.display_data) ? next.display_data : next)); return variableEnvelope(); }
        },
        toastr: { info() {}, success() {}, warning() {}, error() {} },
      });
      // 酒馆卡常把变量写在普通文本里，而不是 EJS：{{getvar::path}}、{{var::path}}
      // 和 {{setvar::path::value}} 都是常见格式。先执行最小宏，再把结果交给模型，
      // 否则 DeepSeek 会看到一堆未展开的控制语法，复杂卡尤其容易只输出思考不出正文。
      const expandTavernMacros = (value) => String(value ?? '')
        .replace(/\{\{setvar::([^:}]+)::([\s\S]*?)\}\}/gi, (_, path, next) => { setvar(String(path).trim(), String(next)); return ''; })
        .replace(/\{\{addvar::([^:}]+)::([^}]+)\}\}/gi, (_, path, delta) => String(addvar(String(path).trim(), Number(delta) || 0)))
        .replace(/\{\{(?:format_message_variable|get_message_variable)::([^}]+)\}\}/gi, (_, path) => {
          const key = String(path).trim();
          const value = /^(?:stat_data|display_data)$/i.test(key) ? local : getAt(local, statePath(key), {});
          try { return JSON.stringify(value); } catch { return '{}'; }
        })
        .replace(/\{\{(?:getvar|var)::([^}]+)\}\}/gi, (_, path) => String(getvar(String(path).trim(), '')))
        .replace(/\{\{user\}\}/gi, String(d.context?.user_name || '用户'))
        .replace(/\{\{char\}\}/gi, String(d.context?.char_name || '角色'))
        .replace(/\{\{newline\}\}/gi, '\\n');
      const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
      if (d.script && String(d.script).trim()) {
        await new AsyncFunction('__env', 'with(__env){\\n' + String(d.script) + '\\n}')(env);
        await eventEmit('APP_READY'); await eventEmit('CHAT_CHANGED');
        if (d.context && d.context.initializeMvu) await eventEmit('mag_variable_initialized', variableEnvelope());
        await eventEmit('GENERATION_STARTED', d.context || {});
      }
      const rendered = [];
      for (const [index, tpl] of (d.templates || []).entries()) {
        if (d.context?.templateEnabled?.[index] === false) { rendered.push(String(tpl || '')); continue; }
        const renderedText = await new AsyncFunction('__env', 'with(__env){\\n' + compile(String(tpl || '')) + '\\n}')(env);
        rendered.push(expandTavernMacros(renderedText));
      }
      parent.postMessage({ channel: 'pgy-game-assistant-result', id: d.id, ok: true, rendered, variables: local }, '*');
    } catch (error) { parent.postMessage({ channel: 'pgy-game-assistant-result', id: d.id, ok: false, error: String(error && (error.stack || error.message) || error) }, '*'); }
  });
  parent.postMessage({ channel: 'pgy-game-assistant-ready' }, '*');
})();
</script>`;

function templateWorkerDocument(): string {
  // 作者脚本在可终止的 Worker 中执行。死循环不能占住页面线程，也不会靠隐藏 iframe 假装超时。
  const program = SANDBOX_SRC.slice(SANDBOX_SRC.indexOf('<script>') + 8, SANDBOX_SRC.lastIndexOf('</script>'));
  const workerSource = `const parent={postMessage:(data)=>self.postMessage(data)}; const addEventListener=(name,fn)=>self.addEventListener(name,(event)=>fn({source:parent,data:event.data}));\n${program}`;
  const encoded = JSON.stringify(workerSource).replace(/</g, '\\u003c');
  return `<!doctype html><meta charset="utf-8"><script>
    const workerUrl=URL.createObjectURL(new Blob([${encoded}],{type:'text/javascript'}));
    const worker=new Worker(workerUrl);let timer;
    worker.onmessage=(event)=>{parent.postMessage(event.data,'*');if(event.data?.channel==='pgy-game-assistant-result'){clearTimeout(timer);worker.terminate();URL.revokeObjectURL(workerUrl)}};
    addEventListener('message',(event)=>{if(event.source!==parent||event.data?.channel!=='pgy-game-assistant-run')return;
      const id=event.data.id;timer=setTimeout(()=>{worker.terminate();URL.revokeObjectURL(workerUrl);parent.postMessage({channel:'pgy-game-assistant-result',id,ok:false,error:'template-timeout'},'*')},${SANDBOX_TIMEOUT_MS - 100});
      worker.postMessage(event.data);
    });
    worker.onerror=()=>{clearTimeout(timer);worker.terminate();URL.revokeObjectURL(workerUrl)};
  </script>`;
}

async function runSandbox(templates: string[], variables: Record<string, unknown>, initial: Record<string, unknown>, context: Record<string, unknown>, script: string): Promise<{ rendered: string[]; variables: Record<string, unknown> }> {
  if (typeof document === 'undefined') throw new Error('sandbox-unavailable');
  const id = `ga-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const iframe = document.createElement('iframe');
  iframe.hidden = true;
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('aria-hidden', 'true');
  const sandboxUrl = URL.createObjectURL(new Blob([isolatedFrameHostDocument(templateWorkerDocument(), { allowTemplateEvaluation: true })], { type: 'text/html' }));
  iframe.src = sandboxUrl;
  document.body.appendChild(iframe);
  return new Promise((resolve, reject) => {
    let sent = false;
    const cleanup = () => { window.removeEventListener('message', onMessage); window.clearTimeout(timer); iframe.remove(); URL.revokeObjectURL(sandboxUrl); };
    const send = () => {
      if (sent || !iframe.contentWindow) return;
      sent = true;
      iframe.contentWindow.postMessage({ channel: 'pgy-game-assistant-run', id, templates, variables, initial, context, script }, '*');
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      if (event.data?.channel === 'pgy-game-assistant-ready') { send(); return; }
      if (event.data?.channel !== 'pgy-game-assistant-result' || event.data?.id !== id) return;
      cleanup();
      if (!event.data.ok) reject(new Error(String(event.data.error || 'template-error')));
      else resolve({ rendered: Array.isArray(event.data.rendered) ? event.data.rendered.map(String) : [], variables: isRecord(event.data.variables) ? event.data.variables : {} });
    };
    window.addEventListener('message', onMessage);
    const timer = window.setTimeout(() => { cleanup(); reject(new Error('template-timeout')); }, SANDBOX_TIMEOUT_MS);
    iframe.addEventListener('load', send, { once: true });
  });
}

function parseInjectParams(comment: string): Record<string, string> {
  const body = comment.replace(/^\s*@INJECT\s*/i, '');
  const out: Record<string, string> = {};
  for (const part of body.match(/(?:[^,"']|"[^"]*"|'[^']*')+/g) || []) {
    const at = part.indexOf('=');
    if (at < 1) continue;
    out[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).trim().replace(/^("|')|("|')$/g, '');
  }
  return out;
}

function entryDirective(entry: WorldbookEntry): { kind: 'generate' | 'inject' | 'render'; spec: string; content: string } | null {
  const comment = String(entry.comment || '').trim();
  const content = String(entry.content || '');
  const mark = `${comment}\n${content}`;
  const bracket = /^\s*\[(GENERATE|RENDER)(?::([^\]]+))?\]/i.exec(comment);
  if (bracket) return { kind: bracket[1].toLowerCase() as 'generate' | 'render', spec: String(bracket[2] || ''), content };
  if (/^\s*@INJECT\b/i.test(comment)) return { kind: 'inject', spec: comment, content };
  const decorator = /@@(generate_before|generate_after|generate|render)\b/i.exec(mark);
  if (decorator) {
    const name = decorator[1].toLowerCase();
    return {
      kind: name.startsWith('generate') ? 'generate' : 'render',
      spec: name === 'generate_before' ? 'BEFORE' : 'AFTER',
      content: content.replace(/^\s*@@[a-z_]+\b[^\n]*\n?/gim, '').trim(),
    };
  }
  return null;
}

function applySpecialEntry(messages: GameAssistantMessage[], entry: WorldbookEntry, content: string): GameAssistantMessage[] {
  const directive = entryDirective(entry);
  if (!directive || directive.kind === 'render') return messages;
  const comment = directive.kind === 'inject' ? directive.spec : `[GENERATE${directive.spec ? `:${directive.spec}` : ''}]`;
  const next = [...messages];
  const gen = /^\[GENERATE(?::([^\]]+))?\]/i.exec(comment);
  if (gen) {
    const spec = String(gen[1] || 'AFTER');
    const indexed = /^(\d+):(BEFORE|AFTER)$/i.exec(spec);
    const regex = /^REGEX:(.+)$/i.exec(spec);
    if (indexed) {
      const index = Math.max(0, Math.min(next.length - 1, Number(indexed[1])));
      const msg = next[index];
      if (msg && typeof msg.content === 'string') msg.content = indexed[2].toUpperCase() === 'BEFORE' ? `${content}\n\n${msg.content}` : `${msg.content}\n\n${content}`;
    } else if (regex) {
      try {
        const re = new RegExp(regex[1], 'i');
        const msg = next.find((row) => typeof row.content === 'string' && re.test(row.content));
        if (msg) msg.content = `${content}\n\n${msg.content}`;
      } catch { /* 坏正则忽略 */ }
    } else if (spec.toUpperCase() === 'BEFORE') {
      const first = next[0];
      if (first && typeof first.content === 'string') first.content = `${content}\n\n${first.content}`;
    } else {
      const last = next[next.length - 1];
      if (last && typeof last.content === 'string') last.content = `${last.content}\n\n${content}`;
    }
    return next;
  }
  if (/^@INJECT\b/i.test(comment)) {
    const p = parseInjectParams(comment);
    const role = p.role === 'assistant' || p.role === 'user' ? p.role : 'system';
    const row = { role, content, __pgyGameAssistantInjected: true } as GameAssistantMessage;
    if (p.pos != null) {
      const raw = Number(p.pos);
      const index = raw < 0 ? Math.max(0, next.length + raw + 1) : Math.min(next.length, Math.max(0, raw));
      next.splice(index, 0, row);
      return next;
    }
    if (p.regex) {
      try {
        const re = new RegExp(p.regex, 'i');
        const target = next.map((msg, index) => ({ msg, index })).find(({ msg }) => typeof msg.content === 'string' && re.test(msg.content));
        if (target) next.splice(target.index + (p.at === 'after' ? 1 : 0), 0, row); else next.push(row);
      } catch { next.push(row); }
      return next;
    }
    const candidates = next.map((msg, index) => ({ msg, index })).filter(({ msg }) => !p.target || msg.role === p.target);
    const pick = Number(p.index || 1);
    const target = pick < 0 ? candidates.at(pick) : candidates[Math.max(0, pick - 1)];
    if (target) next.splice(target.index + (p.at === 'after' ? 1 : 0), 0, row); else next.push(row);
  }
  return next;
}

export async function prepareGameAssistantTurn(
  role: Role,
  systemPrompt: string,
  messages: GameAssistantMessage[],
  worldbooks: Worldbook[],
  userName: string,
): Promise<PreparedGameAssistantTurn> {
  const cfg = role.gameAssistant;
  if (!cfg?.enabled) return { systemPrompt, messages, variableChars: 0, activityChars: 0 };
  const initial = collectGameAssistantInitialVariables(role, worldbooks);
  const variables = cfg.variables ? readGameAssistantVariables(role.id, initial) : initial;
  // RENDER 条目不能在生成阶段求值（例如 setvar 会提早写存档）。
  const special = selectedSpecialEntries(role, worldbooks).filter((entry) => {
    const kind = entryDirective(entry)?.kind;
    return kind === 'inject' ? cfg.promptInjection : kind === 'generate' && cfg.contentInjection && !entry.disabled;
  });
  const source = sourceTemplate(role);
  const stringMessageIndexes: number[] = [];
  // 角色 stable system 不交给第三方卡沙箱重写。卡的人格/规则本来就在 source，
  // 显式 @INJECT 也会在下方进入活动块；这样一个变量宏变化不会复制整份核心记忆。
  const templates = [source];
  messages.forEach((message, index) => {
    if (typeof message.content === 'string') { stringMessageIndexes.push(index); templates.push(message.content); }
  });
  for (const entry of special) templates.push(entryDirective(entry)?.content ?? entry.content ?? '');
  const script = cfg.helperScripts ? flattenScripts(cfg.scripts).join('\n\n').slice(0, MAX_SCRIPT_CHARS) : '';
  const context = {
    user_name: userName || '用户', char_name: role.name, userName: userName || '用户', charName: role.name,
    runType: 'generate', roleId: role.id,
    templateEnabled: [cfg.templates && cfg.templateScopes?.character !== false,
      ...stringMessageIndexes.map(() => cfg.templates && cfg.templateScopes?.messages !== false),
      ...special.map(() => cfg.templates && cfg.templateScopes?.injections !== false)],
    character: { ...cfg.source, name: role.name },
    worldbooks: worldbooks.filter((book) => role.worldbookIds?.includes(book.id)),
    initializeMvu: cfg.variables && !hasGameAssistantMvuInitialized(role.id),
    lastUserMessage: [...messages].reverse().find((message) => message.role === 'user' && typeof message.content === 'string')?.content || '',
    lastCharMessage: [...messages].reverse().find((message) => message.role === 'assistant' && typeof message.content === 'string')?.content || '',
  };
  try {
    const result = await runSandbox(templates, variables, initial, context, script);
    if (cfg.variables) {
      if (writeGameAssistantVariables(role.id, result.variables)) markGameAssistantMvuInitialized(role.id);
    }
    let cursor = 0;
    const renderedSource = result.rendered[cursor++] || '';
    let nextMessages = messages.map((message) => ({ ...message }));
    for (const index of stringMessageIndexes) nextMessages[index].content = result.rendered[cursor++] ?? nextMessages[index].content;
    for (let i = 0; i < special.length; i++) {
      const entry = special[i];
      const rendered = result.rendered[cursor++] ?? entry.content ?? '';
      const directive = entryDirective(entry);
      if (directive?.kind === 'inject' && cfg.promptInjection) nextMessages = applySpecialEntry(nextMessages, entry, rendered);
      else if (directive?.kind === 'generate' && cfg.contentInjection) nextMessages = applySpecialEntry(nextMessages, entry, rendered);
    }
    // Stateful resume 只发送最后一个 user，无法在既有历史中补插新的 system/user/assistant
    // 角色行。显式 @INJECT 因此统一保留为带原角色标签的本轮活动资料，不能悄悄丢失。
    const injectedRows = nextMessages.filter((message) => (
      (message.__pgyGameAssistantInjected === true || message.role === 'system')
      && typeof message.content === 'string'
    ));
    nextMessages = nextMessages.filter((message) => message.__pgyGameAssistantInjected !== true && message.role !== 'system');
    const activityParts = [
      renderedSource.trim() ? renderedSource : '',
      ...injectedRows.map((message) => `【卡片注入·本轮${message.role}位】\n${message.content}`),
      GAME_ASSISTANT_SURFACE_CAPABILITY_BOUNDARY,
      GAME_ASSISTANT_NARRATIVE_FORMAT_HINT,
      cfg.variables ? GAME_ASSISTANT_VARIABLE_SYNC_HINT : '',
    ].filter(Boolean);
    const activityBlock = `【当前活动·游戏助手】\n${activityParts.join('\n\n')}\n【/当前活动·游戏助手】`;
    const activityChars = prependCurrentActivityContext(nextMessages, activityBlock);
    return {
      systemPrompt,
      messages: nextMessages,
      variableChars: JSON.stringify(result.variables).length,
      activityChars,
    };
  } catch (error) {
    // 失败关闭：卡片沙箱超时/报错时照常发送静态卡资料，不执行脚本、不写变量、不阻断聊天。
    // 失败资料也只进本轮 user 活动块，稳定 system 仍逐字不变。
    const fallbackPersona = role.persona?.trim();
    const fallbackSource = source.trim() || fallbackPersona || '';
    const activityBlock = `【当前活动·游戏助手】\n${[
      fallbackSource,
      GAME_ASSISTANT_SURFACE_CAPABILITY_BOUNDARY,
      GAME_ASSISTANT_NARRATIVE_FORMAT_HINT,
      cfg.variables ? GAME_ASSISTANT_VARIABLE_SYNC_HINT : '',
    ].filter(Boolean).join('\n\n')}\n【/当前活动·游戏助手】`;
    const nextMessages = messages.map((message) => ({ ...message }));
    const activityChars = prependCurrentActivityContext(nextMessages, activityBlock);
    return {
      systemPrompt,
      messages: nextMessages,
      variableChars: JSON.stringify(variables).length,
      activityChars,
      warning: String((error as Error)?.message || error),
    };
  }
}

/** 显示阶段只处理副本，绝不重写原消息或重复执行存档更新。 */
export function hasGameAssistantRenderWork(role: Role, text: string, worldbooks: Worldbook[]): boolean {
  const cfg = role.gameAssistant;
  return !!cfg?.enabled && ((cfg.templates && cfg.renderTemplates !== false && /<%|\{\{(?:getvar|var)::/.test(text))
    || (cfg.renderContentInjection !== false && selectedSpecialEntries(role, worldbooks).some((entry) => !entry.disabled && entryDirective(entry)?.kind === 'render')));
}

export async function renderGameAssistantMessage(role: Role, text: string, worldbooks: Worldbook[], userName: string): Promise<{ text: string; warning?: string }> {
  const cfg = role.gameAssistant;
  if (!cfg?.enabled) return { text };
  const special = cfg.renderContentInjection !== false ? selectedSpecialEntries(role, worldbooks)
    .filter((entry) => !entry.disabled && entryDirective(entry)?.kind === 'render') : [];
  const before = special.filter((entry) => entryDirective(entry)?.spec.toUpperCase() === 'BEFORE');
  const after = special.filter((entry) => !before.includes(entry));
  const pieces = [...before.map((entry) => entryDirective(entry)!.content), text, ...after.map((entry) => entryDirective(entry)!.content)];
  if (cfg.renderTemplates === false || !cfg.templates || !pieces.some((part) => /<%|\{\{(?:getvar|var)::/.test(part))) return { text: pieces.join('\n\n') };
  const initial = collectGameAssistantInitialVariables(role, worldbooks);
  try {
    const result = await runSandbox(pieces, readGameAssistantVariables(role.id, initial), initial, {
      runType: 'render', user_name: userName, char_name: role.name,
      character: { ...cfg.source, name: role.name },
      worldbooks: worldbooks.filter((book) => role.worldbookIds?.includes(book.id)),
    }, '');
    return { text: result.rendered.join('\n\n') };
  } catch (error) {
    return { text, warning: `显示模板未执行：${error instanceof Error ? error.message : '模板错误'}` };
  }
}

function pointerSegments(path: string): string[] {
  const parts = String(path || '').replace(/^\//, '').split('/').filter(Boolean).map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (/^(?:stat_data|display_data)$/i.test(parts[0] || '')) parts.shift();
  return parts;
}

function getPointer(root: any, path: string): any {
  let current = root;
  for (const key of pointerSegments(path)) current = current?.[key];
  return current;
}

function setPointer(root: any, path: string, value: unknown, remove = false): void {
  const parts = pointerSegments(path);
  if (!parts.length) return;
  let current = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!current[key] || typeof current[key] !== 'object') current[key] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    current = current[key];
  }
  const last = parts[parts.length - 1];
  if (remove) Array.isArray(current) ? current.splice(Number(last), 1) : delete current[last];
  else if (Array.isArray(current) && last === '-') current.push(clonePlain(value));
  else current[last] = clonePlain(value);
}

function insertPointer(root: any, path: string, value: unknown): void {
  const parts = pointerSegments(path);
  if (!parts.length) return;
  let current = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!current[key] || typeof current[key] !== 'object') current[key] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    current = current[key];
  }
  const last = parts[parts.length - 1];
  if (Array.isArray(current)) {
    if (last === '-') current.push(clonePlain(value));
    else current.splice(Math.max(0, Number(last) || 0), 0, clonePlain(value));
  } else current[last] = clonePlain(value);
}

export interface GameVariablePatch { op: string; path: string; value?: unknown; from?: string; to?: string }

interface GameAssistantStatePayload {
  start: number;
  end: number;
  language: string;
  body: string;
  value: Record<string, unknown>;
}

function gameAssistantStatePayloads(text: string, knownVariables: Record<string, unknown> = {}): GameAssistantStatePayload[] {
  const source = String(text || '');
  const knownKeys = new Set(Object.keys(canonicalGameAssistantVariables(knownVariables)));
  const payloads: GameAssistantStatePayload[] = [];
  const seen = new Set<string>();
  const accept = (bodyRaw: string, start: number, end: number, explicit: boolean, language = '') => {
    const body = bodyRaw.trim().replace(/^```(?:jsonc?|ya?ml|mvu|state|variables?)?\s*/i, '').replace(/\s*```$/, '');
    if (!body || body.length > MAX_VARIABLE_CHARS) return;
    let parsed: unknown;
    try { parsed = JSON.parse(body); }
    catch { try { parsed = parseYaml(body, { maxAliasCount: 20 }); } catch { return; } }
    if (!isRecord(parsed)) return;
    const canonical = canonicalGameAssistantVariables(parsed);
    const keys = Object.keys(canonical);
    if (!keys.length) return;
    const overlapsKnownState = keys.some((key) => knownKeys.has(key));
    const hasMvuEnvelope = isRecord(parsed.stat_data) || isRecord(parsed.display_data);
    const isOnlyPayload = keys.length >= 2 && !`${source.slice(0, start)}${source.slice(end)}`.trim();
    // 旧卡常在剧情后只给一个无标签的多根状态树；用“至少两个结构化根”识别，
    // 不看根名，因此星图、配方、声望、关系网等任何新栏目都同样成立。
    const hasStructuredRoots = keys.length >= 2 && keys.every((key) => isRecord(canonical[key]) || Array.isArray(canonical[key]));
    if (!explicit && !hasMvuEnvelope && !overlapsKnownState && !isOnlyPayload && !hasStructuredRoots) return;
    const identity = `${start}:${end}`;
    if (seen.has(identity)) return;
    seen.add(identity);
    payloads.push({ start, end, language, body: bodyRaw, value: canonical });
  };
  for (const fence of scanMarkdownCodeFences(source)) {
    // 带 filename/file/name 的围栏是角色明确发给用户的可下载文件，不是游戏变量控制包。
    if (!isGameAssistantStateFenceCandidate(fence)) continue;
    if (fence.language && !/^(?:jsonc?|ya?ml|mvu|state|variables?)$/.test(fence.language)) continue;
    accept(fence.body, fence.start, fence.end, false, fence.language);
  }
  const tagged = /<(mvu[_-]?update|state[_-]?update|variable[_-]?state|stat_data|display_data)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagged.exec(source)) !== null) {
    accept(match[2], match.index, match.index + match[0].length, true, match[1].toLowerCase());
  }
  const ordered = payloads.sort((a, b) => a.start - b.start || b.end - a.end);
  const nonOverlapping: GameAssistantStatePayload[] = [];
  let consumedUntil = -1;
  for (const payload of ordered) {
    if (payload.start < consumedUntil) continue;
    nonOverlapping.push(payload);
    consumedUntil = payload.end;
  }
  return nonOverlapping;
}

/** Full-state JSON is a control payload used by older MVU cards, not chat copy. */
export function extractGameAssistantStateSnapshots(text: string, knownVariables: Record<string, unknown> = {}): Record<string, unknown>[] {
  return gameAssistantStatePayloads(text, knownVariables).map((payload) => payload.value);
}

/** Hide only positively identified fenced state snapshots; ordinary JSON examples remain visible. */
export function stripGameAssistantStatePayloads(text: string, knownVariables: Record<string, unknown> = {}): string {
  const source = String(text || '');
  const payloads = gameAssistantStatePayloads(source, knownVariables);
  if (!payloads.length) return text;
  let out = '';
  let cursor = 0;
  for (const payload of payloads) {
    out += source.slice(cursor, payload.start);
    cursor = payload.end;
  }
  out += source.slice(cursor);
  return out.replace(/^[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

// ST 卡常把 <UpdateVariable> 写成 /<(update(?:variable)?)>/ 一类兼容表达式，
// 因此这里按 update 词根识别，确保“变量更新中/完整变量更新”的大段 HTML 也只在显示时生成。
const GAME_DISPLAY_PROTOCOL_RE = /StatusPlaceHolderImpl|update|launch_config|resume_mode/i;

/** 重型卡的状态栏常有几万字节，只在显示时替换，不把同一份 HTML 复制进每条消息。 */
export function partitionGameAssistantRegexScripts(scripts: RegexScript[]): { immediate: RegexScript[]; deferred: RegexScript[] } {
  const pick = (deferred: boolean) => scripts.map((group) => ({
    ...group,
    entries: (group.entries || []).filter((entry) => {
      // SillyTavern 的 markdownOnly 是“只改显示，不改聊天原文”。以前只按协议标签分流，
      // 普通 [状态栏]→HTML 美化会被错误地在收流结束时跑一次；流式未闭合或少一字段时
      // 一旦没命中，之后打开历史消息再也不会重试，于是整块方括号原文直接漏到屏幕。
      const displayOnly = entry.markdownOnly === true
        || /^\s*\[(?:美化|markdown(?: only)?)\]/i.test(entry.name || '')
        || GAME_DISPLAY_PROTOCOL_RE.test(entry.findRegex || '');
      return displayOnly === deferred;
    }),
  })).filter((group) => group.entries.length > 0);
  return { immediate: pick(false), deferred: pick(true) };
}

export function applyGameAssistantJsonPatch(variables: Record<string, unknown>, patches: GameVariablePatch[]): Record<string, unknown> {
  const out = clonePlain(variables || {});
  for (const patch of patches || []) {
    if (!patch || typeof patch.path !== 'string') continue;
    const op = String(patch.op || '').toLowerCase();
    if (op === 'remove' || op === 'delete' || op === 'unset') setPointer(out, patch.path, undefined, true);
    else if (op === 'add' || op === 'insert' || op === 'append' || op === 'push') insertPointer(out, patch.path, patch.value);
    else if (op === 'replace' || op === 'set' || op === 'assign' || op === 'update') setPointer(out, patch.path, patch.value);
    else if (op === 'merge') {
      const before = getPointer(out, patch.path);
      const next = isRecord(before) && isRecord(patch.value)
        ? deepMergeGameVariables(before, patch.value)
        : clonePlain(patch.value);
      setPointer(out, patch.path, next);
    }
    else if (op === 'legacy-set') {
      const before = getPointer(out, patch.path);
      const next = Array.isArray(before) && before.length > 1
        ? [clonePlain(patch.value), ...clonePlain(before.slice(1))]
        : patch.value;
      setPointer(out, patch.path, next);
    }
    else if (op === 'delta' || op === 'increment' || op === 'inc' || op === 'decrement' || op === 'dec') {
      const before = getPointer(out, patch.path);
      const amount = (op === 'decrement' || op === 'dec' ? -1 : 1) * Number(patch.value ?? 1);
      if (Array.isArray(before) && before.length) {
        const next = clonePlain(before);
        next[0] = Number(before[0] || 0) + amount;
        setPointer(out, patch.path, next);
      } else setPointer(out, patch.path, Number(before || 0) + amount);
    }
    else if (op === 'toggle') setPointer(out, patch.path, !Boolean(getPointer(out, patch.path)));
    else if ((op === 'copy' || op === 'move') && patch.from) {
      const value = clonePlain(getPointer(out, patch.from));
      if (op === 'move') setPointer(out, patch.from, undefined, true);
      setPointer(out, patch.path, value);
    }
  }
  return out;
}

function legacyPathSegments(path: string): string[] {
  if (path.startsWith('/')) return pointerSegments(path);
  const parts: string[] = [];
  let token = '';
  let quote = '';
  let escaped = false;
  const push = () => { const value = token.trim(); if (value) parts.push(value); token = ''; };
  for (let i = 0; i < path.length; i++) {
    const ch = path[i];
    if (quote) {
      if (escaped) { token += ch; escaped = false; }
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      else token += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '.' || ch === '[' || ch === ']') { push(); continue; }
    token += ch;
  }
  push();
  return parts;
}

function dotPathToPointer(path: string): string {
  const parts = legacyPathSegments(path);
  if (/^(?:stat_data|display_data)$/i.test(parts[0] || '')) parts.shift();
  return `/${parts.map((part) => part.replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`;
}

function splitLegacyArgs(source: string): string[] {
  const out: string[] = [];
  let start = 0, round = 0, square = 0, curly = 0, quote = '', escaped = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') round++;
    else if (ch === ')') round--;
    else if (ch === '[') square++;
    else if (ch === ']') square--;
    else if (ch === '{') curly++;
    else if (ch === '}') curly--;
    else if (ch === ',' && round === 0 && square === 0 && curly === 0) { out.push(source.slice(start, i).trim()); start = i + 1; }
  }
  out.push(source.slice(start).trim());
  return out;
}

function parseLooseLiteral(source: string): unknown {
  const raw = String(source || '').trim();
  try { return JSON.parse(raw); } catch { /* 尝试酒馆卡常见的 JS 字面量 */ }
  const normalized = raw
    .replace(/'((?:\\.|[^'\\])*)'/g, (_, body) => JSON.stringify(String(body).replace(/\\'/g, "'").replace(/\\\\/g, '\\')))
    .replace(/([{,]\s*)([^\s{}\[\],:'"]+)\s*:/g, '$1"$2":')
    .replace(/\bundefined\b/g, 'null');
  try { return JSON.parse(normalized); } catch { return parseScalar(raw); }
}

interface LegacyVariableCall { op: 'set' | 'add' | 'remove' | 'insert' | 'delete' | 'move'; args: string[]; start: number; end: number }

function scanLegacyVariableCalls(text: string): LegacyVariableCall[] {
  const calls: LegacyVariableCall[] = [];
  const re = /_\.(set|add|remove|insert|delete|move)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const start = re.lastIndex;
    let round = 1, quote = '', escaped = false, end = -1;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '(') round++;
      else if (ch === ')' && --round === 0) { end = i; break; }
    }
    if (end < 0) break;
    const args = splitLegacyArgs(text.slice(start, end));
    calls.push({ op: match[1] as LegacyVariableCall['op'], args, start: match.index, end: end + 1 });
    re.lastIndex = end + 1;
  }
  return calls;
}

function extractLegacyVariablePatches(text: string): GameVariablePatch[] {
  const patches: GameVariablePatch[] = [];
  for (const call of scanLegacyVariableCalls(text)) {
    const { args } = call;
    const rawPath = parseLooseLiteral(args[0] || '');
    if (typeof rawPath === 'string' && rawPath.trim()) {
      let path = dotPathToPointer(rawPath.trim());
      if ((call.op === 'remove' || call.op === 'delete') && args[1]) {
        const child = parseLooseLiteral(args[1]);
        if (typeof child === 'string' || typeof child === 'number') path += `/${String(child).replace(/~/g, '~0').replace(/\//g, '~1')}`;
      }
      // MagVarUpdate beta 的格式是 _.set(path, oldValue, newValue)；普通两参卡则是
      // _.set(path, value)。三参时必须取第三参，并在结算时保留旧数组里的变量说明。
      if (call.op === 'set') patches.push({ op: 'legacy-set', path, value: parseLooseLiteral(args.length >= 3 ? args[2] : (args[1] || 'null')) });
      else if (call.op === 'add') patches.push({ op: 'delta', path, value: Number(parseLooseLiteral(args[1] || '0')) || 0 });
      else if (call.op === 'insert') {
        const hasIndex = args.length >= 3;
        const child = hasIndex ? parseLooseLiteral(args[1]) : '-';
        const target = `${path}/${String(child).replace(/~/g, '~0').replace(/\//g, '~1')}`;
        patches.push({ op: 'insert', path: target, value: parseLooseLiteral(hasIndex ? args[2] : (args[1] || 'null')) });
      } else if (call.op === 'move') {
        const to = parseLooseLiteral(args[1] || '');
        if (typeof to === 'string' && to.trim()) patches.push({ op: 'move', from: path, path: dotPathToPointer(to.trim()) });
      } else patches.push({ op: 'remove', path });
    }
  }
  return patches;
}

/** 旧 MVU 卡会把 _.set/_.add 直接写进回复：变量入账后删掉这些控制语句，剧情正文保留。 */
export function stripLegacyGameAssistantVariableCalls(text: string): string {
  const calls = scanLegacyVariableCalls(String(text || ''));
  if (!calls.length) return text;
  let out = '', cursor = 0;
  for (const call of calls) {
    out += text.slice(cursor, call.start);
    cursor = call.end;
    while (cursor < text.length && /[; \t]/.test(text[cursor])) cursor++;
    // MVU 推荐格式在命令后用 // 写更新原因；命令隐藏时原因也是控制载荷，
    // 不能单独残留成一行正文。
    if (text.slice(cursor, cursor + 2) === '//') {
      const newline = text.indexOf('\n', cursor + 2);
      cursor = newline < 0 ? text.length : newline;
    }
  }
  return `${out}${text.slice(cursor)}`.replace(/^[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

export function extractGameAssistantPatches(text: string): GameVariablePatch[] {
  const source = String(text || '');
  const blocks = [...source.matchAll(/<UpdateVariable\b[^>]*>([\s\S]*?)<\/UpdateVariable>/gi)].map((match) => match[1]);
  const payloads: string[] = [
    ...source.matchAll(/<JSONPatch\b[^>]*>([\s\S]*?)<\/JSONPatch>/gi),
  ].map((match) => match[1]);
  for (const block of blocks) {
    const tagged = [...block.matchAll(/<JSONPatch\b[^>]*>([\s\S]*?)<\/JSONPatch>/gi)].map((match) => match[1]);
    if (tagged.length) payloads.push(...tagged);
    else payloads.push(block);
  }
  for (const fence of scanMarkdownCodeFences(source)) {
    if (!isGameAssistantStateFenceCandidate(fence)) continue;
    if (!fence.language || /^(?:jsonc?|ya?ml)$/i.test(fence.language)) payloads.push(fence.body);
  }
  const patches: GameVariablePatch[] = [];
  for (const payload of payloads) {
    const clean = payload.trim().replace(/^```(?:jsonc?|ya?ml)?\s*/i, '').replace(/\s*```$/, '');
    if (!clean || clean.length > MAX_VARIABLE_CHARS) continue;
    const candidates = [clean, ...[...clean.matchAll(/(\[\s*\{[\s\S]*?\}\s*\])/g)].map((match) => match[1])];
    for (const candidate of candidates) {
      let parsed: unknown;
      try { parsed = JSON.parse(candidate); }
      catch { try { parsed = parseYaml(candidate, { maxAliasCount: 20 }); } catch { continue; } }
      const rows = Array.isArray(parsed) ? parsed : (isRecord(parsed) && Array.isArray(parsed.patch) ? parsed.patch : []);
      for (const row of rows) {
        if (!isRecord(row) || typeof row.op !== 'string') continue;
        const path = typeof row.path === 'string' ? row.path : (typeof row.to === 'string' ? row.to : '');
        if (path) patches.push({ ...row, path } as GameVariablePatch);
      }
      if (rows.length) break;
    }
  }
  const legacy = extractLegacyVariablePatches(source);
  const seen = new Set<string>();
  return [...patches, ...legacy].filter((patch) => {
    const key = `${patch.op}|${patch.path}|${JSON.stringify(patch.value)}|${patch.from || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const GAME_STATUS_PLACEHOLDER_RE = /<StatusPlaceHolderImpl\s*\/?>/gi;

export function stripGameAssistantStatusPlaceholders(text: string): string {
  return String(text || '').replace(GAME_STATUS_PLACEHOLDER_RE, '').replace(/^[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** 最新状态栏固定先于本轮正文；历史里旧版追加在末尾的占位符也能显示层自愈。 */
export function placeGameAssistantStatusPlaceholderFirst(text: string): string {
  const source = String(text || '');
  if (!GAME_STATUS_PLACEHOLDER_RE.test(source)) return source;
  GAME_STATUS_PLACEHOLDER_RE.lastIndex = 0;
  const body = stripGameAssistantStatusPlaceholders(source);
  return body ? `<StatusPlaceHolderImpl/>\n\n${body}` : '<StatusPlaceHolderImpl/>';
}

const GAME_HISTORY_SECTION_MARKER_RE = /(?:`{1,3}[ \t]*)?(?:[#>*_-]{1,4}[ \t]*)?(?:【|\[|〔|（)\s*(?:(?:(?:第\s*[零〇一二三四五六七八九十百千万\d]+\s*层|上一层|前一层|当前层|最新层)\s*(?:的)?(?:历史)?(?:正文|原文|剧情)(?:保留)?)|(?:历史(?:正文|原文|剧情)\s*(?:[·:：-]\s*)?(?:第\s*[零〇一二三四五六七八九十百千万\d]+\s*层|上一层|前一层|当前层|最新层))|(?:(?:当前|本轮|最新)(?:的)?(?:最新)?(?:历史)?(?:正文|原文|剧情)))\s*(?:】|\]|〕|）)(?:[ \t]*[#>*_-]{1,4})?/gmi;

/**
 * 一些酒馆卡会把任意多层旧正文和本轮正文一起复述。
 * 显示层只保留最后（最新）一节；只有一个控制标题时仅去标题，兼容把标题当开场前缀的旧卡。
 */
export function stripGameAssistantHistoryCarryMarker(text: string): string {
  const source = String(text || '');
  GAME_HISTORY_SECTION_MARKER_RE.lastIndex = 0;
  const markers = [...source.matchAll(GAME_HISTORY_SECTION_MARKER_RE)];
  const latest = markers.length > 1 ? source.slice((markers.at(-1)?.index || 0) + (markers.at(-1)?.[0].length || 0)) : source;
  const selected = latest.trim() ? latest : source;
  GAME_HISTORY_SECTION_MARKER_RE.lastIndex = 0;
  return selected
    .replace(GAME_HISTORY_SECTION_MARKER_RE, '')
    .replace(/^[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitLongGameNarrativeLine(line: string): string[] {
  if (line.length <= 72) return [line];
  let sentences = line.match(/[^。！？!?…；;]+(?:[。！？!?…；;]+[”’"』】）)]*)?|[^。！？!?…；;]+$/g)
    ?.map((part) => part.trim()).filter(Boolean) || [line];
  // 极少数模型整段只用逗号；仍按完整分句成组，不做生硬的定长截断。
  if (sentences.length < 2) {
    sentences = line.match(/[^，,]+(?:[，,]+[”’"』】）)]*)?|[^，,]+$/g)
      ?.map((part) => part.trim()).filter(Boolean) || [line];
  }
  if (sentences.length < 2) return [line];
  const paragraphs: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && current.length + sentence.length > 72) {
      paragraphs.push(current);
      current = sentence;
    } else current += sentence;
    if (current.length >= 44 && /[。！？!?…；;][”’"』】）)]*$/.test(current)) {
      paragraphs.push(current);
      current = '';
    }
  }
  if (current) paragraphs.push(current);
  return paragraphs.length ? paragraphs : [line];
}

/**
 * 游戏卡正文走的是 HTML/脚本兼容渲染，不经过普通 Markdown 组件。这里仅处理已经
 * 从 HTML 卡片分离出来的纯剧情文字：清掉会原样露出的 Markdown 装饰，并把模型偶尔
 * 挤成一行的长正文按完整句组成自然段。变量协议和卡内 HTML 不会进入此函数。
 */
export function formatGameAssistantNarrativeDisplay(text: string): string {
  let out = stripGameAssistantHistoryCarryMarker(String(text || '')).replace(/\r\n?/g, '\n');
  // 一〇二七批复审：代码围栏/行内代码先收进占位符，伪标签与装饰剥离一律不碰代码内容。
  const protectedCode: string[] = [];
  out = out
    .replace(/`{3,}[a-zA-Z]*[ \t]*\n?([\s\S]*?)`{3,}/g, (_whole, body: string) => `\0${protectedCode.push(body) - 1}\0`)
    .replace(/`{3,}[a-zA-Z]*[ \t]*\n?([\s\S]*)$/g, (_whole, body: string) => `\0${protectedCode.push(body ?? '') - 1}\0`)
    .replace(/`[^`\n]+`/g, (m) => `\0${protectedCode.push(m) - 1}\0`);
  out = out
    .replace(/^[ \t]*`{3,}/gm, '')
    .replace(/`{3,}[ \t]*$/gm, '')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]{0,3}>[ \t]?/gm, '')
    .replace(/^[ \t]*(?:\*{3,}|-{3,}|_{3,})[ \t]*$/gm, '')
    .replace(/\*\*\*([^*\n]+?)\*\*\*/g, '$1')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/___([^_\n]+?)___/g, '$1')
    .replace(/__([^_\n]+?)__/g, '$1')
    .replace(/(^|[\s“‘（【])\*([^*\n]+?)\*(?=$|[\s，。！？、；：”’）】])/gm, '$1$2')
    .replace(/\\([*_#>])/g, '$1')
    // 游戏卡正文不把 Markdown 交给普通 Markdown 组件；任何残余星号都会原样露出。
    .replace(/[*＊]/g, '')
    // 一〇二七批·酒馆伪标签兼容（复审版）：只剥「成对包裹」或「独占一行」的伪标签——
    // a<b and c>d 这类正文比较符不吃；成对的去标留文、独占行连行收掉（空行由下方收拢）；
    // <hr> 落分隔线、<br> 落换行；think/thinking 留给既有折叠逻辑。
    .replace(/<hr\s*\/?>/gi, '\n\n———\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:content)\s*>/gi, '')
    .replace(/<([a-zA-Z][\w.-]+)(?:\s[^<>]*)?>([^<]*)<\/\1\s*>/g,
      (whole, name: string, inner: string) => /^(?:think|thinking|content|hr|br)$/i.test(name) ? whole : inner)
    .replace(/<([a-zA-Z][\w.-]+)(?:\s[^<>]*)?>([^<]*)<\/\1\s*>/g,
      (whole, name: string, inner: string) => /^(?:think|thinking|content|hr|br)$/i.test(name) ? whole : inner)
    .replace(/^[ \t]*<\/?(?!think\b|thinking\b|content\b|hr\b|br\b)[a-zA-Z][\w.-]+(?:\s[^<>]*)?\/?\s*>[ \t]*$/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  out = out.replace(/\0(\d+)\0/g, (whole, idx: string) => protectedCode[Number(idx)] ?? whole);
  if (!out) return '';
  const paragraphs = out.split(/\n+/).map((line) => line.trim()).filter(Boolean)
    .flatMap(splitLongGameNarrativeLine);
  return paragraphs.join('\n\n');
}

/** 卡的 MVU helper 原本会在每条剧情后放一个占位符；本地兼容层触发卡内状态栏正则并将它置于正文之前。 */
export function appendGameAssistantStatusPlaceholder(role: Role | undefined, text: string, scripts: RegexScript[]): string {
  if (!role?.gameAssistant?.enabled || !role.gameAssistant.variables || !text.trim()) return text;
  if (/<StatusPlaceHolderImpl\s*\/?>/i.test(text)) return placeGameAssistantStatusPlaceholderFirst(text);
  if (/<(?:launch_config|resume_mode)\b/i.test(text)) return text;
  const hasRenderer = scripts.some((group) => (group.entries || []).some((entry) => (
    !entry.disabled && !entry.promptOnly && entry.placement?.includes(2) && /StatusPlaceHolderImpl/i.test(entry.findRegex)
  )));
  return hasRenderer ? `<StatusPlaceHolderImpl/>\n\n${text.trimStart()}` : text;
}

/** 在出站正则抹掉 UpdateVariable 之前记账；按角色隔离，失败不改正文也不阻断回复落地。 */
export function applyGameAssistantResponseVariables(role: Role | undefined, rawResponse: string, worldbooks: Worldbook[] = []): number {
  if (!role?.gameAssistant?.enabled || !role.gameAssistant.variables) return 0;
  const patches = extractGameAssistantPatches(rawResponse);
  const initial = collectGameAssistantInitialVariables(role, worldbooks);
  const current = readGameAssistantVariables(role.id, initial);
  const snapshots = extractGameAssistantStateSnapshots(rawResponse, current);
  if (!patches.length && !snapshots.length) {
    // 某些卡/模型没有按 MVU 协议返回更新，却会明确输出“姓名：…”等档案行。
    // 仅在明确的档案读取段匹配 stat_data 已存在叶子，避免把正文里的 NPC 资料误写给宿主。
    if (!/(?:正在读取|读取完毕|载入|宿主|角色|玩家|主角)[^\n]{0,12}档案|档案[^\n]{0,12}(?:正在读取|读取完毕|载入)/i.test(rawResponse)) return 0;
    const fallback = mergeGameAssistantProfileVariables(current, rawResponse);
    return fallback.updatedPaths.length && writeGameAssistantVariables(role.id, fallback.variables) ? fallback.updatedPaths.length : 0;
  }
  let next = patches.length ? applyGameAssistantJsonPatch(current, patches) : current;
  for (const snapshot of snapshots) next = deepMergeGameVariables(next, snapshot);
  return writeGameAssistantVariables(role.id, next) ? patches.length + snapshots.length : 0;
}

export interface GameAssistantWorldbookWrite {
  file: string;
  uid: number;
  entryContent: string;
}

export interface GameAssistantTriggerAction {
  writes: GameAssistantWorldbookWrite[];
  prompt: string;
}

/**
 * 游戏卡兼容的最小命令面。允许零到多条世界书正文更新、可选 echo、一次 send 和
 * 最后的 trigger；不执行删除聊天、切换角色等其它 SillyTavern 斜杠命令。
 */
export function parseGameAssistantTriggerCommand(command: string): GameAssistantTriggerAction {
  const source = String(command || '');
  if (!source || source.length > 64_000) throw new Error('启动指令为空或过长');
  const parts: string[] = [];
  let start = 0, quote = '', escaped = false;
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
    } else if ((ch === '"' || ch === "'") && (index === 0 || /[\s=]/.test(source[index - 1]))) quote = ch;
    else if (ch === '|') { parts.push(source.slice(start, index).trim()); start = index + 1; }
  }
  if (quote) throw new Error('启动指令中的引号没有完整结束');
  parts.push(source.slice(start).trim());
  if (!/^\/trigger\s*$/i.test(parts.at(-1) || '')) throw new Error('这张卡的发送流程尚未兼容');

  const decodeToken = (raw: string): string => {
    const token = raw.trim();
    if (token.startsWith('"')) {
      try { return JSON.parse(token); } catch { throw new Error('角色档案无法读取'); }
    }
    if (token.startsWith("'") && token.endsWith("'")) return token.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    return token;
  };
  const writes: GameAssistantWorldbookWrite[] = [];
  let prompt = '';
  for (const part of parts.slice(0, -1)) {
    if (/^\/echo(?:\s|$)/i.test(part)) continue;
    const send = /^\/send\s+([\s\S]+)$/i.exec(part);
    if (send) {
      if (prompt) throw new Error('启动流程只能发送一次');
      prompt = send[1].trim();
      continue;
    }
    const head = /^\/setentryfield\s+file=("(?:\\.|[^"])*"|'(?:\\.|[^'])*'|[^\s|]{1,160})\s+uid=(\d{1,6})\s+field=content\s+/i.exec(part);
    if (!head) throw new Error('这张卡使用了尚未兼容的启动指令');
    const file = decodeToken(head[1]).trim();
    const entryContent = decodeToken(part.slice(head[0].length));
    const uid = Number(head[2]);
    if (!file || file.length > 160 || typeof entryContent !== 'string' || entryContent.length > 24_000 || !Number.isSafeInteger(uid)) {
      throw new Error('角色档案内容不正确');
    }
    writes.push({ file, uid, entryContent });
  }
  if (!prompt || prompt.length > 32_000) throw new Error('开局提示为空或过长');
  return { writes, prompt };
}

/** 只在当前角色已绑定的世界书中寻找目标；旧数据没有 UID 时兼容原始数组序号。 */
export function findGameAssistantWorldbookTarget(role: Role, worldbooks: Worldbook[], action: GameAssistantWorldbookWrite): { book: Worldbook; entryIndex: number } | null {
  const bound = new Set(role.worldbookIds || []);
  const file = action.file.trim().toLocaleLowerCase();
  const roleName = role.name.trim().toLocaleLowerCase();
  const candidates = worldbooks.filter((book) => {
    if (!bound.has(book.id)) return false;
    const name = book.name.trim().toLocaleLowerCase();
    return name === file || name.startsWith(`${file} ·`) || (roleName === file && name.includes('卡内世界书'));
  });
  for (const book of candidates) {
    const exact = book.entries.findIndex((entry) => entry.uid === action.uid);
    if (exact >= 0) return { book, entryIndex: exact };
    if (book.entries[action.uid] && book.entries[action.uid].uid == null) return { book, entryIndex: action.uid };
  }
  return null;
}
