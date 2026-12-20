// 酒馆(SillyTavern)预设/世界书/正则：引擎 + 导入解析。
// 第一阶段先做正则；世界书/预设解析占位备用。
import type { RegexScript, RegexEntry, Worldbook, WorldbookEntry, Preset, PresetPrompt } from '../stores/appStore';
import { wbTimedActivate, wbTimedPeek } from './worldbookTiming.ts';
import { isGameAssistantWorldbookEntry } from './gameAssistant.ts';
import { expandTavernMacros, type TavernMacroContext } from './tavernMacros.ts';

export type { TavernMacroContext } from './tavernMacros.ts';

// 第五〇九批·酒馆注入预算：AionsHome 值得借的是“稳定资料在前、条件资料按需”，不是每轮整包重发。
// 预算按字符而非 token 做本机零模型裁剪；正文仍完整保存在预设/世界书里，用户可调高预设预算恢复完整注入。
export const PRESET_STABLE_DEFAULT_MAX_CHARS = 6000;
// 一〇二七批：30000→60000。用户实测真实 Tavo 导出预设启用正文约 4.7 万字——chatHistory 锚点之后
// 的「每章字数/小剧场分区」等对话后输出要求被旧封顶整批截掉、从未下发。这些是用户自己启用的内容，
// 不是为省额度可删的东西（预设在稳定前缀里走缓存，逐轮只按读租计）。上限只拦病态膨胀。
export const PRESET_STABLE_ABSOLUTE_MAX_CHARS = 60000;
export const WORLDBOOK_STABLE_MAX_CHARS = 3600;
export const WORLDBOOK_DYNAMIC_MAX_CHARS = 2400;

// 八三三批(VF)：Windows记事本/部分酒馆导出器保存的JSON带UTF-8 BOM(\uFEFF)——JSON.parse见到它直接抛错，
// 明明有效的预设/世界书/正则/卡文件被误报"不是有效的酒馆JSON"。导入侧统一走这里：先剥头部BOM再parse。
export function parseTavernJsonText(text: string): any {
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

function contentKey(content: string): string {
  return content.trim().replace(/\s+/g, ' ');
}

function boundedParts(parts: string[], maxChars: number): { text: string; fullChars: number; omittedParts: number } {
  const clean = parts.map((part) => part.trim()).filter(Boolean);
  const fullChars = clean.join('\n\n').length;
  const picked: string[] = [];
  let omittedParts = 0;
  for (let i = 0; i < clean.length; i++) {
    const part = clean[i];
    const separator = picked.length ? 2 : 0;
    const remaining = Math.max(0, maxChars - picked.join('\n\n').length - separator);
    if (part.length <= remaining) {
      picked.push(part);
      continue;
    }
    // 单个导入段本身就超预算时保留其开头，避免“启用了但实际完全为空”；其它情况按 prompt_order
    // 到达预算即停，不重排后面的低优先级段。只裁模型副本，编辑器中的原文一个字不删。
    if (!picked.length && remaining > 0) picked.push(part.slice(0, remaining).trimEnd());
    omittedParts = clean.length - i;
    break;
  }
  return { text: picked.join('\n\n'), fullChars, omittedParts };
}

// ===== 正则引擎 =====

// 解析 "/pattern/flags" 或纯 pattern → RegExp
function toRegExp(findRegex: string): RegExp | null {
  if (!findRegex) return null;
  const m = findRegex.match(/^\/([\s\S]*)\/([a-z]*)$/i);
  try {
    if (m) return new RegExp(m[1], m[2] || '');
    // 二三四批·审计#6：裸pattern默认加g——酒馆语义是全局替换，以前只换第一处（写/.../形式带自定flags的不受影响）
    return new RegExp(findRegex, 'g');
  } catch { return null; }
}

interface StructuredBracketSchemaPart {
  pattern: string;
  captures: number;
  key: string;
  literal: string;
}

interface BracketToken {
  inner: string;
  start: number;
  end: number;
  key: string;
  field: boolean;
}

const normalizeBracketKey = (value: string): string => value
  .normalize('NFKC')
  .replace(/\s+/g, '')
  .toLocaleLowerCase();

function captureGroupEnd(pattern: string, start: number): number {
  let depth = 0;
  let inClass = false;
  for (let i = start; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '[' && !inClass) { inClass = true; continue; }
    if (ch === ']' && inClass) { inClass = false; continue; }
    if (inClass) continue;
    if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i;
  }
  return -1;
}

function capturingGroups(pattern: string): Array<{ start: number; end: number }> {
  const groups: Array<{ start: number; end: number }> = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '[' && !inClass) { inClass = true; continue; }
    if (ch === ']' && inClass) { inClass = false; continue; }
    if (inClass || ch !== '(') continue;
    // 结构化状态栏通常使用普通捕获组。遇到断言/非捕获/命名组时不冒险改组号。
    if (pattern[i + 1] === '?') continue;
    const end = captureGroupEnd(pattern, i);
    if (end < 0) return [];
    groups.push({ start: i, end });
    i = end;
  }
  return groups;
}

function decodeRegexLiteral(pattern: string): string | null {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      const next = pattern[++i];
      if (next == null) return null;
      if (next === 's') {
        if (/[+*?]/.test(pattern[i + 1] || '')) i++;
        out += ' ';
      } else if (/[bBdDwWpP]/.test(next)) return null;
      else out += next;
      continue;
    }
    if (ch === '^' || ch === '$') continue;
    // 捕获组已被替换；剩下这些元字符说明它不是可安全物化的字面模板。
    if (/[[\]{}|]/.test(ch)) return null;
    out += ch;
  }
  return out;
}

function structuredBracketSchema(findRegex: string): StructuredBracketSchemaPart[] {
  const wrapped = findRegex.match(/^\/([\s\S]*)\/([a-z]*)$/i);
  const pattern = wrapped ? wrapped[1] : findRegex;
  const parts: StructuredBracketSchemaPart[] = [];
  let inClass = false;
  for (let i = 0; i < pattern.length - 1; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      const next = pattern[i + 1];
      if (!inClass && next === '[') {
        const innerStart = i + 2;
        let segmentClass = false;
        let end = -1;
        for (let j = innerStart; j < pattern.length - 1; j++) {
          if (pattern[j] === '\\') {
            if (!segmentClass && pattern[j + 1] === ']') { end = j; break; }
            j++;
            continue;
          }
          if (pattern[j] === '[' && !segmentClass) segmentClass = true;
          else if (pattern[j] === ']' && segmentClass) segmentClass = false;
        }
        if (end < 0) return [];
        const segment = pattern.slice(innerStart, end);
        const groups = capturingGroups(segment);
        const firstCapture = groups[0]?.start ?? segment.length;
        const prefix = decodeRegexLiteral(segment.slice(0, firstCapture));
        const literal = groups.length ? '' : (decodeRegexLiteral(segment) || '');
        if (!prefix || (!groups.length && !literal)) return [];
        const label = (prefix.split(/[:：]/, 1)[0] || prefix).trim();
        parts.push({ pattern: segment, captures: groups.length, key: normalizeBracketKey(label), literal });
        i = end + 1;
        continue;
      }
      i++;
      continue;
    }
    if (ch === '[' && !inClass) inClass = true;
    else if (ch === ']' && inClass) inClass = false;
  }
  return parts;
}

function bracketTokens(text: string): BracketToken[] {
  const out: BracketToken[] = [];
  const re = /(?:\[|［|【)([^\r\n]*?)(?:\]|］|】)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const inner = match[1].trim();
    const colon = inner.search(/[:：]/);
    const label = (colon >= 0 ? inner.slice(0, colon) : inner).trim();
    out.push({
      inner,
      start: match.index,
      end: match.index + match[0].length,
      key: normalizeBracketKey(label),
      field: colon >= 0,
    });
  }
  return out;
}

function looseSegmentPattern(pattern: string): string | null {
  const groups = capturingGroups(pattern);
  if (!groups.length) return null;
  let out = '';
  let cursor = 0;
  for (const group of groups) {
    out += pattern.slice(cursor, group.start) + '(.*?)';
    cursor = group.end + 1;
  }
  out += pattern.slice(cursor);
  // 只放宽卡片生成最常见的全/半角与空白差异；字段边界仍由方括号和标签约束。
  return out
    .replace(/：|(?<!\\):/g, '[:：]')
    .replace(/\\\./g, '[.。]')
    .replace(/\\\//g, '[/／]')
    .replace(/%/g, '[%％]')
    .replace(/\\\(/g, '[(（]')
    .replace(/\\\)/g, '[)）]')
    .replace(/ +/g, '\\s*');
}

function materializeSegment(pattern: string, values: string[]): string | null {
  const groups = capturingGroups(pattern);
  if (groups.length !== values.length) return null;
  let out = '';
  let cursor = 0;
  groups.forEach((group, index) => {
    out += pattern.slice(cursor, group.start) + (values[index] || '暂无');
    cursor = group.end + 1;
  });
  out += pattern.slice(cursor);
  const literal = decodeRegexLiteral(out);
  if (literal == null) return null;
  try {
    return new RegExp(`^(?:${pattern})$`, 'su').test(literal) ? literal : null;
  } catch { return null; }
}

/**
 * 很多酒馆卡把几十个字段写成一条全有或全无的巨大正则。模型只要漏一个可选字段、
 * 调换区块或用了全角标点，原模板便完全不渲染。这里不认识任何业务字段：只读取卡自己
 * findRegex 中的方括号结构，以首尾标记限定作用域，复用卡自己的 replaceString。
 */
function applyStructuredBracketFallback(text: string, findRegex: string, replacement: string): string | null {
  const schema = structuredBracketSchema(findRegex);
  if (schema.length < 6 || schema.filter((part) => part.captures > 0).length < 4) return null;
  const first = schema[0];
  const last = schema[schema.length - 1];
  if (first.captures || last.captures || !first.literal || !last.literal) return null;

  const tokens = bracketTokens(text);
  const startIndex = tokens.findIndex((token) => token.key === normalizeBracketKey(first.literal));
  if (startIndex < 0) return null;
  let endIndex = -1;
  for (let i = startIndex + 1; i < tokens.length; i++) {
    if (tokens[i].key === normalizeBracketKey(last.literal)) { endIndex = i; break; }
  }
  // 流式未闭合时不提前铺开卡片，避免内容边生成边把整页顶来顶去。
  if (endIndex < 0) return null;
  const scoped = tokens.slice(startIndex, endIndex + 1);
  const expectedFields = new Set(schema.filter((part) => part.captures > 0).map((part) => part.key));
  const actualFields = scoped.filter((token) => token.field);
  const matchingFields = new Set(actualFields.filter((token) => expectedFields.has(token.key)).map((token) => token.key));
  if (matchingFields.size < 4 || matchingFields.size / Math.max(1, Math.min(actualFields.length, expectedFields.size)) < 0.6) return null;

  const byKey = new Map<string, BracketToken[]>();
  for (const token of scoped) {
    if (!byKey.has(token.key)) byKey.set(token.key, []);
    byKey.get(token.key)!.push(token);
  }
  const used = new Map<string, number>();
  const canonical: string[] = [];
  for (const part of schema) {
    if (!part.captures) {
      canonical.push(`[${part.literal}]`);
      continue;
    }
    const rows = byKey.get(part.key) || [];
    const rowIndex = used.get(part.key) || 0;
    const actual = rows[rowIndex];
    used.set(part.key, rowIndex + 1);
    let values: string[] = [];
    if (actual) {
      try {
        const exact = new RegExp(`^(?:${part.pattern})$`, 'su').exec(actual.inner);
        if (exact) values = exact.slice(1);
      } catch { /* 交给宽松匹配 */ }
      if (!values.length) {
        const loose = looseSegmentPattern(part.pattern);
        try {
          const matched = loose ? new RegExp(`^(?:${loose})$`, 'su').exec(actual.inner.normalize('NFKC')) : null;
          if (matched) values = matched.slice(1);
        } catch { /* 最后使用字段值兜底 */ }
      }
      if (!values.length && part.captures === 1) {
        const colon = actual.inner.search(/[:：]/);
        values = [colon >= 0 ? actual.inner.slice(colon + 1).trim() : actual.inner.trim()];
      }
    }
    while (values.length < part.captures) values.push('暂无');
    const segment = materializeSegment(part.pattern, values.slice(0, part.captures));
    if (segment == null) return null;
    canonical.push(`[${segment}]`);
  }

  const re = toRegExp(findRegex);
  if (!re) return null;
  const source = canonical.join('\n');
  re.lastIndex = 0;
  if (!re.test(source)) return null;
  re.lastIndex = 0;
  const rendered = source.replace(re, replacement);
  return text.slice(0, scoped[0].start) + rendered + text.slice(scoped[scoped.length - 1].end);
}

/**
 * SillyTavern 的深度从对话末尾反向计数：0=最新一条、1=上一条。
 * 空值/-1 表示不限制；边界包含。把判定抽出来供历史显示层和状态栏探测共用，
 * 避免编辑器明明保留了 minDepth/maxDepth，实际却让每一层历史都重复画状态栏。
 */
export function regexEntryMatchesDepth(entry: Pick<RegexEntry, 'minDepth' | 'maxDepth'>, depth = 0): boolean {
  const current = Number.isFinite(depth) ? Math.max(0, Math.trunc(depth)) : 0;
  const min = typeof entry.minDepth === 'number' && Number.isFinite(entry.minDepth) && entry.minDepth >= 0
    ? Math.trunc(entry.minDepth)
    : null;
  const max = typeof entry.maxDepth === 'number' && Number.isFinite(entry.maxDepth) && entry.maxDepth >= 0
    ? Math.trunc(entry.maxDepth)
    : null;
  return (min == null || current >= min) && (max == null || current <= max);
}

/**
 * 应用一组正则到文本。placement: 1=用户输入 2=AI输出。按顺序逐条 find/replace。
 * scope=酒馆的两阶段语义：
 *   display——渲染层：跳过 promptOnly（只应作用在发出文本上的清洗器不碰展示）；
 *   prompt ——发送层：跳过 markdownOnly（纯美化条目绝不能改写发给模型/入库的文本）。
 * 缺省 scope 沿用旧映射（placement=1→prompt、placement=2→display），老调用语义一字不差；
 * 新调用点显式传 scope：酒馆里 placement=1 的 markdownOnly 条目对用户消息的「显示」同样生效，
 * placement=2 的 promptOnly 条目必须能清到发给模型的历史副本。
 * 一〇二六批·macros：给了宏上下文时 replaceString 里的酒馆宏先按 dynamic 口径展开再替换
 * （酒馆同口径——状态栏替换串里的 {{getvar}} 在发送前是真值）。{{match}} 不在宏词典，
 * 原样穿过求值器，随后照旧换成整体匹配。不传 macros 的旧调用逐字不变。
 */
export function applyRegex(scripts: RegexScript[], text: string, placement: 1 | 2, depth = 0, scope?: 'prompt' | 'display', macros?: TavernMacroContext): string {
  if (!text || !scripts?.length) return text;
  const isDisplay = scope ? scope === 'display' : placement === 2;
  let out = text;
  for (const g of scripts) {
    for (const s of (g.entries || [])) {
      if (s.disabled) continue;
      if (!s.placement?.includes(placement)) continue;
      if (!regexEntryMatchesDepth(s, depth)) continue;
      // SillyTavern 的两个阶段开关必须先于正则执行。否则常见的
      // `promptOnly: true` “不发送/删变量块”规则会把 AI 输出先删掉，
      // 后续 `markdownOnly: true` 的状态栏美化就永远匹配不到。
      // 旧版已导入本地的卡没保存 promptOnly；用 ST 社区通行的条目名前缀兼容一次，
      // 用户不需要删角色后重新导卡。
      const promptOnly = s.promptOnly ?? /^\s*\[(?:不发送|prompt(?: only)?)\]/i.test(s.name || '');
      const markdownOnly = s.markdownOnly ?? /^\s*\[(?:美化|markdown(?: only)?)\]/i.test(s.name || '');
      if (isDisplay && promptOnly) continue;
      if (!isDisplay && markdownOnly) continue;
      const re = toRegExp(s.findRegex);
      if (!re) continue;
      // 二三四批·审计真Bug#1：'$&'在这一步的replace里是"整体匹配"特殊记号=空操作，{{match}}从来没生效过、
      // 字面垃圾直接进输出。'$$&'才能产出字面'$&'，留给下一行的 out.replace 展开成真正的匹配内容。
      const expandedReplace = macros ? expandTavernMacros(s.replaceString || '', macros, { scope: 'dynamic' }) : (s.replaceString || '');
      const replacement = expandedReplace.replace(/\{\{match\}\}/g, '$$&'); // {{match}}宏→整体匹配
      // trimStrings：酒馆语义=从每个捕获组的头尾剥掉列出的字面串（清洗器用，去掉前后噪声）。
      // 只有配置了才走函数 replacer——要拿到逐组值裁剪后再做 $ 记号展开；未配置时走原生串替换，
      // $&/`$1`/`` $` ``/`$'` 语义一字不差。
      const trims = Array.isArray(s.trimStrings) ? s.trimStrings.filter((t) => typeof t === 'string' && t.length) : [];
      try {
        re.lastIndex = 0;
        const matched = re.test(out);
        re.lastIndex = 0;
        if (matched) {
          if (trims.length) {
            out = out.replace(re, (...args: any[]) => {
              const last = args[args.length - 1];
              const hasNamed = typeof last === 'object' && last !== null;
              const nGroups = args.length - (hasNamed ? 4 : 3);
              const groups = args.slice(1, 1 + Math.max(0, nGroups)).map((g: unknown) => {
                let v = String(g ?? '');
                // 按列出串循环剥到稳定：'串A剥完留下串B尾'的情况要继续剥；每轮至少少一个字符，必然收敛。
                let prev: string;
                do {
                  prev = v;
                  for (const t of trims) {
                    while (v.startsWith(t)) v = v.slice(t.length);
                    while (v.endsWith(t)) v = v.slice(0, v.length - t.length);
                  }
                } while (v !== prev);
                return v;
              });
              return expandCaptureReplacement(replacement, String(args[0] ?? ''), groups, Number(args[1 + nGroups]) || 0, String(args[2 + nGroups] ?? ''));
            });
          } else {
            out = out.replace(re, replacement);
          }
        }
        else if (markdownOnly) out = applyStructuredBracketFallback(out, s.findRegex, replacement) ?? out;
      } catch { /* 替换失败跳过 */ }
    }
  }
  return out;
}

/**
 * trimStrings 路径的手工 $ 展开：与原生 String.replace 同一套记号（$$、$&、$`、$'、$n、$nn、
 * $<命名组>），只是捕获组已是裁剪后的值。$nn 超组数时回退 $n+字面第二位（原生同义）。
 */
function expandCaptureReplacement(template: string, matchText: string, groups: string[], offset: number, whole: string): string {
  return template.replace(/\$(\$|&|'|`|<[^>]+>|\d{1,2})/g, (_m, tok: string) => {
    if (tok === '$') return '$';
    if (tok === '&') return matchText;
    if (tok === '`') return whole.slice(0, offset);
    if (tok === "'") return whole.slice(offset + matchText.length);
    if (tok.startsWith('<')) return `$${tok}`; // 命名组不在捕获序号里，记号原样保留
    let n = Number(tok);
    if (tok.length === 2 && n > groups.length) n = Number(tok[0]);
    return n >= 1 && n <= groups.length ? groups[n - 1] : `$${tok}`;
  });
}

/** 取某角色绑定的正则脚本（按 id 顺序）。 */
export function getRoleRegex(regexIds: string[] | undefined, all: RegexScript[]): RegexScript[] {
  if (!regexIds?.length) return [];
  // 二八五批·巡检：先按 id 去重——群聊入站/出站会拼接[成员regexIds + 群regexIds]，同一脚本同时绑在角色和群上时
  // 会出现两次，applyRegex 每条各跑一次→非幂等脚本(如 find X→replace X（旁白）这类追加/包裹)输出被应用两遍翻倍。
  // Set 保留首次出现顺序；单作用域调用本就无重复，行为逐字不变。
  const uniq = [...new Set(regexIds)];
  return uniq.map((id) => all.find((r) => r.id === id)).filter(Boolean) as RegexScript[];
}

// ===== 酒馆宏：全量 SillyTavern 常用宏（utils/tavernMacros.ts） =====

/**
 * 九四〇批(八三一移交V1)：预设/世界书文本里的酒馆宏此前不展开，「{{user}}」字面量直接喂给模型
 * （游戏卡一直有 applyCardMacros，主聊天路没有）。口径与 tavernCard.applyCardMacros 一致：
 * {{user}}/{{char}}/{{bot}} 大小写与内部空格宽容，<USER>/<BOT> 旧标签同收，{{newline}} 换行、
 * {{// 注释}} 剥掉。名字缺失的宏保留字面量不瞎填；不传 macros 的调用（小游戏/漫游/统计面板）逐字不变。
 * 缓存声明：稳定层展开结果只随「用户名/角色名」变——改名才变一次字节，平时字节稳定不伤前缀缓存。
 *
 * 一〇二六批：升级为共享求值器（SillyTavern 常用宏全量：变量/随机/时钟/卡字段/变量简写）。
 * 本函数保留旧签名并固定走 dynamic 口径（显示层/动态尾用）；稳定层调用方请用
 * expandTavernMacros(text, ctx, {scope:'stable'})（见 assembleStableWorldbook/assemblePreset）。
 */
export function applyTavernMacros(text: string, macros?: TavernMacroContext): string {
  if (!text || !macros) return text;
  return expandTavernMacros(text, macros, { scope: 'dynamic' });
}

// ===== 世界书引擎：确定性常驻进稳定层；关键词/概率/@Depth 进动态尾 =====
export interface OrderedWorldbookEntry { entry: WorldbookEntry; content: string; order: number; seq: number }

/**
 * 卡内书补齐批·条目级行选择（外部世界书与游戏卡卡内书共用一份过滤口径）：
 * disabled/空内容/游戏助手控制条目(控制标记与EJS原码永不泄进提示词)/outlet条目(ST语义不自动注入)剔除；
 * 输出按 order 升序、同 order 按书内次序(seq)——主引擎与游戏卡链路的扫描次序同一基准。
 */
export function selectWorldbookRows(entries: WorldbookEntry[] | undefined): OrderedWorldbookEntry[] {
  const rows: OrderedWorldbookEntry[] = [];
  let seq = 0;
  for (const entry of entries || []) {
    const content = entry.content?.trim();
    if (entry.disabled || !content || isGameAssistantWorldbookEntry(entry)) continue;
    if ((entry.position ?? 0) === 7 || (entry.outletName || '').trim()) continue; // ST outlet 不归自动注入管
    rows.push({ entry, content, order: entry.order ?? 100, seq: seq++ });
  }
  return rows.sort((a, b) => a.order - b.order || a.seq - b.seq);
}

function selectedWorldbookEntries(worldbookIds: string[] | undefined, allBooks: Worldbook[]): OrderedWorldbookEntry[] {
  if (!worldbookIds?.length) return [];
  const books = [...new Set(worldbookIds)].map((id) => allBooks.find((b) => b.id === id)).filter(Boolean) as Worldbook[];
  return selectWorldbookRows(books.flatMap((book) => book.entries || []));
}

const REGEX_ESCAPE = /[.*+?^${}()|[\]\\]/g;
/** 一〇二七加固批：卡内 /正则/ 关键词的源长度闸——超 500 字视为不匹配（合理键远短于此）。 */
const WORLDBOOK_KEY_REGEX_MAX_CHARS = 500;

/**
 * 九六一批·触发词匹配器（主引擎与游戏卡链路共用）：
 * - 酒馆默认**不区分大小写**（此前 text.includes 全敏感，英文卡 "Magic" 遇 "magic" 永不触发）；
 *   条目级 caseSensitive:true 恢复敏感。CJK 无大小写天然不受影响。
 * - matchWholeWords 显式 true 时纯ASCII键按词边界匹配（key "art" 不再误中 "start"）；
 *   键含任何非ASCII字符（CJK等无词边界）自动豁免走子串；缺省=现行子串行为逐字不变。
 * 返回闭包按扫描惰性缓存小写文本与词边界正则，逐条目逐键调用零重复折叠。
 */
export function makeWorldbookKeyMatcher(text: string): (key: string, entry: Pick<WorldbookEntry, 'caseSensitive' | 'matchWholeWords'>) => boolean {
  let lower: string | null = null;
  const wordRe = new Map<string, RegExp>();
  const keyRe = new Map<string, RegExp | null>();
  return (key, entry) => {
    if (!key) return false;
    const sensitive = entry.caseSensitive === true;
    // 酒馆 /pattern/flags 键写法：首尾带斜杠的键按正则评估（酒馆助手导出的卡几乎全用这种）。
    // 普通键照旧走子串/整词——不以斜杠起止的键一个字节的行为都不变。
    const wrapped = /^\/([\s\S]+)\/([a-z]*)$/.exec(key);
    if (wrapped) {
      // 一〇二七加固批：正则源超 500 字或编译失败一律视为不匹配——超长相大多半是卡
      // 作者的误贴/恶意 ReDoS 源，字面子串回退会把"/坏源/"当普通词误伤误中。
      if (wrapped[1].length > WORLDBOOK_KEY_REGEX_MAX_CHARS) return false;
      const cacheKey = (sensitive ? 's:' : 'i:') + key;
      if (!keyRe.has(cacheKey)) {
        try { keyRe.set(cacheKey, new RegExp(wrapped[1], wrapped[2] || (sensitive ? '' : 'i'))); }
        catch { keyRe.set(cacheKey, null); } // 编译失败=不匹配（旧的字面子串回退废弃）
      }
      const re = keyRe.get(cacheKey);
      return re ? re.test(text) : false;
    }
    if (entry.matchWholeWords === true && !/[^\x00-\x7F]/.test(key)) {
      const cacheKey = (sensitive ? 's:' : 'i:') + key;
      let re = wordRe.get(cacheKey);
      if (!re) {
        re = new RegExp(`(?:^|[^A-Za-z0-9_])${key.replace(REGEX_ESCAPE, '\\$&')}(?:[^A-Za-z0-9_]|$)`, sensitive ? '' : 'i');
        wordRe.set(cacheKey, re);
      }
      return re.test(text);
    }
    if (sensitive) return text.includes(key);
    if (lower === null) lower = text.toLowerCase();
    return lower.includes(key.toLowerCase());
  };
}

/** 七六一批·二级关键词约束：主键命中后按 selectiveLogic 复核（仅关键词触发路调用）。
 *  导出给卡内世界书扫描共用——卡角色书的 selective/二级键走同一份裁决。 */
export function secondaryKeysOk(entry: WorldbookEntry, matches: (key: string, entry: WorldbookEntry) => boolean): boolean {
  if (!entry.selective) return true;
  const secondaries = (entry.secondaryKeys || []).filter(Boolean);
  if (!secondaries.length) return true;
  const hitCount = secondaries.filter((key) => matches(key, entry)).length;
  switch (entry.selectiveLogic ?? 0) {
    case 1: return hitCount < secondaries.length;   // NOT_ALL：非全部同现
    case 2: return hitCount === 0;                  // NOT_ANY：全都不在（排除词）
    case 3: return hitCount === secondaries.length; // AND_ALL：全部同现
    default: return hitCount > 0;                   // AND_ANY：任一同现
  }
}

/** 稳定层资格谓词（卡内书补齐批导出：游戏卡链路同一口径——概率<100与@Depth的常驻条归动态尾）。 */
export function isStableWorldbookEntry(entry: WorldbookEntry): boolean {
  // 概率常驻会逐轮变化、@Depth 必须靠近当前对话，二者不能放进 system/systemHash。
  return !!entry.constant && (entry.probability ?? 100) >= 100 && entry.position !== 4;
}

export interface StableWorldbookLayers {
  beforeRole: string;
  afterRole: string;
  chars: number;
  fullChars: number;
  entryCount: number;
  omittedEntries: number;
  contentKeys: string[];
}

/**
 * 构建真正的慢变世界书层：只有 100% 常驻且非 @Depth 的条目进入稳定 system。
 * position=0 放角色定义前，position=1 放角色定义后；跨书同文只保留第一次。
 */
export function assembleStableWorldbook(
  worldbookIds: string[] | undefined,
  allBooks: Worldbook[],
  opts?: { maxChars?: number; excludeContentKeys?: Iterable<string>; macros?: TavernMacroContext },
): StableWorldbookLayers {
  const maxChars = Math.max(0, opts?.maxChars ?? WORLDBOOK_STABLE_MAX_CHARS);
  const seen = new Set(opts?.excludeContentKeys || []);
  const candidates: Array<{ content: string; position: 0 | 1; key: string }> = [];
  for (const row of selectedWorldbookEntries(worldbookIds, allBooks)) {
    if (!isStableWorldbookEntry(row.entry)) continue;
    const key = contentKey(row.content);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    candidates.push({ content: row.content, position: row.entry.position === 1 ? 1 : 0, key });
  }
  const bounded = boundedParts(candidates.map((item) => item.content), maxChars);
  // boundedParts 保持顺序并在首个越界处停止；按最终文本反推出真正入选的完整内容键。
  const selected: typeof candidates = [];
  let used = 0;
  for (const item of candidates) {
    const separator = selected.length ? 2 : 0;
    if (used + separator + item.content.length > maxChars) {
      if (!selected.length && maxChars > 0) {
        selected.push({ ...item, content: item.content.slice(0, maxChars).trimEnd() });
        used = selected[0].content.length;
      }
      break;
    }
    selected.push(item);
    used += separator + item.content.length;
  }
  // 宏在预算与去重之后、出口处展开：contentKeys 保持原文口径（跨书/跨层去重、缓存快路径比对都用它），
  // 展开只改真正下发的文本。名字不变→字节不变；用户改名→合法的一次性重建。
  // 一〇二六批：稳定层固定 scope:'stable'——时钟族只吃 ctx.now 快照（调用方传 builtAt），
  // pick/random/roll 按 seedKey+位置定种子，同输入同字节；不传 macros 的旧调用逐字不变。
  const expandStable = (value: string) => (opts?.macros ? expandTavernMacros(value, opts.macros, { scope: 'stable' }) : value);
  const beforeRole = expandStable(selected.filter((item) => item.position === 0).map((item) => item.content).join('\n\n'));
  const afterRole = expandStable(selected.filter((item) => item.position === 1).map((item) => item.content).join('\n\n'));
  return {
    beforeRole,
    afterRole,
    chars: beforeRole.length + afterRole.length + (beforeRole && afterRole ? 2 : 0),
    fullChars: bounded.fullChars,
    entryCount: selected.length,
    omittedEntries: bounded.omittedParts,
    contentKeys: selected.map((item) => item.key),
  };
}

/** 七六〇批·计时上下文：scopeKey=会话键(不带通道后缀)，chatDepth=该会话当前消息总条数。 */
export interface WorldbookTimedScan {
  scopeKey: string;
  chatDepth: number;
}

/**
 * 扫描动态世界书：关键词命中、概率常驻与 @Depth 常驻才进入最后一条用户消息。
 * 100% 常驻的 Char 前/后条目已由 assembleStableWorldbook 进入稳定 system，本轮不再重复。
 *
 * 七六〇批·sticky/cooldown/delay 引擎生效（此前只解析不生效，酒馆卡写好的计时全被无声吞掉）：
 * · delay：会话消息数 < N → 该条目还不许出场（"后期剧情"）；
 * · sticky：激活后接下来N条消息内免关键词免概率继续在场（"进行中的事件"），窗口自首次激活固定，
 *   延续轮不重掷概率也不重开窗口；
 * · cooldown：一次激活后N条消息内不许再次激活（"彩蛋别刷屏"），粘性结束后才起算；
 * · 三者都以消息条数为时钟，按会话记账（utils/worldbookTiming.ts），刷新页面不丢；
 * · 不传 timing 的调用（小游戏/漫游等旧路）三字段不生效，行为与旧版逐字一致；
 * · 稳定层条目在本函数之外，永远不受计时影响（缓存红线：system不许逐轮变化）。
 *
 * 七六一批·二级关键词 selective/secondaryKeys 生效（同样此前只解析不生效）：
 * 主键命中后再按 selectiveLogic 校验二级键——0=任一同现 1=非全部同现 2=全都不在 3=全部同现；
 * 只约束关键词触发路（常驻条目与粘性延续轮无视关键词，二级键同样不管，与酒馆口径一致）；
 * 没填二级键或 selective=false 的条目行为逐字不变。命中更准=不该出场的轮次零注入，天然省token。
 *
 * 九四〇批(八三一移交V1)·macros：下发文本过 applyTavernMacros 展开 {{user}}/{{char}}；
 * 指纹三本账（once 8轮账 / seen 跨层去重 / worldbookTiming 计时账）全部保持**原文**口径——
 * 展开只发生在出口，老账本零迁移零孤儿，不传 macros 的调用逐字不变。
 *
 * 四二三〇批·order/position/depth 精确注入（交接§12酒馆挂起件最后一项收尾）：
 * · 预算竞争=酒馆激活序：常驻/粘性住户先进，其后 order 大者优先（此前 order 小者先到先得=方向反）；
 * · 出块排布=酒馆插入序在单块内的贴末度映射：角色前<角色后<例文前<例文后<AN顶<AN底<@depth，
 *   @depth 深者在前浅者贴末、同位按 order 升序（大 order 更贴末=对回复影响更大）；
 * · 两序解耦后同一触发集的输出仍逐轮确定（比较器只吃条目静态字段+书内序），8轮账/计时账指纹口径不变；
 * · 稳定层（assembleStableWorldbook）字节零触碰——重排它=改 systemHash=全员整包重写（缓存红线）；
 *   @depth 按深度改写历史消息结构仍属缓存刺客（九六〇批判定），本批只在 L4 块内排布文本。
 */
/** 九六二批·互斥组裁决的最小候选面（主引擎与游戏卡链路共用）。 */
export interface InclusionGroupCandidate {
  group?: string;            // 组名，逗号分隔=同属多组（中英文逗号都认）
  groupWeight?: number;      // 加权随机权重，缺省100
  groupOverride?: boolean;   // 酒馆"Prioritize"：跳过随机，order 最高者直取（四二三〇批修向）
  useGroupScoring?: boolean; // 组内任一开启=整组按主键命中数取最高
  stickyActive?: boolean;    // 粘性住户直接赢（主引擎专用，卡链路恒缺省）
  matchScore?: number;       // 主键命中数（评分模式用）
  order?: number;            // 四二三〇批：Prioritize 裁决用（酒馆文档「the one with the highest 'Order'
                             // value will be selected」）；缺省按同序并列=沿用传入次序首位（旧行为）
}

/**
 * 九六二批：世界书 inclusion group 裁决——同组已激活候选**每组只出一人**，其余淘汰。
 * 酒馆语义次序：①粘性住户直接赢 ②开评分=按主键命中数取最高（并列则继续走③④）
 * ③Prioritize（groupOverride）取 order 最高者（四二三〇批修向；无 order 的调用沿旧取首位）
 * ④按 groupWeight 加权随机。
 * 传入数组次序=扫描次序；返回败者下标集合。无组条目永不进池=行为零变化。
 * 早组的败者不再参与晚组竞争；早组的胜者可继续竞争晚组（多组条目口径）。
 */
export function resolveInclusionGroups<T extends InclusionGroupCandidate>(cands: T[], rand: () => number = Math.random): Set<number> {
  const losers = new Set<number>();
  const groups = new Map<string, number[]>();
  cands.forEach((c, i) => {
    for (const g of String(c.group ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean)) {
      const list = groups.get(g);
      if (list) list.push(i); else groups.set(g, [i]);
    }
  });
  for (const members of groups.values()) {
    const alive = members.filter((i) => !losers.has(i));
    if (alive.length <= 1) continue;
    let pool = alive;
    const sticky = pool.filter((i) => cands[i].stickyActive);
    if (sticky.length) {
      for (const i of alive) if (i !== sticky[0]) losers.add(i);
      continue;
    }
    if (pool.some((i) => cands[i].useGroupScoring === true)) {
      const top = Math.max(...pool.map((i) => cands[i].matchScore ?? 0));
      pool = pool.filter((i) => (cands[i].matchScore ?? 0) === top);
      if (pool.length === 1) {
        for (const i of alive) if (i !== pool[0]) losers.add(i);
        continue;
      }
    }
    const prio = pool.filter((i) => cands[i].groupOverride === true);
    if (prio.length) {
      // 四二三〇批：酒馆 Prioritize=「order 最高者当选」（此前取传入序首位=order 最小者，方向反）；
      // 不带 order 的调用（游戏卡链路）全员并列→仍取首位，行为逐字不变。
      let winner = prio[0];
      for (const i of prio) if ((cands[i].order ?? 0) > (cands[winner].order ?? 0)) winner = i;
      for (const i of alive) if (i !== winner) losers.add(i);
      continue;
    }
    const weights = pool.map((i) => Math.max(1, Math.round(cands[i].groupWeight ?? 100)));
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rand() * total;
    let winner = pool[pool.length - 1];
    for (let k = 0; k < pool.length; k++) {
      roll -= weights[k];
      if (roll < 0) { winner = pool[k]; break; }
    }
    for (const i of alive) if (i !== winner) losers.add(i);
  }
  return losers;
}

/** 卡内书补齐批·动态候选行：第一相扫描产物（激活账闭包+互斥组字段），主引擎与游戏卡链路共用。 */
export interface WbScanCandidate extends Pick<InclusionGroupCandidate, 'group' | 'groupWeight' | 'groupOverride' | 'useGroupScoring' | 'matchScore' | 'order'> {
  row: OrderedWorldbookEntry;
  e: WorldbookEntry;
  stickyActive: boolean;
  /** 0=本轮文本直接命中；>0=第N层递归由已激活条目内容带出（酒馆递归扫描同口径）。 */
  recursive: number;
  /** 激活即记账：真发出、被8轮账压住、截断进场都算激活；粘性延续轮不记；组败者与预算停机后的不记。 */
  markTimed: () => void;
}

/** 递归清扫用的缓冲上限：已激活条目内容拼成的扫描文本封顶，防巨型连锁条目把本轮扫描耗时拉爆。
 *  一〇二七加固批：240k → 40k——单条世界书正文一般几千字，40k 足够真卡连锁带出，
 *  又掐住「超大条目×多轮清扫」的耗时上界（关键词条对每轮缓冲全量 test）。 */
export const WORLDBOOK_RECURSION_BUFFER_MAX_CHARS = 40_000;
/** 递归清扫层数缺省上限：5 层封顶（一〇二七加固批从「0=不限层」收敛）。
 *  真卡连锁带出一两层级够；调用方/书级经 opts.recursionMaxSweeps 声明更小的取小，
 *  声明 0 按酒馆「0=不限」语义落到本封顶。每层清扫必须新增激活否则自然终止，仍不存在死循环。 */
export const WORLDBOOK_RECURSION_MAX_SWEEPS = 5;

/**
 * 卡内书补齐批·世界书动态候选收集器（原 scanTriggeredWorldbook 第一相抽公共，游戏卡链路同引擎）：
 * 初扫=延迟/粘性/冷却计时 → 粘性免门禁 → 常驻即触发 → 主键命中+二级键复核 → 概率闸。
 * 其后按酒馆"Recursive scanning"做递归清扫：已激活条目内容拼成新缓冲，未被激活且无
 * excludeRecursion 的关键词条目对缓冲过同一套门禁再激活（含二级键/概率/计时闸）；
 * preventRecursion 的条目其内容不进缓冲；delayUntilRecursion 的条目初扫放行不得、
 * 只在等于或超过其层级的递归清扫中激活（数字=准入层级，布尔true按1算；酒馆"先小层级后大层级"
 * 的静默解锁近似为"第N清扫放行第N层"，简化但保序保向）。概率掷过一次的条目同一轮不重掷。
 */
export function collectWorldbookCandidates(
  rows: OrderedWorldbookEntry[],
  recentText: string,
  opts?: { timing?: WorldbookTimedScan; skipStable?: boolean; recursion?: boolean; recursionMaxSweeps?: number },
): WbScanCandidate[] {
  const timing = opts?.timing;
  const skipStable = opts?.skipStable !== false;
  const recursion = opts?.recursion !== false;
  // 一〇二七加固批：调用方/书级可声明更小的层数上限（取小），声明更大仍按全局 5 层封顶；
  // 声明 0 沿用酒馆「Max Recursion Steps=0=不限」语义，落到全局 5 层封顶，不是禁递归
  // （禁递归另有 opts.recursion=false 与条目级 prevent/exclude）。
  const declaredSweeps = Math.floor(Number(opts?.recursionMaxSweeps) || 0);
  const maxSweeps = declaredSweeps > 0 ? Math.min(WORLDBOOK_RECURSION_MAX_SWEEPS, declaredSweeps) : WORLDBOOK_RECURSION_MAX_SWEEPS;
  const cands: WbScanCandidate[] = [];
  const activated = new Set<number>();
  const probRolled = new Set<number>();
  const gate = (row: OrderedWorldbookEntry, index: number, keyHit: (key: string, entry: WorldbookEntry) => boolean, recLevel: number): WbScanCandidate | null => {
    const e = row.entry;
    if (skipStable && isStableWorldbookEntry(e)) return null;
    const durLevel = e.delayUntilRecursion === true ? 1
      : typeof e.delayUntilRecursion === 'number' && e.delayUntilRecursion > 0 ? Math.floor(e.delayUntilRecursion) : 0;
    if (durLevel > recLevel) return null; // Delay until recursion：初扫不激活，第N递归清扫放行第N层
    if (recLevel > 0 && e.excludeRecursion) return null; // Non-recursable：只能被对话原文直接带出
    if (recLevel > 0 && !e.keys?.length) return null;    // 递归只可能带出关键词条目
    if (recLevel > 0 && probRolled.has(index)) return null;
    const stickyN = Math.max(0, Math.floor(e.sticky ?? 0));
    const cooldownN = Math.max(0, Math.floor(e.cooldown ?? 0));
    const delayN = Math.max(0, Math.floor(e.delay ?? 0));
    const timed = timing && !!timing.scopeKey && (stickyN > 0 || cooldownN > 0 || delayN > 0);
    let stickyActive = false;
    if (timed) {
      if (delayN > 0 && timing!.chatDepth < delayN) return null; // 聊天还没满N条，不许出场
      const st = wbTimedPeek(timing!.scopeKey, row.content, timing!.chatDepth);
      if (st) {
        if (stickyN > 0 && st.s > 0 && timing!.chatDepth <= st.s) stickyActive = true; // 粘性期：免关键词免概率
        else if (st.c > 0 && timing!.chatDepth <= st.c) return null; // 冷却期：关键词命中也不激活
      }
    }
    let triggered = stickyActive || !!e.constant;
    const matchScore = e.keys?.length ? e.keys.filter((key) => keyHit(key, e)).length : 0;
    if (!triggered && matchScore > 0 && secondaryKeysOk(e, keyHit)) triggered = true;
    if (!triggered) return null;
    probRolled.add(index); // 进入概率闸=本轮不再重掷（无论中否）
    if (!stickyActive && e.useProbability !== false && typeof e.probability === 'number' && e.probability < 100 && Math.random() * 100 > e.probability) return null;
    return {
      row, e, stickyActive, recursive: recLevel,
      markTimed: () => {
        if (timed && !stickyActive) wbTimedActivate(timing!.scopeKey, row.content, timing!.chatDepth, stickyN, cooldownN);
      },
      group: e.group, groupWeight: e.groupWeight, groupOverride: e.groupOverride, useGroupScoring: e.useGroupScoring,
      matchScore,
      order: e.order, // 四二三〇批：递给 Prioritize 裁决（order 最高者当选）
    };
  };
  const run = (keyHitFn: (key: string, entry: WorldbookEntry) => boolean, level: number): OrderedWorldbookEntry[] => {
    const added: OrderedWorldbookEntry[] = [];
    rows.forEach((row, index) => {
      if (activated.has(index)) return;
      const cand = gate(row, index, keyHitFn, level);
      if (cand) { activated.add(index); cands.push(cand); added.push(row); }
    });
    return added;
  };
  const keyHit = makeWorldbookKeyMatcher(recentText || ''); // 九六一批：大小写/整词口径统一走匹配器
  let frontier = run(keyHit, 0);
  // ── 递归清扫：酒馆默认开启（全局Recursive Scan）；条目内容可再触发其它条目 ──
  for (let sweep = 1; recursion && frontier.length && sweep <= maxSweeps; sweep++) {
    const buffer = frontier.filter((row) => !row.entry.preventRecursion).map((row) => row.content)
      .join('\n').slice(0, WORLDBOOK_RECURSION_BUFFER_MAX_CHARS);
    if (!buffer) break;
    frontier = run(makeWorldbookKeyMatcher(buffer), sweep);
  }
  return cands;
}

/** @depth(position=4)条目的role：文本动态尾无法携带真实消息角色，user/assistant以"role:"前缀呈现（预设稳定层同口径）。 */
export function wbEntryRolePrefix(e: WorldbookEntry): string {
  if ((e.position ?? 0) !== 4) return '';
  return e.role === 1 ? 'user: ' : e.role === 2 ? 'assistant: ' : '';
}

export function scanTriggeredWorldbook(
  worldbookIds: string[] | undefined,
  allBooks: Worldbook[],
  recentText: string,
  once?: (content: string) => boolean,
  maxChars = WORLDBOOK_DYNAMIC_MAX_CHARS,
  timing?: WorldbookTimedScan,
  macros?: TavernMacroContext,
): string {
  const hits: string[] = [];
  const seen = new Set<string>();
  const rows = selectedWorldbookEntries(worldbookIds, allBooks);
  // 已由稳定system承载的同文不再因另一条关键词/概率副本重复进入动态尾；即使稳定预算裁掉，
  // 也不能靠重复副本绕过总预算。这里只存规范化本机指纹，不记录正文到新存储。
  for (const row of rows) if (isStableWorldbookEntry(row.entry)) seen.add(contentKey(row.content));
  // ── 第一相：门禁+递归清扫（卡内书补齐批抽公共，游戏卡链路走同一收集器） ──
  const cands = collectWorldbookCandidates(rows, recentText, { timing });
  // ── 九六二批·第二相：互斥组裁决（同组只出一人；组胜者被8轮账压住=正文已在历史，不复活败者=酒馆同口径） ──
  // 四二三〇批：候选喂入序保持扫描序（order升序）——组内加权随机的"随机数→花落谁家"映射
  // 与九六二批契约逐字节同款，裁决语义零漂移；预算/排布两序在裁决之后才介入。
  const losers = cands.some((c) => c.group) ? resolveInclusionGroups(cands) : null;
  // ── 四二三〇批·第三相：预算竞争序与出块排布序解耦（交接§12"世界书position/depth精确注入"收尾） ──
  // 预算序=酒馆激活口径「Constant entries will be inserted first. Then entries with larger order numbers.」
  // ——常驻/粘性住户（本轮无条件在场）先享预算，然后 order 大者优先（此前=order 小者先到先得，方向与
  // 酒馆相反：作者标了 order 250 的要紧条反而最先被预算挤掉）。到达预算即停照旧（酒馆同款 break）。
  const byBudget: number[] = [];
  for (let ci = 0; ci < cands.length; ci++) if (!losers || !losers.has(ci)) byBudget.push(ci);
  byBudget.sort((a, b) => {
    const ca = cands[a]; const cb = cands[b];
    // 预算面三层：常驻/粘性住户 → 本轮文本直接命中 → 递归带出。
    // 酒馆文档：「Entries inserted by directly mentioning their keys have higher priority
    // than those that were mentioned in other entries' contents.」
    const tierA = ca.e.constant || ca.stickyActive ? 0 : (ca.recursive > 0 ? 2 : 1);
    const tierB = cb.e.constant || cb.stickyActive ? 0 : (cb.recursive > 0 ? 2 : 1);
    if (tierA !== tierB) return tierA - tierB;
    const orderA = ca.e.order ?? 100; const orderB = cb.e.order ?? 100;
    if (orderA !== orderB) return orderB - orderA; // 预算面：order 大者先进
    return ca.row.seq - cb.row.seq;
  });
  const fired: Array<{ text: string; e: WorldbookEntry; seq: number }> = [];
  let used = 0;
  for (const ci of byBudget) {
    const { row, markTimed, e } = cands[ci];
    const key = contentKey(row.content);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // 一〇二六批：动态尾走 dynamic 口径——时间/随机按本轮真实求值，变量写宏经 persistVars 落盘；
    // 预算/截断/下发按展开后文本量；指纹账仍用原文（once(row.content)），老账本零迁移。
    const outContent = wbEntryRolePrefix(e) + (macros ? expandTavernMacros(row.content, macros, { scope: 'dynamic' }) : row.content);
    const separator = fired.length ? 2 : 0;
    const remaining = Math.max(0, maxChars - used - separator);
    if (outContent.length > remaining) {
      if (!fired.length && remaining > 0) {
        if (!once || once(row.content)) {
          fired.push({ text: outContent.slice(0, remaining).trimEnd(), e, seq: row.seq });
          markTimed(); // 截断进场也算激活，且已吃满预算
          break;
        }
        // 九四〇批(八三一移交V5)：超长首条被8轮账压住（内容仍在会话历史）时本轮零消耗——
        // 此前这里直接 break，一条巨型条目就把后面所有小条目饿死；改为记账后继续扫。
        // 四二三〇批注：「首条」自本批起=预算优先序首位（order 最大者），V5 语义原样保留。
        markTimed();
        continue;
      }
      break;
    }
    if (once && !once(row.content)) { markTimed(); continue; } // 8轮内仍在历史里的同一内容，本轮不重发
    fired.push({ text: outContent, e, seq: row.seq });
    markTimed();
    used += separator + outContent.length;
  }
  // 排布序=酒馆插入口径在 L4 单块内的"贴末度"映射（块生在动态尾=全文最末，块内越靠后越贴近本轮）：
  // 角色前(0) < 角色后(1) < 例文前(5) < 例文后(6) < AN顶(2) < AN底(3) < @depth(4)；
  // @depth 之间深者在前、浅者贴末（酒馆 Depth 0=最贴底），同位同深按 order 升序（order 大者更贴末，
  // 官方文档「Order 100 appears before Order 250」）。九六〇批"不按depth改写历史"的缓存刺客判定
  // 原样有效——这里只排布块内文本，消息结构/稳定层零触碰。
  fired.sort((a, b) => {
    const rankA = placementRank(a.e); const rankB = placementRank(b.e);
    if (rankA !== rankB) return rankA - rankB;
    if ((a.e.position ?? 0) === 4 && (b.e.position ?? 0) === 4) {
      const depthA = a.e.depth ?? 4; const depthB = b.e.depth ?? 4;
      if (depthA !== depthB) return depthB - depthA; // 深者在前，浅者贴末
    }
    const orderA = a.e.order ?? 100; const orderB = b.e.order ?? 100;
    if (orderA !== orderB) return orderA - orderB; // 排布面：order 大者更贴末
    return a.seq - b.seq;
  });
  for (const f of fired) hits.push(f.text);
  return hits.join('\n\n');
}

/** 四二三〇批：position→贴末度班次（0角色前/1角色后/5例文前/6例文后/2AN顶/3AN底/4=@depth 最贴末）。 */
function placementRank(e: WorldbookEntry): number {
  switch (e.position ?? 0) {
    case 0: return 0;
    case 1: return 1;
    case 5: return 2;
    case 6: return 3;
    case 2: return 4;
    case 3: return 5;
    case 4: return 6;
    default: return 1; // 未知位号按"角色后"保守处理，不抢贴末席位
  }
}

/** 旧调用名保留，避免导入工具/小游戏断链；语义已升级为仅返回动态层。 */
export function scanWorldbook(worldbookIds: string[] | undefined, allBooks: Worldbook[], recentText: string, once?: (content: string) => boolean): string {
  return scanTriggeredWorldbook(worldbookIds, allBooks, recentText, once);
}

// ===== 预设引擎：按 prompt_order 把启用的提示词段拼成系统提示文本 =====
/**
 * 拼装预设：按 promptOrder 顺序取出"有内容的"提示词段(跳过 marker 占位锚点——人设/世界书由系统另填)，
 * 拼成一段系统提示文本，加在角色系统提示最前(预设通常是总纲/越狱/风格规则)。
 */
export interface PresetInjectionStats {
  text: string;
  chars: number;
  fullChars: number;
  enabledParts: number;
  omittedParts: number;
  maxChars: number;
}

/** 一〇二七批：chatHistory 锚点后首个正文段前挂的一行固定标题。
 *  酒馆语义里排在 chatHistory 之后的段=放在对话记录之后、每一轮都必须执行的输出要求
 * （字数/格式/小剧场等）。预算放宽后它们真正随稳定层下发，补这行标注让模型不把整段误读成
 *  背景设定；标题计入预算字数。没有 chatHistory 锚点、或锚点后无正文的预设输出逐字节不变。 */
export const PRESET_POST_HISTORY_TITLE = '【以下要求在原预设中位于对话记录之后，是每一轮回复都必须执行的输出要求（含字数、格式、小剧场等）】';

/** 一〇二七批·无状态通道贴末修正的配套指针：对话后段正文仍在稳定 system 里（几万字不能每轮重发），
 *  无状态 API 每轮从零重建、模型读到最后一条 user 时那段已隔太远。预设确有对话后段输出要求时，
 *  在用户原话之后附这一行指向它；不复制正文、不重排稳定层。 */
export const PRESET_POST_HISTORY_REMINDER = '【本轮输出提醒】按系统提示中「以下要求在原预设中位于对话记录之后」那一段的全部条目执行本轮回复（字数、格式、小剧场等）。';

/** 一〇二七批复审：对话后段被真正贴到用户原话之后时用的指针——正文就在上方紧邻处，
 *  不再指「系统提示中」以免误导模型去找前缀。未移位（段仍在 system）时仍用旧 REMINDER。 */
export const PRESET_POST_HISTORY_TAIL_REMINDER = '【本轮输出提醒】按上方紧邻的「以下要求在原预设中位于对话记录之后」那一段的全部条目执行本轮回复（字数、格式、小剧场等）。';

export function getPresetInjectionStats(preset: Preset | undefined): PresetInjectionStats {
  if (!preset) return { text: '', chars: 0, fullChars: 0, enabledParts: 0, omittedParts: 0, maxChars: PRESET_STABLE_DEFAULT_MAX_CHARS };
  const byId = new Map(preset.prompts.map((p) => [p.identifier, p]));
  const order = [...new Set(preset.promptOrder?.length ? preset.promptOrder : preset.prompts.map((p) => p.identifier))];
  const chatHistoryIdx = order.indexOf('chatHistory');
  let postTitlePending = chatHistoryIdx >= 0; // 见到第一个"锚点之后"真正下发的正文段才落标题
  const parts: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < order.length; i++) {
    const p = byId.get(order[i]);
    if (!p || p.marker || !p.content?.trim()) continue;
    // 九六〇批(八三一移交V8)：@depth绝对注入段不再拍扁进稳定层——酒馆语义要求贴近对话末尾，
    // 由 assemblePresetDepthTail 交动态尾承载；user/assistant 例句段保留说话人身份再进稳定层
    // （此前匿名混进 system 叙述，例句对话读起来像系统自言自语）。均为一次性受控字节变更：
    // 只有真用了这两类段的预设才变，之后随内容稳定；纯 system 段预设逐字节零变化。
    if (p.injectionPosition === 1) continue;
    const body = p.content.trim();
    // 去重指纹用正文本身（不带role标签）：同一段正文出现在多个槽位仍只烧一次token（既有契约），
    // 标签只改真正下发的那一份的呈现。
    const key = contentKey(body);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    let emitted = p.role === 'user' || p.role === 'assistant' ? `${p.role}: ${body}` : body;
    if (postTitlePending && i > chatHistoryIdx) {
      emitted = `${PRESET_POST_HISTORY_TITLE}\n${emitted}`;
      postTitlePending = false;
    }
    parts.push(emitted);
  }
  const configured = Number(preset.params?.prompt_max_chars);
  const maxChars = Number.isFinite(configured)
    ? Math.min(PRESET_STABLE_ABSOLUTE_MAX_CHARS, Math.max(1000, Math.round(configured)))
    // 一〇二六批：未显式设预算时不再默砍6000——按"已启用段总字数"给足（60000 封顶），
    // 用户写了多少就注入多少；想截断仍靠显式 prompt_max_chars（原 1000~60000 夹取不变）。
    : Math.min(PRESET_STABLE_ABSOLUTE_MAX_CHARS, parts.join('\n\n').length);
  const bounded = boundedParts(parts, maxChars);
  return {
    text: bounded.text,
    chars: bounded.text.length,
    fullChars: bounded.fullChars,
    enabledParts: parts.length,
    omittedParts: bounded.omittedParts,
    maxChars,
  };
}

export function assemblePreset(preset: Preset | undefined, macros?: TavernMacroContext): string {
  // 九四〇批(八三一移交V1)：宏在预算/去重之后的出口处展开（统计面板 getPresetInjectionStats 保持原文口径）。
  // 一〇二六批：预设进稳定 system，固定 scope:'stable'（确定性快照，详见 tavernMacros.ts 头注）。
  const text = getPresetInjectionStats(preset).text;
  return macros ? expandTavernMacros(text, macros, { scope: 'stable' }) : text;
}

/**
 * 一〇二七批·无状态通道预设对话后段拆分。酒馆语义里 promptOrder 中 chatHistory marker 之后的
 * 条目是"排在聊天历史之后"的消息而非稳定 system；订阅桥接靠 Provider 会话承接旧布局，
 * 自定义 API 每轮从零重建，整段挤在 system 最前=离生成位置最远。这里在整份宏求值之后
 * （assemblePreset 的输出）按对话后段标题行切开：pre 留稳定前缀、post（含标题本体）贴到
 * 用户原话之后；变量 setvar/getvar 顺序不受拆分影响。无标题=该预设无对话后段，post 为空。
 */
export function splitPresetPostHistory(text: string): { pre: string; post: string } {
  const idx = text.indexOf(PRESET_POST_HISTORY_TITLE);
  if (idx < 0) return { pre: text, post: '' };
  return { pre: text.slice(0, idx).replace(/\s+$/, ''), post: text.slice(idx) };
}

/** 预设@depth段的动态尾预算：贴末注入的多为越狱/格式护栏短段，给世界书动态层同量级但独立的口子。 */
export const PRESET_DEPTH_TAIL_MAX_CHARS = 2400;

/**
 * 九六〇批(八三一移交V8)：收集预设里 injection_position=1（酒馆"绝对@depth"）的段。
 * 酒馆语义=这些段要贴近对话末尾（越狱/格式条例靠新近度起效），拍扁进稳定 system 既减弱效果
 * 又混淆语义。缓存安全落法：不重排历史、不动稳定前缀，整块交给调用方挂到末条 user 的动态尾，
 * 过 tailOnce('psd') 8轮账本（缓存文档②铁律）——有状态通道注一次躺历史，8轮内不重发。
 * injection_depth 数值仅导入保真：动态尾天然贴末，不再按 depth 细分插槽（那要改写历史=缓存刺客）。
 * 不含此类段的预设返回空串，调用方零注入零成本。
 */
export function assemblePresetDepthTail(preset: Preset | undefined, macros?: TavernMacroContext, maxChars = PRESET_DEPTH_TAIL_MAX_CHARS): string {
  if (!preset) return '';
  const byId = new Map(preset.prompts.map((p) => [p.identifier, p]));
  const order = [...new Set(preset.promptOrder?.length ? preset.promptOrder : preset.prompts.map((p) => p.identifier))];
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const p = byId.get(id);
    if (!p || p.marker || p.injectionPosition !== 1 || !p.content?.trim()) continue;
    const content = p.content.trim();
    const key = contentKey(content);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    parts.push(content);
  }
  const bounded = boundedParts(parts, maxChars).text;
  // 一〇二六批：@depth 段挂本轮动态尾，dynamic 口径（易变宏逐轮真实求值）。
  return macros ? expandTavernMacros(bounded, macros, { scope: 'dynamic' }) : bounded;
}

export function getWorldbookInjectionStats(worldbookIds: string[] | undefined, allBooks: Worldbook[]) {
  const stable = assembleStableWorldbook(worldbookIds, allBooks);
  const rows = selectedWorldbookEntries(worldbookIds, allBooks);
  const seen = new Set(rows.filter((row) => isStableWorldbookEntry(row.entry)).map((row) => contentKey(row.content)));
  let dynamicEntries = 0;
  let dynamicPotentialChars = 0;
  for (const row of rows) {
    if (isStableWorldbookEntry(row.entry)) continue;
    const key = contentKey(row.content);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    dynamicEntries++;
    dynamicPotentialChars += row.content.length;
  }
  return { stable, dynamicEntries, dynamicPotentialChars };
}

// ===== 导入解析：酒馆 JSON → 内部格式 =====

/** 正则 JSON（单条/数组/已是组）→ 一个正则「组」(无 id)。文件里的每条正则=组里一个条目。 */
export function parseRegexFile(json: any, fallbackName = '正则组'): Omit<RegexScript, 'id'> {
  if (json && Array.isArray(json.entries)) return { name: json.name || fallbackName, entries: json.entries }; // 已是本应用导出的组
  const arr = Array.isArray(json) ? json : [json];
  const entries: RegexEntry[] = arr.filter((r) => r && (r.findRegex !== undefined || r.find_regex !== undefined || r.scriptName || r.script_name)).map((r) => ({
    name: r.scriptName || r.script_name || r.name || '正则',
    findRegex: r.findRegex ?? r.find_regex ?? '',
    replaceString: r.replaceString ?? r.replace_string ?? r.replaceWith ?? '',
    placement: Array.isArray(r.placement ?? r.replace_position) && (r.placement ?? r.replace_position).length ? (r.placement ?? r.replace_position) : [1, 2],
    promptOnly: typeof (r.promptOnly ?? r.prompt_only) === 'boolean' ? (r.promptOnly ?? r.prompt_only) : undefined,
    markdownOnly: typeof (r.markdownOnly ?? r.markdown_only) === 'boolean' ? (r.markdownOnly ?? r.markdown_only) : undefined,
    trimStrings: Array.isArray(r.trimStrings ?? r.trim_strings) ? (r.trimStrings ?? r.trim_strings).map(String) : undefined,
    substituteRegex: typeof (r.substituteRegex ?? r.substitute_regex) === 'boolean' ? (r.substituteRegex ?? r.substitute_regex) : undefined,
    runOnEdit: typeof (r.runOnEdit ?? r.run_on_edit) === 'boolean' ? (r.runOnEdit ?? r.run_on_edit) : undefined,
    minDepth: r.minDepth ?? r.min_depth ?? null,
    maxDepth: r.maxDepth ?? r.max_depth ?? null,
    disabled: !!r.disabled,
  }));
  return { name: json?.name || entries[0]?.name || fallbackName, entries };
}

/**
 * 九四〇批(八三一移交V3)：关键词字段收编字符串形态。老版酒馆/部分导出器把 key 写成
 * "魔法, 巫师" 逗号串，此前 Array.isArray 不认直接丢成 []=条目永不触发。中英文逗号都切。
 * 卡内书补齐批导出：游戏卡卡内书条目同口径收编字符串键。
 */
export function toKeyList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((k) => String(k ?? '').trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,，]/).map((k) => k.trim()).filter(Boolean);
  return [];
}

/** 世界书 JSON（{entries:{…}} 或数组）→ Worldbook（无 id）。 */
export function parseWorldbookFile(json: any, fallbackName = '世界书'): Omit<Worldbook, 'id'> {
  const raw = json?.entries ?? json;
  const list: any[] = Array.isArray(raw) ? raw : Object.values(raw || {});
  const entries: WorldbookEntry[] = list.filter(Boolean).map((e) => ({
    uid: Number.isInteger(Number(e.id ?? e.uid)) && Number(e.id ?? e.uid) >= 0 ? Number(e.id ?? e.uid) : undefined,
    keys: toKeyList(e.key ?? e.keys),
    secondaryKeys: toKeyList(e.keysecondary ?? e.secondary_keys ?? e.secondaryKeys),
    content: e.content || '',
    constant: !!e.constant,
    position: typeof e.position === 'number' ? e.position : 0,
    depth: e.depth ?? undefined,
    order: e.order ?? e.insertion_order ?? 100,
    probability: e.probability ?? 100,
    selective: !!e.selective,
    selectiveLogic: e.selectiveLogic ?? 0, // 七六一批：此前导入即丢弃，NOT_ANY"排除词"卡语义会反转
    disabled: !!(e.disable ?? e.disabled),
    comment: e.comment || '',
    sticky: e.sticky ?? 0,
    cooldown: e.cooldown ?? 0,
    delay: e.delay ?? 0,
    // 九六一批：三个匹配语义字段收编（camel/snake双形态；ST的null=用全局默认→不落值）
    caseSensitive: pickBool(e.caseSensitive ?? e.case_sensitive),
    matchWholeWords: pickBool(e.matchWholeWords ?? e.match_whole_words ?? e.wholeWords),
    useProbability: pickBool(e.useProbability ?? e.use_probability),
    // 九六二批：互斥组四字段收编（此前导入即丢，同组变体全员挤进动态尾）
    group: typeof e.group === 'string' && e.group.trim() ? e.group.trim() : undefined,
    groupWeight: typeof (e.groupWeight ?? e.group_weight) === 'number' ? (e.groupWeight ?? e.group_weight) : undefined,
    groupOverride: pickBool(e.groupOverride ?? e.group_override),
    useGroupScoring: pickBool(e.useGroupScoring ?? e.use_group_scoring),
    // 卡内书补齐批：@depth角色/递归三闸/延迟递归/outlet/条目级scanDepth 同口径收编
    role: pickWbRole(e.role),
    scanDepth: pickWbNum(e.scanDepth ?? e.scan_depth),
    excludeRecursion: pickBool(e.excludeRecursion ?? e.exclude_recursion),
    preventRecursion: pickBool(e.preventRecursion ?? e.prevent_recursion),
    delayUntilRecursion: pickWbDelayUntilRecursion(e.delayUntilRecursion ?? e.delay_until_recursion),
    outletName: typeof (e.outletName ?? e.outlet_name) === 'string' && (e.outletName ?? e.outlet_name).trim() ? (e.outletName ?? e.outlet_name).trim() : undefined,
  }));
  return { name: json?.name || fallbackName, entries };
}

/** 九六一批：只认真布尔（ST 导出里 null=跟随全局默认，不能落成 false）。 */
function pickBool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

/** 卡内书补齐批：只收有限数字（NaN/字符串数字不落值——字符串数字在真实卡里出现过时另行显式转换）。 */
function pickWbNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** 卡内书补齐批：role 归一 0/1/2（数字直通；ST卡JSON也写'user'/'assistant'/'system'字符串）。 */
export function pickWbRole(v: unknown): number | undefined {
  const n = pickWbNum(v);
  if (n != null) return n >= 0 && n <= 2 ? Math.trunc(n) : undefined;
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'user' ? 1 : s === 'assistant' ? 2 : s === 'system' ? 0 : undefined;
}

/** 卡内书补齐批：delayUntilRecursion 布尔或层级数字都收（ST导出 false/true/N）。 */
function pickWbDelayUntilRecursion(v: unknown): boolean | number | undefined {
  if (typeof v === 'boolean') return v || undefined;
  const n = pickWbNum(v);
  return n != null && n > 0 ? Math.floor(n) : undefined;
}

/** 预设 JSON（酒馆 OpenAI preset，或本应用导出的内部格式）→ Preset（无 id）。 */
export function parsePresetFile(json: any, fallbackName = '预设'): Omit<Preset, 'id'> {
  // 本应用导出的内部格式(有 promptOrder)直接读回，保证导出→导入闭环。
  if (json && Array.isArray(json.promptOrder)) {
    return { name: json.name || fallbackName, prompts: json.prompts || [], promptOrder: json.promptOrder, params: json.params || {} };
  }
  const prompts: PresetPrompt[] = Array.isArray(json?.prompts)
    ? json.prompts.map((p: any) => ({
        identifier: p.identifier || '',
        name: p.name || '',
        role: p.role || 'system',
        content: p.content || '',
        marker: !!p.marker,
        // 九六〇批(V8)：@depth注入语义此前导入即丢弃，全部被拍扁进稳定system
        injectionPosition: typeof p.injection_position === 'number' ? p.injection_position : undefined,
        injectionDepth: typeof p.injection_depth === 'number' ? p.injection_depth : undefined,
      }))
    : [];
  // prompt_order：取最后一组(通常是 character 维度)启用的 identifier 序列
  let promptOrder: string[] = [];
  const po = json?.prompt_order;
  if (Array.isArray(po) && po.length) {
    const grp = po[po.length - 1];
    const order = grp?.order || grp;
    if (Array.isArray(order)) promptOrder = order.filter((o: any) => o.enabled !== false).map((o: any) => o.identifier);
  }
  return {
    name: json?.name || fallbackName,
    prompts,
    promptOrder,
    params: {
      temperature: json?.temperature,
      top_p: json?.top_p,
      frequency_penalty: json?.frequency_penalty,
      presence_penalty: json?.presence_penalty,
      max_tokens: json?.openai_max_tokens,
      prompt_max_chars: json?.prompt_max_chars,
    },
  };
}
