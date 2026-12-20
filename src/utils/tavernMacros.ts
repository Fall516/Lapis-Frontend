// SillyTavern 通用宏求值器：tavern.ts（预设/世界书）与 tavernCard.ts（游戏卡）共用。
// 口径按官方文档 docs.sillytavern.app/usage/core-concepts/macros/：
// · 大小写不敏感；参数支持 `::` 多参、`:` 旧式单参、空格单参；宏可嵌套（内层先求值）。
// · 未识别的宏原样保留，绝不吞掉用户文本；变量缺失返回空串。
//
// 缓存红线（AGENTS.md 第9/10条）：scope:'stable' 用于稳定前缀（人设/常驻世界书/预设稳定段）——
// 同一份输入必须产出同一份字节：
// · {{pick}}/{{random}}/{{roll}} 用「seedKey+宏在文本中的位置」定种子（酒馆 pick 本就按聊天固定）；
// · {{time}}/{{date}} 等时钟族只按调用方给的 now 快照取值，不给快照则留字面量（绝不按墙钟漂移）；
// · 变量写宏只改内存副本、不落盘；变量读宏取的是传入 store 的确定性快照。
// scope:'dynamic' 用于每轮动态尾/显示层——时钟取真实时刻、random/roll 真随机、变量写宏可持久化。
/**
 * 宏展开上下文。所有字段可选——缺的语义按作用域处理：
 * stable 层缺上下文→该宏留字面量；dynamic 层缺上下文→按酒馆空值口径（空串）。
 */
export interface TavernMacroContext {
  // 参与者与卡面字段（稳定量：改名/改卡才变）
  user?: string;
  char?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  personaDesc?: string;        // {{persona}}：用户人设描述
  mesExamples?: string;
  systemPrompt?: string;       // {{system}}/{{systemPrompt}}：当前生效主提示
  original?: string;           // {{original}}：被卡覆盖前的全局原文（post_history/system_prompt 用）
  charFirstMessage?: string;
  group?: string;              // 群成员名单（缺省=char）
  groupNotMuted?: string;
  notChar?: string;            // 除当前说话者外的参与者（缺省=user）
  charIfNotGroup?: string;
  // 逐轮易变量（只该在 dynamic 层出现；stable 层给了也按确定性快照取）
  input?: string;
  lastMessage?: string;
  lastUserMessage?: string;
  lastCharMessage?: string;
  lastMessageId?: number;
  idleDurationMs?: number;     // 距上条用户消息的毫秒差，调用方算好传入
  now?: number | Date;         // 时钟族快照时刻：stable 层必须传入才有意义
  // 随机源与种子
  rand?: () => number;         // dynamic 层随机源（可注入测试）
  seedKey?: string;            // pick/稳定层随机族的确定性种子（通常=会话键）
  // 变量（stat_data 口径的对象根；写宏原地改副本，仅 dynamic 持久化）
  vars?: Record<string, unknown>;
  globalVars?: Record<string, unknown>;
  persistVars?: (next: Record<string, unknown>) => void;
  persistGlobalVars?: (next: Record<string, unknown>) => void;
}

export type TavernMacroScope = 'stable' | 'dynamic';

export interface TavernMacroExpandOptions {
  scope?: TavernMacroScope;
}

interface MacroSpan { start: number; end: number; inner: string }

const MAX_EXPANSIONS = 400; // 宏展开为字符串再扫描，嵌套/自引用靠上限兜底，绝不死循环
// 一〇二七加固批·哨兵口径：可打印前缀 + 每次展开一个随机 nonce，恢复正则在调用点现编。
// 源文件不再含裸 NUL（旧 \x00 哨兵让 git 把整份源码当二进制）；nonce 每次展开都变，
// 卡文本里出现同形哨兵字面也不会被误回收——旧定值哨兵的真卡碰撞风险归零。
const SENTINEL_PREFIX = 'PGY_MACRO_';

// ── 确定性随机（稳定层快照口径）：djb2 散列 + mulberry32 ──
function hashSeed(text: string): number {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return h >>> 0;
}
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// 变量路径：与游戏助手沙箱 statePath 同口径——stat_data/display_data 等外壳前缀剥掉，余下按 . 分段。
function varPathSegments(path: string): string[] {
  const parts = String(path || '').trim().split(/[./\\>›→]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length && /^(?:stat_data|display_data|variables|local|message|chat|global|scope)$/i.test(parts[0])) parts.shift();
  return parts;
}
function getVarAt(root: Record<string, unknown>, path: string): unknown {
  let cur: unknown = root;
  for (const key of varPathSegments(path)) {
    if (!isRecord(cur) && !Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[key];
    if (cur === undefined) return undefined;
  }
  return cur;
}
function setVarAt(root: Record<string, unknown>, path: string, value: unknown): void {
  const segs = varPathSegments(path);
  if (!segs.length) return;
  let cur = root;
  for (let i = 0; i < segs.length - 1; i++) {
    if (!isRecord(cur[segs[i]])) cur[segs[i]] = {};
    cur = cur[segs[i]] as Record<string, unknown>;
  }
  cur[segs[segs.length - 1]] = value;
}
function delVarAt(root: Record<string, unknown>, path: string): void {
  const segs = varPathSegments(path);
  if (!segs.length) return;
  let cur: unknown = root;
  for (let i = 0; i < segs.length - 1; i++) {
    cur = isRecord(cur) ? (cur as Record<string, unknown>)[segs[i]] : undefined;
    if (!isRecord(cur)) return;
  }
  delete (cur as Record<string, unknown>)[segs[segs.length - 1]];
}
function varToText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') { try { return JSON.stringify(value); } catch { return ''; } }
  return String(value);
}
function isFalsyVar(value: unknown): boolean {
  if (value === undefined || value === null || value === false) return true;
  const s = String(value).trim().toLowerCase();
  return s === '' || s === '0' || s === 'false' || s === 'off' || s === 'no';
}
// 写宏的值只认字符串原文；数字/布尔按标量还原，方便 incvar/addvar 与比较运算。
function parseVarScalar(raw: string): unknown {
  const v = String(raw);
  if (/^-?\d+(?:\.\d+)?$/.test(v)) return Number(v);
  if (/^(?:true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  if (/^(?:null|~)$/i.test(v)) return null;
  return v;
}

// ── 时钟族格式（en-US，与酒馆输出一致；稳定层由 now 快照供时）──
function fmtTime(now: Date): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
}
function fmtIsoTime(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}
function fmtDate(now: Date): string {
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric' }).format(now);
}
function fmtWeekday(now: Date): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now);
}
function fmtIsoDate(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function fmtUtcTime(nowMs: number, offsetHours: number): string {
  const d = new Date(nowMs + offsetHours * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
// 酒馆 idle_duration：距上一条用户消息的自然时长（两级单位）。
function fmtIdleDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const units: Array<[number, string]> = [[86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']];
  const parts: string[] = [];
  let rest = totalSec;
  for (const [secs, name] of units) {
    if (parts.length >= 2) break;
    const n = Math.floor(rest / secs);
    if (n > 0) { parts.push(`${n} ${name}${n === 1 ? '' : 's'}`); rest -= n * secs; }
  }
  return parts.length ? parts.join(', ') : '0 seconds';
}

function parseDice(expr: string): { count: number; sides: number; mod: number } | null {
  const m = /^\s*(\d*)\s*d\s*(\d+)\s*([+-]\s*\d+)?\s*$/i.exec(expr);
  if (!m) return null;
  const count = Math.min(100, Math.max(1, parseInt(m[1] || '1', 10)));
  const sides = Math.min(1000000, Math.max(1, parseInt(m[2], 10)));
  const mod = m[3] ? parseInt(m[3].replace(/\s+/g, ''), 10) : 0;
  return { count, sides, mod };
}

interface EvalState {
  ctx: TavernMacroContext;
  scope: TavernMacroScope;
  nowMs: number;              // NaN=稳定层未给快照 → 时钟族留字面量
  volatileIndex: number;      // 已处理的随机族宏序号，定种子用
  vars: Record<string, unknown>;        // 工作副本；dynamic+持久回调才落盘
  globalVars: Record<string, unknown>;
  varsTouched: boolean;
  globalTouched: boolean;
}

// 参数切分：优先 `::` 多参；旧式单 `:` 归一为一个参数；再退化为空格单参。
function macroArgs(inner: string, name: string): string[] {
  const rest = inner.slice(inner.indexOf(name) + name.length);
  const t = rest.trimStart();
  if (t.startsWith('::')) return t.slice(2).split('::').map((s) => s.trim());
  if (t.startsWith(':')) return [t.slice(1).trim()];
  if (t) return [t.trim()];
  return [];
}

function seededRand(state: EvalState, name: string, argsRaw: string): number {
  const rand = mulberry32(hashSeed(`${state.ctx.seedKey ?? ''}␟${state.volatileIndex}␟${name}␟${argsRaw}␟${state.scope}`));
  return rand();
}

function expandNameMacros(name: string, inner: string, args: string[], state: EvalState): string | null {
  const { ctx, scope } = state;
  const dynamic = scope === 'dynamic';
  const lower = name.toLowerCase();

  // 时钟族：dynamic 用真实时刻；stable 只用 now 快照（未给→留字面量）。
  const needsNow = ['time', 'isotime', 'date', 'isodate', 'weekday', 'time_utc'].includes(lower) || /^time_utc/i.test(lower);
  if (needsNow) {
    if (!Number.isFinite(state.nowMs)) return null;
    const now = new Date(state.nowMs);
    if (lower === 'time') return fmtTime(now);
    if (lower === 'isotime') return fmtIsoTime(now);
    if (lower === 'date') return fmtDate(now);
    if (lower === 'isodate') return fmtIsoDate(now);
    if (lower === 'weekday') return fmtWeekday(now);
    // {{time_UTC±N}}：名字本体可能带偏移（time_UTC+8）或在参数里。
    const raw = /^time_utc/i.test(lower) ? `${name}${inner.slice(inner.indexOf(name) + name.length)}` : name;
    const m = /utc\s*([+-])\s*(\d{1,2})/i.exec(raw) || /([+-])\s*(\d{1,2})/.exec(args.join(' '));
    if (m) return fmtUtcTime(state.nowMs, (m[1] === '-' ? -1 : 1) * parseInt(m[2], 10));
    return fmtIsoTime(now);
  }

  // 逐轮易变量：dynamic 才有值；stable 未给上下文→留字面量（字节稳定优先）。
  const turnField = (value: string | number | undefined): string | null => {
    if (value !== undefined && value !== null) return String(value);
    return dynamic ? '' : null;
  };
  switch (lower) {
    case 'input': return turnField(ctx.input);
    case 'lastmessage': return turnField(ctx.lastMessage);
    case 'lastusermessage': return turnField(ctx.lastUserMessage);
    case 'lastcharmessage': return turnField(ctx.lastCharMessage);
    case 'lastmessageid': return turnField(ctx.lastMessageId);
    case 'idle_duration':
    case 'idleduration':
      return ctx.idleDurationMs !== undefined ? fmtIdleDuration(ctx.idleDurationMs) : turnField(undefined);
    default: break;
  }

  // 卡面字段：给了字段（含空串）就用；没给→dynamic 空串、stable 留字面量。
  const cardField = (value: string | undefined): string | null => {
    if (value !== undefined) return value;
    return dynamic ? '' : null;
  };
  switch (lower) {
    case 'description': return cardField(ctx.description);
    case 'personality': return cardField(ctx.personality);
    case 'scenario': return cardField(ctx.scenario);
    case 'persona': return cardField(ctx.personaDesc);
    case 'mesexamples':
    case 'mesexamplesraw': return cardField(ctx.mesExamples);
    case 'system':
    case 'systemprompt': return cardField(ctx.systemPrompt);
    case 'original': return cardField(ctx.original);
    case 'charfirstmessage': return cardField(ctx.charFirstMessage);
    case 'group': return cardField(ctx.group ?? ctx.char);
    case 'groupnotmuted': return cardField(ctx.groupNotMuted ?? ctx.group ?? ctx.char);
    case 'notchar': return cardField(ctx.notChar ?? ctx.user);
    case 'charifnotgroup': return cardField(ctx.charIfNotGroup ?? ctx.char);
    default: break;
  }

  // 随机族：pick 按 seedKey+位置定种子（酒馆口径=按聊天固定）；random/roll 在稳定层
  // 同样定种子快照，在动态层用真随机源。
  if (lower === 'pick' || lower === 'random' || lower === 'roll') {
    const seeded = lower === 'pick' || !dynamic;
    const rand = () => seeded
      ? seededRand(state, lower, args.join('::'))
      : (state.ctx.rand ?? Math.random)();
    state.volatileIndex++;
    if (lower === 'roll') {
      const dice = parseDice(args.join(' ') || args[0] || '1d20');
      if (!dice) return null;
      let total = dice.mod;
      for (let i = 0; i < dice.count; i++) total += 1 + Math.floor(rand() * dice.sides);
      return String(total);
    }
    // random/pick：`::` 已切成多参；旧式 `a,b` 或 `a:b` 单参按逗号再切（冒号留给 12:30 这类值）。
    const options = args.length > 1 ? args : args.flatMap((a) => a.split(',')).map((s) => s.trim()).filter((s) => s !== '');
    if (!options.length) return null;
    return options[Math.floor(rand() * options.length)] ?? options[0];
  }

  return null; // 未识别 → 调用方留字面量
}

// 变量宏与 .var/$var 简写：读写 state.vars/state.globalVars 工作副本。
function expandVarMacro(name: string, args: string[], state: EvalState): string | null {
  const lower = name.toLowerCase();
  const global = /global/.test(lower);
  const scope = global ? state.globalVars : state.vars;
  const touched = () => { if (global) state.globalTouched = true; else state.varsTouched = true; };
  switch (lower) {
    case 'getvar':
    case 'var':
    case 'get_chat_variable':
    case 'get_message_variable':
    case 'format_message_variable': {
      const value = getVarAt(scope, args[0] ?? '');
      if (lower === 'get_message_variable' || lower === 'format_message_variable') {
        try { return JSON.stringify(value === undefined ? {} : value); } catch { return '{}'; }
      }
      return varToText(value);
    }
    case 'getglobalvar':
    case 'get_global_variable':
      return varToText(getVarAt(state.globalVars, args[0] ?? ''));
    case 'setvar':
    case 'set_chat_variable':
    case 'set_message_variable': {
      if (!args[0]) return '';
      touched();
      setVarAt(scope, args[0], args.length > 2 ? args.slice(1).join('::') : parseVarScalar(args[1] ?? ''));
      return '';
    }
    case 'setglobalvar':
    case 'set_global_variable': {
      if (!args[0]) return '';
      touched();
      setVarAt(state.globalVars, args[0], args.length > 2 ? args.slice(1).join('::') : parseVarScalar(args[1] ?? ''));
      return '';
    }
    case 'addvar': {
      if (!args[0]) return '';
      touched();
      const cur = getVarAt(scope, args[0]);
      const next = (typeof cur === 'number' && /^-?\d+(?:\.\d+)?$/.test(String(args[1] ?? '')))
        ? cur + Number(args[1])
        : `${varToText(cur)}${args[1] ?? ''}`;
      setVarAt(scope, args[0], next);
      return varToText(next);
    }
    case 'addglobalvar': {
      if (!args[0]) return '';
      touched();
      const cur = getVarAt(state.globalVars, args[0]);
      const next = (typeof cur === 'number' && /^-?\d+(?:\.\d+)?$/.test(String(args[1] ?? '')))
        ? cur + Number(args[1])
        : `${varToText(cur)}${args[1] ?? ''}`;
      setVarAt(state.globalVars, args[0], next);
      return varToText(next);
    }
    case 'incvar':
    case 'decvar': {
      if (!args[0]) return '';
      touched();
      const cur = Number(getVarAt(scope, args[0]) ?? 0);
      const next = (Number.isFinite(cur) ? cur : 0) + (lower === 'incvar' ? 1 : -1);
      setVarAt(scope, args[0], next);
      return String(next);
    }
    case 'incglobalvar':
    case 'decglobalvar': {
      if (!args[0]) return '';
      touched();
      const cur = Number(getVarAt(state.globalVars, args[0]) ?? 0);
      const next = (Number.isFinite(cur) ? cur : 0) + (lower === 'incglobalvar' ? 1 : -1);
      setVarAt(state.globalVars, args[0], next);
      return String(next);
    }
    case 'hasvar':
      return getVarAt(scope, args[0] ?? '') !== undefined ? 'true' : 'false';
    case 'hasglobalvar':
      return getVarAt(state.globalVars, args[0] ?? '') !== undefined ? 'true' : 'false';
    case 'deletevar':
    case 'delvar':
      if (args[0]) { touched(); delVarAt(scope, args[0]); }
      return '';
    case 'deleteglobalvar':
    case 'delglobalvar':
      if (args[0]) { touched(); delVarAt(state.globalVars, args[0]); }
      return '';
    default:
      return null;
  }
}

// {{.name}}/{{$name}} 简写与运算：= ++ -- += -= || ?? ||= ??= == != > >= < <=
function expandShorthand(inner: string, state: EvalState): string | null {
  const m = /^\s*([.$])\s*([A-Za-z][\w-]*)\s*([\s\S]*)$/.exec(inner);
  if (!m) return null;
  const global = m[1] === '$';
  const scope = global ? state.globalVars : state.vars;
  const touched = () => { if (global) state.globalTouched = true; else state.varsTouched = true; };
  const path = m[2];
  let rest = m[3].trim();
  const OPS = ['||=', '??=', '==', '!=', '>=', '<=', '++', '--', '+=', '-=', '||', '??', '=', '>', '<'] as const;
  const op = OPS.find((o) => rest.startsWith(o));
  if (!op) return varToText(getVarAt(scope, path));
  rest = rest.slice(op.length).trim();
  const cur = getVarAt(scope, path);
  switch (op) {
    case '++': case '--': case '+=': case '-=': {
      touched();
      const curNum = Number(cur ?? 0);
      const argNum = Number(rest.replace(/,/g, ''));
      const numeric = Number.isFinite(curNum) && Number.isFinite(argNum);
      const next = numeric
        ? (op === '++' ? curNum + 1 : op === '--' ? curNum - 1 : op === '+=' ? curNum + argNum : curNum - argNum)
        : (op === '+=' ? `${varToText(cur)}${rest}` : curNum);
      setVarAt(scope, path, next);
      return (op === '++' || op === '--') ? String(next) : '';
    }
    case '=': touched(); setVarAt(scope, path, rest); return '';
    case '||': return isFalsyVar(cur) ? rest : varToText(cur);
    case '??': return cur === undefined || cur === null ? rest : varToText(cur);
    case '||=': case '??=': {
      const need = op === '||=' ? isFalsyVar(cur) : cur === undefined || cur === null;
      if (need) { touched(); setVarAt(scope, path, rest); return rest; }
      return varToText(cur);
    }
    case '==': return String(varToText(cur) === rest);
    case '!=': return String(varToText(cur) !== rest);
    case '>': case '>=': case '<': case '<=': {
      const a = Number(cur); const b = Number(rest);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return 'false';
      return String(op === '>' ? a > b : op === '>=' ? a >= b : op === '<' ? a < b : a <= b);
    }
    default: return null;
  }
}

function evalMacro(inner: string, state: EvalState): string | null {
  const raw = inner;
  let trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('//')) return '';      // {{// 注释}}
  if (trimmed.startsWith('/')) return null;     // 未消费的闭合标签原样保留
  if (trimmed.startsWith('#')) trimmed = trimmed.slice(1).trim(); // 已实现 flag：保留空白（对单行宏无效果，剥掉即可）
  // 名字=首个标识符（允许 time_UTC 这类下划线/数字），随后是参数区。
  const head = /^([A-Za-z_][\w]*)/.exec(trimmed);
  if (!head) {
    if (/^[.$]/.test(trimmed)) return expandShorthand(trimmed, state);
    return null;
  }
  const name = head[1];
  const lower = name.toLowerCase();
  const args = macroArgs(trimmed, name);

  // {{user}}/{{char}}/{{bot}}：沿用旧口径——给了非空名才换，缺名留字面量。
  if (lower === 'user') {
    const v = (state.ctx.user || '').trim();
    return v ? v : null;
  }
  if (lower === 'char' || lower === 'bot') {
    const v = (state.ctx.char || '').trim();
    return v ? v : null;
  }
  if (lower === 'newline') {
    const n = Math.min(99, Math.max(1, parseInt(args[0] || '1', 10) || 1));
    return '\n'.repeat(n);
  }
  if (lower === 'space') {
    const n = Math.min(99, Math.max(1, parseInt(args[0] || '1', 10) || 1));
    return ' '.repeat(n);
  }
  if (lower === 'noop' || lower === 'comment') return '';
  if (lower === 'hidden_key') return ''; // V3 {{hidden_key:}}：键仅供世界书递归匹配，展开不进正文（charx 批旧 replace 链语义并入求值器）
  if (lower === 'trim') return ''; // 作用域配对在预处理吃掉；裸 {{trim}} 按空处理
  if (lower === 'banned') return ''; // 词表禁词宏：输出层不产文本
  if (lower === 'reverse') return [...args.join('::')].reverse().join('');

  const byVar = expandVarMacro(lower, args, state);
  if (byVar !== null) return byVar;
  return expandNameMacros(name, trimmed, args, state);
}

// 作用域配对宏在独立预处理吃掉（内层先求值后主循环才能正确配对）。
function prescanScoped(text: string): string {
  return text
    .replace(/\{\{\s*trim\s*\}\}([\s\S]*?)\{\{\s*\/\s*trim\s*\}\}/gi, (_a, body) => String(body).replace(/^[\r\n]+|[\r\n]+$/g, ''))
    .replace(/\{\{\s*(?:noop|comment)\s*\}\}[\s\S]*?\{\{\s*\/\s*(?:noop|comment)\s*\}\}/gi, '')
    .replace(/\{\{\s*\/\s*(?:trim|noop|comment)\s*\}\}/gi, '');
}

/**
 * 展开文本中的酒馆宏。未识别的宏原样保留；变量缺失返回空串。
 * scope 缺省 'dynamic'（显示/动态尾口径）。ctx.vars/globalVars 可变副本原地更新，
 * 仅 scope:'dynamic' 且提供 persistVars/persistGlobalVars 时才回写持久存储。
 */
export function expandTavernMacros(text: string, ctx: TavernMacroContext = {}, opts: TavernMacroExpandOptions = {}): string {
  if (!text) return text;
  const scope: TavernMacroScope = opts.scope ?? 'dynamic';
  const nowMs = ctx.now === undefined
    ? (scope === 'dynamic' ? Date.now() : NaN)
    : (ctx.now instanceof Date ? ctx.now.getTime() : Number(ctx.now));
  const state: EvalState = {
    ctx, scope, nowMs,
    volatileIndex: 0,
    vars: ctx.vars ?? {},
    globalVars: ctx.globalVars ?? {},
    varsTouched: false,
    globalTouched: false,
  };
  let out = prescanScoped(String(text));
  const literals: string[] = [];
  const sentinelNonce = Math.floor(Math.random() * 0x1_0000_0000).toString(36);
  // 尾界 `_`：防止宏后紧跟的原文数字被 (\d+) 贪婪吞进索引（{{未知宏}}2026 → 掉字/串字）。
  const sentinelRe = new RegExp(`${SENTINEL_PREFIX}${sentinelNonce}_(\\d+)_`, 'g');
  let guard = 0;
  while (guard++ < MAX_EXPANSIONS) {
    const span = findInnermost(out);
    if (!span) break;
    let replacement: string | null = null;
    try { replacement = evalMacro(span.inner, state); } catch { replacement = null; }
    if (replacement === null) {
      literals.push(out.slice(span.start, span.end));
      replacement = `${SENTINEL_PREFIX}${sentinelNonce}_${literals.length - 1}_`;
    }
    out = out.slice(0, span.start) + replacement + out.slice(span.end);
  }
  // 嵌套未识别宏时外层字面里还裹着内层哨兵：循环回收直到无哨兵（至多 literals.length+1 趟），
  // 保证输出不含随机 nonce、同输入同输出。
  for (let pass = 0; pass <= literals.length && sentinelRe.test(out); pass++) {
    sentinelRe.lastIndex = 0;
    out = out.replace(sentinelRe, (_a, i) => literals[Number(i)] ?? '');
  }
  sentinelRe.lastIndex = 0;
  // <USER>/<BOT> 旧标签：同旧口径——名字存在才换。
  const user = (ctx.user || '').trim();
  const char = (ctx.char || '').trim();
  if (user) out = out.replace(/<USER>/g, user);
  if (char) out = out.replace(/<BOT>/g, char);
  // 变量写宏持久化：仅动态层回调落盘；稳定层只留内存快照效果。
  if (scope === 'dynamic') {
    if (state.varsTouched && ctx.persistVars) { try { ctx.persistVars(state.vars); } catch { /* ignore */ } }
    if (state.globalTouched && ctx.persistGlobalVars) { try { ctx.persistGlobalVars(state.globalVars); } catch { /* ignore */ } }
  }
  return out;
}

function findInnermost(text: string): MacroSpan | null {
  let open = -1;
  for (let i = 0; i < text.length - 1; i++) {
    const ch = text[i];
    if (ch === '{' && text[i + 1] === '{') { open = i; i++; continue; }
    if (ch === '}' && text[i + 1] === '}' && open >= 0) {
      return { start: open, end: i + 2, inner: text.slice(open + 2, i) };
    }
  }
  return null;
}

// ── 变量存取桥：对接现有游戏助手 stat_data 存储（roleId 作用域 + 全局作用域）──
// 游戏助手变量库在 gameAssistant.ts；这里只做「给上下文挂 store」的薄桥，避免
// 每个调用点重复 localStorage 读写协议。global 作用域单独一把键，与角色互不串。
export const TAVERN_GLOBAL_VARS_KEY = 'game-assistant-vars:$global';

export function readTavernGlobalVars(): Record<string, unknown> {
  try {
    const parsed = JSON.parse((typeof localStorage === 'undefined' ? null : localStorage.getItem(TAVERN_GLOBAL_VARS_KEY)) || '{}');
    return isRecord(parsed) ? parsed : {};
  } catch { return {}; }
}
export function writeTavernGlobalVars(vars: Record<string, unknown>): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(TAVERN_GLOBAL_VARS_KEY, JSON.stringify(vars));
    return true;
  } catch { return false; }
}

/** 拼一组可直接喂 ctx 的变量桥：chat=角色/卡作用域 store，global=全局 store；写只发生在 dynamic 层。 */
export function tavernVarBridge(vars: Record<string, unknown>, persist?: (next: Record<string, unknown>) => void): Pick<TavernMacroContext, 'vars' | 'globalVars' | 'persistVars' | 'persistGlobalVars'> {
  return {
    vars,
    globalVars: readTavernGlobalVars(),
    ...(persist ? { persistVars: persist, persistGlobalVars: (next) => { writeTavernGlobalVars(next); } } : {}),
  };
}

// 供调用方做确定性种子/快照的轻量散列（pick/random 稳定层种子同口径）。
export { hashSeed as tavernMacroHashSeed };
