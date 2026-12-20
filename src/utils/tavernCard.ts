// 酒馆(SillyTavern)游戏卡：解析 + 归一 + 提示词拼装。纯函数，无 React。
// 游戏卡=一张 PNG 图，角色/游戏数据以 base64 JSON 藏在 PNG 的 tEXt 块里（keyword=chara 是 V2、ccv3 是 V3，公开规范）。
// 卡常自带世界书(character_book)、正则与 Tavern Helper 脚本；脚本只交给角色级游戏助手的隔离沙箱。
import type { WorldbookEntry, RegexEntry, GameAssistantScript } from '../stores/appStore';
import {
  parseRegexFile, resolveInclusionGroups, toKeyList,
  isStableWorldbookEntry, selectWorldbookRows, collectWorldbookCandidates,
  wbEntryRolePrefix, pickWbRole, parseTavernJsonText, PRESET_DEPTH_TAIL_MAX_CHARS,
  PRESET_STABLE_ABSOLUTE_MAX_CHARS,
  type WorldbookTimedScan, type OrderedWorldbookEntry,
} from './tavern.ts';
import { decodeTextBytes, uint8ToBase64, charxIconCandidates, charxBackgroundCandidates, type CharxPackage } from './cardFile.ts';
import { scanMarkdownCodeFences } from './markdownFences.ts';
import { stripGameAssistantHistoryCarryMarker } from './gameAssistant.ts';
import { expandTavernMacros, type TavernMacroContext } from './tavernMacros.ts';

export interface GameCard {
  id: string;
  name: string;
  nickname?: string;           // V3 nickname：{{char}}/<BOT> 宏替换用它；name 仍是卡库展示名
  creator?: string;
  notes?: string;              // creator_notes（老师写给玩家的说明；多语言版已按本机语言挑好）
  cover?: string;              // 压缩后的封面缩略图 dataURL（不存原始大图，省 localStorage）
  firstMes: string;
  alternateGreetings: string[];
  description: string;
  personality: string;
  scenario: string;
  mesExample: string;
  systemPrompt: string;        // 卡自带主提示（有就用它当总纲）
  postHistory: string;         // post_history_instructions：挂在对话历史之后
  bookEntries: WorldbookEntry[];
  regexEntries: RegexEntry[];  // 卡自带正则（多用于把结构化输出渲染成状态栏 HTML）
  hasHelperScripts: boolean;   // 带 tavern_helper JS：导入后由角色级游戏助手隔离执行
  helperScripts: GameAssistantScript[];
  helperVariables: Record<string, unknown>;
  importedAt: number;
  allowNetwork?: boolean; // 一〇二七批·卡联网开关：默认关；开后这张卡的面板可加载外部图片/音乐/卡内写明的接口
}

function pngKeyword(data: Uint8Array, end: number): string {
  let value = '';
  for (let i = 0; i < end; i++) value += String.fromCharCode(data[i]);
  return value;
}

async function inflatePngText(data: Uint8Array): Promise<string | null> {
  try {
    if (typeof DecompressionStream === 'undefined') return null;
    // TS 6 将 subarray 标成 ArrayBufferLike（可能是 SharedArrayBuffer），先拷贝成独立 ArrayBuffer
    // 再交给 Blob；同时避免长期引用整张 PNG 的底层缓冲。
    const owned = new Uint8Array(data.byteLength);
    owned.set(data);
    const stream = new Blob([owned.buffer]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
  } catch { return null; }
}

// ── PNG tEXt/zTXt/iTXt 提取：返回卡 JSON（V3 的 ccv3 优先于 V2 的 chara），不是卡返回 null ──
// zTXt 和压缩 iTXt 要走浏览器异步 deflate；不把大卡数据引入主线 JS 解压库。
export async function extractCardJsonFromPng(buf: ArrayBuffer): Promise<any | null> {
  const b = new Uint8Array(buf);
  if (b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  const dv = new DataView(buf);
  const texts: Record<string, string> = {};
  let off = 8;
  while (off + 12 <= b.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
    if (off + 12 + len > b.length) return null;
    if (type === 'tEXt') {
      const data = b.subarray(off + 8, off + 8 + len);
      const nul = data.indexOf(0);
      if (nul > 0) {
        const kw = pngKeyword(data, nul);
        let tx = '';
        for (let i = nul + 1; i < data.length; i++) tx += String.fromCharCode(data[i]);
        texts[kw] = tx;
      }
    }
    // 部分 Chara Card V3 导出器默认用 zTXt（keyword\0 + 压缩法 + zlib 正文）。
    // 用户这张卡的 ccv3/chara 都是这种，以前会被当成普通图片。
    if (type === 'zTXt') {
      const data = b.subarray(off + 8, off + 8 + len);
      const nul = data.indexOf(0);
      if (nul > 0 && nul + 2 <= data.length) {
        const kw = pngKeyword(data, nul);
        if (!(kw in texts) && data[nul + 1] === 0) {
          const tx = await inflatePngText(data.subarray(nul + 2));
          if (tx != null) texts[kw] = tx;
        }
      }
    }
    // 八三三批(VE)：一批新导出器(risu等V3工具)把卡数据写进 iTXt 而不是 tEXt——只认tEXt时这些卡
    // "明明是卡PNG却提示不是卡"。iTXt布局：keyword\0 压缩旗(1字节) 压缩法(1字节) 语言标签\0 翻译关键词\0 正文(UTF-8)。
    // 未压缩与压缩变体都支持；同关键词仍以先出现的 tEXt/zTXt 为准。
    // 同关键词以tEXt为准(老行为不变)：iTXt只在该关键词还没出现过时填入。
    if (type === 'iTXt') {
      const data = b.subarray(off + 8, off + 8 + len);
      const nul = data.indexOf(0);
      if (nul > 0 && nul + 2 < data.length) {
        const kw = pngKeyword(data, nul);
        const compressed = data[nul + 1] === 1;
        if (compressed && data[nul + 2] !== 0) { off += 12 + len; continue; }
        let p = nul + 3; // 跳过 \0 + 压缩旗 + 压缩法
        while (p < data.length && data[p] !== 0) p++; // 语言标签
        p++;
        while (p < data.length && data[p] !== 0) p++; // 翻译关键词
        p++;
        if (p <= data.length && !(kw in texts)) {
          const tx = compressed ? await inflatePngText(data.subarray(p)) : new TextDecoder().decode(data.subarray(p));
          if (tx != null) texts[kw] = tx;
        }
      }
    }
    if (type === 'IEND') break;
    off += 12 + len;
  }
  const raw = texts['ccv3'] || texts['chara'];
  if (!raw) return null;
  return decodeCardBase64(raw);
}

/**
 * 卡 JSON 的 base64 兜底解码（PNG tEXt/zTXt/iTXt、WebP EXIF UserComment 共用）：
 * 容忍换行/空白包裹、个别导出器误加的 `data:…;base64,` 前缀、解码后 JSON 的 UTF-8/UTF-16 BOM。
 */
export function decodeCardBase64(raw: string): any | null {
  try {
    let s = String(raw || '').trim();
    const prefixed = /^data:[^,]*;base64,/i.exec(s);
    if (prefixed) s = s.slice(prefixed[0].length);
    const bin = atob(s.replace(/\s+/g, ''));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(decodeTextBytes(bytes).replace(/^\uFEFF/, ''));
  } catch { return null; }
}

/**
 * WebP 角色卡（旧 TavernAI 生态遗留格式，不在 CCv3 spec，仅读取兼容）：
 * RIFF 'WEBP' → 'EXIF' chunk → TIFF 目录 → UserComment(0x9286) = base64 卡 JSON。
 */
export function extractCardJsonFromWebp(buf: ArrayBuffer): any | null {
  const b = new Uint8Array(buf);
  if (b.length < 12 || b[0] !== 0x52 || b[1] !== 0x49 || b[2] !== 0x46 || b[3] !== 0x46) return null; // RIFF
  if (b[8] !== 0x57 || b[9] !== 0x45 || b[10] !== 0x42 || b[11] !== 0x50) return null; // WEBP
  let off = 12;
  while (off + 8 <= b.length) {
    const type = String.fromCharCode(b[off], b[off + 1], b[off + 2], b[off + 3]);
    const len = (b[off + 4] | (b[off + 5] << 8) | (b[off + 6] << 16) | (b[off + 7] << 24)) >>> 0;
    const start = off + 8;
    if (start + len > b.length) return null;
    if (type === 'EXIF') {
      const json = cardJsonFromExifTiff(b, start, len);
      if (json) return json;
    }
    off = start + len + (len % 2); // chunk 数据按偶数对齐
  }
  return null;
}

function cardJsonFromExifTiff(b: Uint8Array, start: number, len: number): any | null {
  let t = start;
  const end = start + len;
  // 部分写入器把 JPEG 的 'Exif\0\0' APP1 头也塞了进来，跳过这 6 字节再按 TIFF 读。
  if (t + 6 <= end && b[t] === 0x45 && b[t + 1] === 0x78 && b[t + 2] === 0x69 && b[t + 3] === 0x66 && b[t + 4] === 0 && b[t + 5] === 0) t += 6;
  if (t + 8 > end) return null;
  const le = b[t] === 0x49 && b[t + 1] === 0x49; // 'II' 小端；'MM' 大端
  if (!le && !(b[t] === 0x4d && b[t + 1] === 0x4d)) return null;
  const u16 = (o: number) => le ? b[t + o] | (b[t + o + 1] << 8) : (b[t + o] << 8) | b[t + o + 1];
  const u32 = (o: number) => (le
    ? (b[t + o] | (b[t + o + 1] << 8) | (b[t + o + 2] << 16) | (b[t + o + 3] << 24))
    : ((b[t + o] << 24) | (b[t + o + 1] << 16) | (b[t + o + 2] << 8) | b[t + o + 3])) >>> 0;
  if (u16(2) !== 42) return null;
  const find = (ifd: number, tag: number): { count: number; vo: number } | null => {
    if (ifd <= 0 || t + ifd + 2 > end) return null;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (t + e + 12 > end) return null;
      if (u16(e) === tag) return { count: u32(e + 4), vo: e + 8 };
    }
    return null;
  };
  // 0th IFD → ExifOffset(0x8769) → SubIFD → UserComment(0x9286)；直挂 0th 与 ImageDescription(0x010e) 兜底。
  const ifd0 = u32(4);
  const exifPtr = find(ifd0, 0x8769);
  const subIfd = exifPtr ? u32(exifPtr.vo) : -1;
  const entry = (subIfd > 0 ? find(subIfd, 0x9286) : null) || find(ifd0, 0x9286) || find(ifd0, 0x010e);
  if (!entry || !entry.count) return null;
  const rel = entry.count <= 4 ? entry.vo : u32(entry.vo); // ≤4字节内联在 vo 字段；否则存相对 TIFF 头的偏移
  if (rel < 0 || rel + entry.count > end - t) return null;
  const data = b.subarray(t + rel, t + rel + entry.count);
  const head = String.fromCharCode(...data.subarray(0, 8));
  let text: string;
  if (head.startsWith('ASCII\0\0\0')) text = new TextDecoder('utf-8').decode(data.subarray(8));
  else if (head.startsWith('UNICODE\0')) text = decodeTextBytes(data.subarray(8));
  else text = decodeTextBytes(data);
  const decoded = decodeCardBase64(text);
  if (decoded) return decoded;
  try { return parseTavernJsonText(text); } catch { /* 再试关键词前缀形态 */ }
  return decodeCardBase64(text.replace(/^\S+[\s:=]+/, ''));
}

/** 这份 JSON 像不像一张角色/游戏卡（区别于预设/世界书/正则文件）。 */
export function looksLikeCard(json: any): boolean {
  if (!json || typeof json !== 'object') return false;
  if (typeof json.spec === 'string' && json.spec.startsWith('chara_card')) return true;
  const nested = json.data;
  const d = nested && typeof nested === 'object' && !Array.isArray(nested) ? nested : json;
  if (!d || typeof d !== 'object' || Array.isArray(d) || Array.isArray(json.prompts)) return false;
  const name = firstText(d.name, d.char_name, d.character_name, d.display_name, d.title);
  const greeting = firstText(d.first_mes, d.firstMessage, d.first_message, d.greeting, d.char_greeting);
  const definition = firstText(d.description, d.char_persona, d.persona, d.definition, d.personality, d.scenario, d.system_prompt, d.systemPrompt);
  // V1 卡有时没有 name，但 first_mes 是强特征；其它前端的宽松字段则至少要求角色名，
  // 防止把只有 prompts/entries/name 的预设、世界书或正则误判成角色。
  return typeof d.first_mes === 'string' || !!(name && (greeting || definition));
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

function firstTextList(...values: unknown[]): string[] {
  for (const value of values) {
    if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string' && !!item.trim());
    if (typeof value === 'string' && value.trim()) return [value];
  }
  return [];
}

function objectValue(value: unknown): Record<string, any> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
}

/**
 * 其它前端常见的 camelCase / 旧 SillyTavern 字段归一成 Chara Card 字段。
 * 原对象与未知 extensions 全保留，只补标准字段，避免兼容导入时删掉卡作者附带的数据。
 */
export function canonicalizeCardJson(json: any): any | null {
  if (!looksLikeCard(json)) return null;
  const nested = objectValue(json?.data);
  const source = nested || objectValue(json) || {};
  const extensions = { ...(objectValue(source.extensions) || {}) };
  if (!Array.isArray(extensions.regex_scripts) && Array.isArray(source.regex_scripts)) {
    extensions.regex_scripts = source.regex_scripts;
  }
  if (!extensions.tavern_helper && objectValue(source.tavern_helper)) {
    extensions.tavern_helper = source.tavern_helper;
  }
  // V3 creator_notes_multilingual：按本机语言挑；creator_notes 在规范里同时充当 en 兜底。
  const ml = objectValue(source.creator_notes_multilingual);
  const firstMl = ml ? firstText(...Object.values(ml)) : '';
  const canonical = {
    ...source,
    name: firstText(source.name, source.char_name, source.character_name, source.display_name, source.title) || '未命名卡',
    creator: firstText(source.creator, source.author, source.created_by),
    creator_notes: ml
      ? firstText(ml.zh, ml['zh-cn'], ml.en, source.creator_notes, firstMl, source.creatorNotes, source.notes)
      : firstText(source.creator_notes, source.creatorNotes, source.notes),
    first_mes: firstText(source.first_mes, source.firstMessage, source.first_message, source.greeting, source.char_greeting),
    alternate_greetings: firstTextList(source.alternate_greetings, source.alternateGreetings, source.greetings),
    description: firstText(source.description, source.char_persona, source.persona, source.definition),
    personality: firstText(source.personality, source.personality_summary),
    scenario: firstText(source.scenario, source.world_scenario),
    mes_example: firstText(source.mes_example, source.mesExample, source.example_dialogue, source.exampleDialogue),
    system_prompt: firstText(source.system_prompt, source.systemPrompt, source.system),
    post_history_instructions: firstText(source.post_history_instructions, source.postHistoryInstructions),
    character_book: objectValue(source.character_book)
      || objectValue(source.characterBook)
      || objectValue(source.lorebook)
      || objectValue(source.worldbook),
    extensions,
  };
  // data 外壳存在时保留外壳（spec/version/type 等）；V1/旧前端直出则保留直出形态。
  return nested ? { ...json, data: canonical } : { ...json, ...canonical };
}

const CARD_CONTAINER_KEYS = new Set([
  'character', 'characters', 'card', 'cards', 'character_card', 'character_cards',
  'charactercard', 'charactercards', 'characterlist', 'charas', 'role', 'roles', 'rolecard', 'rolecards',
  'bot', 'bots', 'agent', 'agents',
  'items', 'records', 'payload', 'backup', 'export', 'data',
]);

/**
 * 从其它前端的备份外壳、角色数组或 id→角色对象表中提取全部角色卡。
 * 只沿角色/备份语义键遍历，且限制深度和数量，既兼容常见导出包，也不把任意设置 JSON 误扫成卡。
 */
export function extractCardCandidates(json: any, maxCards = 128): any[] {
  const result: any[] = [];
  const seenObjects = new WeakSet<object>();
  const fingerprints = new Set<string>();
  const visit = (value: any, depth: number, collection = false) => {
    if (result.length >= maxCards || depth > 8 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1, true);
      return;
    }
    if (seenObjects.has(value)) return;
    seenObjects.add(value);
    const card = canonicalizeCardJson(value);
    if (card) {
      const d = card.data || card;
      const fingerprint = [d.name, d.first_mes, d.description, d.scenario].map((part) => String(part || '')).join('\u241f');
      if (!fingerprints.has(fingerprint)) {
        fingerprints.add(fingerprint);
        result.push(card);
      }
      return;
    }
    // characters: { uuid: {...}, uuid2: {...} } 这类对象表需要枚举值；普通包装对象
    // 只沿白名单键下钻，避免误认整库设置里的同名文本字段。
    if (collection) {
      for (const child of Object.values(value)) visit(child, depth + 1, true);
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      const normalizedKey = key.replace(/[-_\s]/g, '').toLowerCase();
      if (CARD_CONTAINER_KEYS.has(key.toLowerCase()) || CARD_CONTAINER_KEYS.has(normalizedKey)) {
        visit(child, depth + 1, ['characters', 'charactercards', 'characterlist', 'charas', 'cards', 'roles', 'rolecards', 'bots', 'agents', 'items', 'records'].includes(normalizedKey));
      }
    }
  };
  visit(json, 0);
  return result;
}

export interface CardPackageResource {
  kind: 'preset' | 'worldbook' | 'regex';
  json: any;
}

const CARD_PACKAGE_RESOURCE_KEYS: Record<string, CardPackageResource['kind']> = {
  preset: 'preset', presets: 'preset', promptpreset: 'preset', promptpresets: 'preset',
  worldbook: 'worldbook', worldbooks: 'worldbook', lorebook: 'worldbook', lorebooks: 'worldbook',
  worldinfo: 'worldbook', worldinfos: 'worldbook',
  regex: 'regex', regexes: 'regex', regexscript: 'regex', regexscripts: 'regex',
};

function packagedResourceValues(kind: CardPackageResource['kind'], raw: any): any[] {
  if (!raw || typeof raw !== 'object') return [];
  if (Array.isArray(raw)) {
    if (!raw.length) return [];
    const holdsSeparateResources = kind === 'preset'
      ? raw.every((item) => item && typeof item === 'object' && (Array.isArray(item.prompts) || Array.isArray(item.prompt_order)))
      : kind === 'worldbook'
        ? raw.every((item) => item && typeof item === 'object' && item.entries && !('content' in item))
        : raw.every((item) => item && typeof item === 'object' && Array.isArray(item.entries) && item.findRegex === undefined);
    return holdsSeparateResources ? raw : [raw];
  }
  const direct = kind === 'preset'
    ? Array.isArray(raw.prompts) || Array.isArray(raw.prompt_order)
    : kind === 'worldbook'
      ? raw.entries !== undefined
      : Array.isArray(raw.entries) || raw.findRegex !== undefined || raw.scriptName !== undefined;
  return direct ? [raw] : Object.values(raw).filter((item) => item && typeof item === 'object');
}

/** 提取“角色数组旁边”的预设/世界书/正则；卡内资源仍由 normalizeCard 独立处理，不会重复。 */
export function extractCardPackageResources(json: any, maxResources = 128): CardPackageResource[] {
  const result: CardPackageResource[] = [];
  const seen = new WeakSet<object>();
  const visit = (value: any, depth: number) => {
    if (result.length >= maxResources || depth > 8 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (seen.has(value)) return;
    seen.add(value);
    if (canonicalizeCardJson(value)) return; // 卡内 character_book/extensions 归卡自己，不升格成全包配套。
    for (const [key, child] of Object.entries(value)) {
      const normalizedKey = key.replace(/[-_\s]/g, '').toLowerCase();
      const kind = CARD_PACKAGE_RESOURCE_KEYS[normalizedKey];
      if (kind) {
        for (const resource of packagedResourceValues(kind, child)) {
          if (result.length >= maxResources) break;
          result.push({ kind, json: resource });
        }
      } else if (CARD_CONTAINER_KEYS.has(key.toLowerCase()) || CARD_CONTAINER_KEYS.has(normalizedKey)) {
        visit(child, depth + 1);
      }
    }
  };
  visit(json, 0);
  return result;
}

/** V3 `data.assets` 里按 type 取主资产 URI（优先 name='main'，否则该类型第一个）。 */
export function pickCardAssetUri(json: any, type: string): string | undefined {
  const d = objectValue(json?.data) || objectValue(json) || {};
  const list = Array.isArray(d.assets) ? d.assets : [];
  const of = list.filter((a: any) => a && typeof a === 'object' && a.type === type && typeof a.uri === 'string' && a.uri);
  const main = of.find((a: any) => a.name === 'main') || of[0];
  return main?.uri;
}

/** JSON 卡里可直接复用的头像；相对文件名无法跨前端解析，故只接收完整 URL/dataURL。 */
export function cardAvatarSource(json: any): string | undefined {
  const d = objectValue(json?.data) || objectValue(json) || {};
  const raw = d.avatar ?? d.avatar_url ?? d.avatarUrl ?? d.image ?? d.portrait ?? d.icon;
  const value = typeof raw === 'string' ? raw : firstText(raw?.url, raw?.src, raw?.uri);
  if (/^(data:image\/|https?:\/\/)/i.test(value)) return value;
  // V3 data.assets 的 icon：`embeded://`/`ccdefault:` 由文件侧消化（CHARX 资源/PNG 封面），这里收 URL/dataURI。
  const assetUri = pickCardAssetUri(json, 'icon');
  return assetUri && /^(data:image\/|https?:\/\/)/i.test(assetUri) ? assetUri : undefined;
}

// ── V3/Risu 世界书条目的 @@ 装饰器：剥出能落地的语义（@depth/延迟/键），整行不许泄进正文 ──
interface CardBookDecorators {
  text: string;
  depth?: number;
  delay?: number;
  cooldown?: number;
  position?: number;
  additionalKeys: string[];
  excludeKeys: string[];
  activate: boolean;
  dontActivate: boolean;
}

function splitCsvValues(raw: string): string[] {
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

function splitCardBookDecorators(content: unknown): CardBookDecorators {
  const out: CardBookDecorators = { text: '', additionalKeys: [], excludeKeys: [], activate: false, dontActivate: false };
  const lines = String(content ?? '').split('\n');
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^@{2,3}([a-zA-Z_]+)(?:[ \t]+(.*?))?\s*$/.exec(lines[i]);
    if (!m) break; // 只剥条目开头的装饰器块；正文中部出现的 @@ 行按原文保留
    const name = m[1].toLowerCase();
    const value = (m[2] || '').trim();
    if (name === 'depth') {
      const n = parseInt(value, 10);
      if (Number.isFinite(n)) { out.position = 4; out.depth = Math.max(0, n); }
    } else if (name === 'position') {
      if (/^after_/i.test(value)) out.position = 1;
      else if (/^before_/i.test(value)) out.position = 0;
      // personality/scenario/EM 系列暂无对应注入位——按 spec 忽略不识别的取值
    } else if (name === 'activate_only_after') {
      const n = parseInt(value, 10);
      if (Number.isFinite(n)) out.delay = Math.max(0, n);
    } else if (name === 'activate') out.activate = true;
    else if (name === 'dont_activate') out.dontActivate = true;
    else if (name === 'dont_activate_after_match') out.cooldown = 999;
    else if (name === 'additional_keys') out.additionalKeys.push(...splitCsvValues(value));
    else if (name === 'exclude_keys') out.excludeKeys.push(...splitCsvValues(value));
    // @@scan_depth/@@role/@@is_greeting/@@keep_*/@@reverse_*/@@instruct_*/@@is_user_icon/
    // @@ignore_on_max_context/@@activate_only_every/@@disable_ui_prompt 与 @@@ 回退装饰器：
    // 引擎没有对应挂载位，剥掉防原文下发进提示词。
  }
  while (i < lines.length && !lines[i].trim()) i++;
  out.text = lines.slice(i).join('\n');
  return out;
}

// ── 卡 JSON（V1/V2/V3 任意）→ 内部 GameCard（无 id/importedAt/cover）──
export function normalizeCard(json: any): Omit<GameCard, 'id' | 'importedAt' | 'cover'> {
  const canonical = canonicalizeCardJson(json) || json;
  const d = canonical?.data || canonical || {};
  const ex = d.extensions || {};
  // 世界书：卡内条目用 enabled/insertion_order/position(字符串)，归一成本应用 WorldbookEntry
  const asBool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
  const wbNum = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const wbStr = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  // 卡内书补齐批·position归一：chara_card_v2规范顶层 position 只有 before_char/after_char 字符串，
  // 装不下 @depth/AN/例文位；ST 把真实全量数字位写进 extensions.position（真卡里顶层'after_char'
  // 与 extensions.position=4 可并存=顶层是兜底、extensions 才是准）。先 numeric extensions，
  // 再 numeric 顶层，再字符串映射，缺省 0=before_char。
  const wbPosition = (e: any, ext: any): number => {
    const strMap = (v: unknown): number | undefined => {
      const s = String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
      switch (s) {
        case 'before_char': case 'before_char_defs': case 'before': return 0;
        case 'after_char': case 'after_char_defs': case 'after': return 1;
        case 'an_top': case 'top_of_an': case 'authors_note_top': return 2;
        case 'an_bottom': case 'bottom_of_an': case 'authors_note_bottom': return 3;
        case 'at_depth': case 'atdepth': case 'depth': case 'em_at': return 4;
        case 'before_em': case 'before_examples': case 'before_example_messages': return 5;
        case 'after_em': case 'after_examples': case 'after_example_messages': return 6;
        case 'outlet': return 7;
        default: return undefined;
      }
    };
    return wbNum(ext.position) ?? wbNum(e.position) ?? strMap(e.position) ?? strMap(ext.position) ?? 0;
  };
  const bookEntries: WorldbookEntry[] = (d.character_book?.entries || []).filter(Boolean).map((e: any) => {
    const ext = e.extensions || {}; // ST 把 position/role/probability/递归闸 等真值埋在卡条目 extensions
    const rawUid = Number(e.id ?? e.uid);
    const deco = splitCardBookDecorators(e.content); // V3 @@depth/@@activate 等：能落地的映射，整行剥出正文
    const secondaryKeys = toKeyList(e.secondary_keys ?? e.keysecondary ?? e.secondaryKeys ?? ext.secondary_keys ?? ext.keysecondary ?? ext.secondaryKeys);
    const dur = e.delay_until_recursion ?? e.delayUntilRecursion ?? ext.delay_until_recursion ?? ext.delayUntilRecursion;
    // @@exclude_keys 没有独立字段位：卡条目自己没写二级键时落成二级键（排除语义 selectiveLogic=2）。
    const excludeAsSecondary = deco.excludeKeys.length > 0 && secondaryKeys.length === 0;
    return {
      uid: Number.isInteger(rawUid) && rawUid >= 0 ? rawUid : undefined,
      keys: [...toKeyList(e.keys ?? e.key), ...deco.additionalKeys],
      secondaryKeys: excludeAsSecondary ? deco.excludeKeys : secondaryKeys,
      content: deco.text,
      constant: !!(e.constant ?? ext.constant) || deco.activate,
      position: deco.position ?? wbPosition(e, ext),
      depth: deco.depth ?? wbNum(e.depth ?? ext.depth),
      role: pickWbRole(e.role ?? ext.role),
      order: wbNum(e.insertion_order ?? e.order ?? ext.insertion_order ?? ext.order ?? e.priority ?? ext.priority) ?? 100,
      probability: wbNum(e.probability ?? ext.probability) ?? 100,
      // ST 导出里 secondary_keys 与 selective 成对出现；老卡只写二级键不写旗标时按 selective 处理（二级键才有意义）。
      selective: excludeAsSecondary ? true : !!(e.selective ?? ext.selective ?? (secondaryKeys.length ? true : undefined)),
      selectiveLogic: excludeAsSecondary ? 2 : (wbNum(e.selectiveLogic ?? e.selective_logic ?? ext.selectiveLogic ?? ext.selective_logic) ?? 0),
      disabled: e.enabled === false || !!(e.disable ?? e.disabled ?? ext.disable) || (deco.dontActivate && !deco.activate),
      comment: e.name || e.comment || '',
      // 卡内书补齐批：计时/匹配/互斥/递归字段双址收编（规范顶层 + ST extensions）
      sticky: wbNum(e.sticky ?? ext.sticky) ?? 0,
      cooldown: deco.cooldown ?? wbNum(e.cooldown ?? ext.cooldown) ?? 0,
      delay: deco.delay ?? wbNum(e.delay ?? ext.delay) ?? 0,
      // 九六一批：匹配语义字段（规范V2顶层 case_sensitive；ST实际导出多埋 extensions）
      caseSensitive: asBool(e.case_sensitive ?? e.caseSensitive ?? ext.case_sensitive ?? ext.caseSensitive),
      matchWholeWords: asBool(e.match_whole_words ?? e.matchWholeWords ?? ext.match_whole_words ?? ext.matchWholeWords),
      useProbability: asBool(e.use_probability ?? e.useProbability ?? ext.use_probability ?? ext.useProbability),
      // 九六二批：互斥组字段（同上双址收编）
      group: wbStr(e.group ?? ext.group),
      groupWeight: wbNum(e.group_weight ?? e.groupWeight ?? ext.group_weight ?? ext.groupWeight),
      groupOverride: asBool(e.group_override ?? e.groupOverride ?? ext.group_override ?? ext.groupOverride),
      useGroupScoring: asBool(e.use_group_scoring ?? e.useGroupScoring ?? ext.use_group_scoring ?? ext.useGroupScoring),
      scanDepth: wbNum(e.scan_depth ?? e.scanDepth ?? ext.scan_depth ?? ext.scanDepth),
      excludeRecursion: asBool(e.exclude_recursion ?? e.excludeRecursion ?? ext.exclude_recursion ?? ext.excludeRecursion),
      preventRecursion: asBool(e.prevent_recursion ?? e.preventRecursion ?? ext.prevent_recursion ?? ext.preventRecursion),
      delayUntilRecursion: typeof dur === 'boolean' ? (dur || undefined)
        : (typeof dur === 'number' && dur > 0 ? Math.floor(dur) : undefined),
      outletName: wbStr(e.outlet_name ?? e.outletName ?? ext.outlet_name ?? ext.outletName),
    };
  });
  // 卡内书补齐批·extensions.depth_prompt（酒馆 Character's Note）：酒馆语义=以 role 身份注入到
  // 「距对话末尾 depth 条」处。本应用不改写历史消息（九六〇批·缓存刺客判定），既有口径把 @depth
  // 语义统一交「动态尾」承载（世界书 position=4 条目、预设 injection_position=1 同路）——
  // 这里把它归一成一条 position=4 常驻条目：角色导入链经绑定的卡内世界书、游戏卡链经
  // scanCardBookTriggered，两路自动走同一套扫描/注入引擎与同一本计时/去重账。
  const depthPrompt = objectValue(ex.depth_prompt) || objectValue(d.depth_prompt);
  const depthPromptText = firstText(depthPrompt?.prompt, depthPrompt?.content);
  if (depthPromptText) {
    bookEntries.push({
      keys: [], content: depthPromptText, constant: true,
      position: 4, depth: wbNum(depthPrompt?.depth) ?? 4, role: pickWbRole(depthPrompt?.role) ?? 0,
      order: 100, comment: '深度注记（depth_prompt）',
    });
  }
  const regexEntries: RegexEntry[] = Array.isArray(ex.regex_scripts) && ex.regex_scripts.length
    ? parseRegexFile(ex.regex_scripts).entries : [];
  const helper = ex.tavern_helper;
  const helperScripts = helper && Array.isArray(helper.scripts) ? helper.scripts : [];
  const helperVariables = helper?.variables && typeof helper.variables === 'object' && !Array.isArray(helper.variables)
    ? helper.variables as Record<string, unknown>
    : {};
  const hasHelperScripts = helperScripts.length > 0;
  return {
    name: d.name || '未命名卡',
    nickname: firstText(d.nickname) || undefined,
    creator: d.creator || undefined,
    notes: d.creator_notes || undefined,
    firstMes: d.first_mes || '',
    alternateGreetings: [
      ...(Array.isArray(d.alternate_greetings) ? d.alternate_greetings.filter(Boolean) : []),
      // V3 group_only_greetings：群聊专用开场排在单人备选之后（数据不丢，选开局时可挑）
      ...(Array.isArray(d.group_only_greetings) ? d.group_only_greetings.filter((g: any) => typeof g === 'string' && g.trim()) : []),
    ],
    description: d.description || '',
    personality: d.personality || '',
    scenario: d.scenario || '',
    mesExample: d.mes_example || '',
    systemPrompt: d.system_prompt || '',
    postHistory: d.post_history_instructions || '',
    bookEntries, regexEntries, hasHelperScripts, helperScripts, helperVariables,
  };
}

// ── 宏替换：全量 SillyTavern 常用宏（共享求值器 utils/tavernMacros.ts）──
// 一〇二六批：旧版只认 {{user}}/{{char}}/<USER>/<BOT>/{{newline}}/{{//}}；升级后通用支持变量宏、
// 随机/时钟、卡字段与变量简写。卡字段/变量存取等附加上下文由 extra 透传（见 cardMacroContext）。
// 缺省走 dynamic 口径（显示/开场白/动态尾）；稳定层请经 buildCardSystemStable 的 macros 传 now。
export function applyCardMacros(text: string, userName: string, charName: string, extra?: Partial<TavernMacroContext>): string {
  if (!text) return text;
  return expandTavernMacros(text, { user: userName, char: charName, ...extra }, { scope: 'dynamic' });
}

/**
 * 卡面字段→宏上下文：让 {{description}}/{{personality}}/{{scenario}}/{{mesExamples}}/
 * {{system}}/{{systemPrompt}}/{{original}} 在卡文本里按酒馆语义取到正确字段。
 * {{systemPrompt}}=卡主提示（被覆盖时回落内置总纲）；{{original}}=被卡覆盖前的全局原文
 * ——system_prompt 字段里的原文=内置总纲；post_history 里没有全局默认，调用方可再覆盖 original。
 */
export function cardDefaultSystemPrompt(card: Pick<GameCard, 'name'>, userName: string): string {
  return `这是一张互动叙事游戏卡《${card.name}》，你负责按卡内的世界规则、格式与角色设定推进这场游戏，写出下一段发展。玩家是「${userName}」。`;
}

export function cardMacroContext(
  card: Pick<GameCard, 'name' | 'nickname' | 'systemPrompt' | 'description' | 'personality' | 'scenario' | 'mesExample' | 'firstMes'>,
  userName: string,
  extra: Partial<TavernMacroContext> = {},
): TavernMacroContext {
  return {
    user: userName,
    // V3 nickname：{{char}}/<BOT> 宏的角色名优先用昵称（name 仍是卡库展示名）
    char: card.nickname || card.name,
    description: card.description,
    personality: card.personality,
    scenario: card.scenario,
    mesExamples: card.mesExample,
    systemPrompt: card.systemPrompt || cardDefaultSystemPrompt(card, userName),
    original: cardDefaultSystemPrompt(card, userName),
    charFirstMessage: card.firstMes,
    ...extra,
  };
}

// ── 开场白滑页（酒馆 alternate_greetings 的聊天路径等价物）──
// 备用开场白存的是卡内原文；匹配/落库前统一过 applyCardMacros——与导入时
// firstMessage 先套宏再落库的口径一致，玩家改过的名字当下生效。
export function tavernGreetingVariants(
  role: { tavernFirstMessage?: string; tavernAlternateGreetings?: string[]; name?: string } | null | undefined,
  userName: string,
): string[] {
  if (!role) return [];
  const first = String(role.tavernFirstMessage || '').trim();
  const alts = (role.tavernAlternateGreetings || [])
    .map((g) => applyCardMacros(String(g || ''), userName, role.name || '角色').trim())
    .filter(Boolean);
  return [first, ...alts].filter(Boolean);
}

/** 消息正文属于开场白集合时返回序号（0=首选），不属于返回 -1。 */
export function tavernGreetingIndex(variants: string[], content: string): number {
  const text = String(content || '').trim();
  return text ? variants.findIndex((v) => v === text) : -1;
}

// ── 世界书扫描（卡内条目版）：常驻全注入，其余按触发词命中；分 before/after 两段 ──
// 一一五一批：抽出带条目筛选的共用核心——对局要把「constant 常驻」与「关键词触发」拆开走
// （常驻进整局不变的稳定 system、触发条目进本轮 user 动态尾，同主聊天酒馆素材口径）。
// pick='constant'/'triggered' 各自独立过概率与互斥组；跨常驻/触发混编同一互斥组的卡（罕见）
// 两半不再互相竞争——现行整扫版本它们本就因每轮概率重掷而闪烁，稳定前缀的收益远大于这点漂移。
//
// 一三六一批·字符预算（记忆缓存有界化）：以前 join 全部命中条目零上限——重型卡几十条常驻能把稳定
// system 顶到 20~80k+ 字，多命中轮的动态尾同样失控直线上升。现在照主聊天酒馆引擎（五〇九批）的
// 预算语义收口：按 order 走到预算即停、不重排低优先级条目；单条自身就超预算时保留其开头（避免
// "启用了但完全为空"）。对局值比主聊天(3600/2400)宽——卡本身就是游戏，规则/状态栏常驻是玩法必需，
// 预算只拦病态膨胀不拦正常卡。常驻扫描不掷概率序（constant 无 keys 概率100为主流），同输入同输出
// →稳定 system 的字节稳定性不受预算影响。
export const CARD_WB_STABLE_MAX_CHARS = 24000;
export const CARD_WB_TURN_MAX_CHARS = 6000;
export const CARD_POST_HISTORY_MAX_CHARS = 4000;
/** 一〇二六批：预设 @depth 段进游戏卡动态尾的字节帽——与主聊天深度尾同值同源，
 *  开局算好的文本进快照（可被手写超长旧档绕过 assemble 内部预算），这里再帽一道。 */
export const CARD_PRESET_DEPTH_MAX_CHARS = PRESET_DEPTH_TAIL_MAX_CHARS;
/** 与 gameCardStore 快照落档帽同值：开局构建也按它截，首局与续局的 presetText 字节完全一致
 *  ——不然重预设卡一续局 system 换字节，桥接线程白白重建。
 *  一〇二七批：12000 → 直接同源预设稳定层绝对上限（60000）。用户实测真实预设启用正文约 4.7 万字，
 *  旧帽把对话后输出要求整批截掉；卡链路跟随主聊天同一份封顶，只拦病态膨胀。 */
export const CARD_PRESET_MAX_CHARS = PRESET_STABLE_ABSOLUTE_MAX_CHARS;

// 卡内书补齐批：卡内世界书与外部世界书走同一套引擎——行过滤(selectWorldbookRows)、稳定资格
// (isStableWorldbookEntry)、关键词/二级键/概率/计时/递归闸门(collectWorldbookCandidates)、
// 互斥组(resolveInclusionGroups)全部复用 tavern.ts 单一实现，不再各写一份。
// 卡链路保留自身两条契约：①预算竞争 order 升序先到先得（一三六一批测试锚定）；②返回值仍按
// position===1 切 before/after——同一轮文本块最终都进动态尾，切分只是出块形状。
function scanBookDynamic(rows: OrderedWorldbookEntry[], recentText: string, maxChars: number | undefined, timing?: WorldbookTimedScan): { before: string; after: string } {
  const cands = collectWorldbookCandidates(rows, recentText, { timing });
  const losers = cands.some((c) => c.group) ? resolveInclusionGroups(cands) : null;
  const alive = cands.map((_c, i) => i).filter((i) => !losers || !losers.has(i));
  // 递归带出排在直接命中之后（酒馆「直接命中预算优先于递归带出」同向）；同档 order 升序、同 order 书内序。
  alive.sort((a, b) => (cands[a].recursive > 0 ? 1 : 0) - (cands[b].recursive > 0 ? 1 : 0)
    || (cands[a].e.order ?? 100) - (cands[b].e.order ?? 100)
    || cands[a].row.seq - cands[b].row.seq);
  const outB: string[] = [];
  const outA: string[] = [];
  let used = 0;
  for (const ci of alive) {
    const c = cands[ci];
    const text = wbEntryRolePrefix(c.e) + c.row.content;
    if (maxChars != null) {
      if (used + text.length > maxChars) {
        // 一三六一批：首条自身超预算→保留开头；其余情况到达预算即停（主聊天五〇九批同语义）
        if (used === 0) { (c.e.position === 1 ? outA : outB).push(text.slice(0, maxChars)); c.markTimed(); }
        break;
      }
      used += text.length;
    }
    (c.e.position === 1 ? outA : outB).push(text);
    c.markTimed();
  }
  return { before: outB.join('\n'), after: outA.join('\n') };
}

function scanBookWith(entries: WorldbookEntry[], recentText: string, pick: 'all' | 'constant' | 'triggered', maxChars?: number, timing?: WorldbookTimedScan): { before: string; after: string } {
  const rows = selectWorldbookRows(entries);
  // 常驻半：稳定资格与主引擎同口径（constant+概率100+非@Depth）。
  // 概率<100的"常驻"逐轮掷骰=稳定system换字节、@Depth常驻贴末尾才有语义——两者都归动态半。
  const constantWinners = () => rows
    .filter((r) => isStableWorldbookEntry(r.entry))
    .map((r) => ({ content: r.content, order: r.order, after: r.entry.position === 1 }));
  if (pick !== 'triggered') {
    const winners = constantWinners(); // rows 已按 order/书内序排好，不再重排（同主引擎扫描序）
    const outB: string[] = [];
    const outA: string[] = [];
    let used = 0;
    for (const w of winners) {
      if (maxChars != null) {
        if (used + w.content.length > maxChars) {
          if (used === 0) (w.after ? outA : outB).push(w.content.slice(0, maxChars));
          break;
        }
        used += w.content.length;
      }
      (w.after ? outA : outB).push(w.content);
    }
    if (pick === 'constant') return { before: outB.join('\n'), after: outA.join('\n') };
    const dyn = scanBookDynamic(rows, recentText, maxChars, timing); // 'all'：常驻段+动态段合并
    return {
      before: [outB.join('\n'), dyn.before].filter(Boolean).join('\n'),
      after: [outA.join('\n'), dyn.after].filter(Boolean).join('\n'),
    };
  }
  return scanBookDynamic(rows, recentText, maxChars, timing);
}
export function scanCardBook(entries: WorldbookEntry[], recentText: string): { before: string; after: string } {
  return scanBookWith(entries, recentText, 'all');
}
/** 一一五一批：只收 constant 常驻条目（不看本轮文本）——进对局稳定 system 用。一三六一批：带稳定预算。 */
export function scanCardBookConstant(entries: WorldbookEntry[]): { before: string; after: string } {
  return scanBookWith(entries, '', 'constant', CARD_WB_STABLE_MAX_CHARS);
}
/** 一一五一批：只收触发的非常驻条目（关键词/概率常驻/@Depth/递归带出）——进本轮 user 动态尾用。
 *  一三六一批：带每轮预算。卡内书补齐批：可选传局级 timing 让 sticky/cooldown/delay 生效。 */
export function scanCardBookTriggered(entries: WorldbookEntry[], recentText: string, timing?: WorldbookTimedScan): { before: string; after: string } {
  return scanBookWith(entries, recentText, 'triggered', CARD_WB_TURN_MAX_CHARS, timing);
}

/** 拼一轮的系统提示：可选预设总纲 → 卡主提示(或缺省引导) → 世界书before → 卡定义 → 世界书after → 同行者说明。宏全替换。 */
export function buildCardSystem(card: Pick<GameCard, 'name' | 'nickname' | 'systemPrompt' | 'description' | 'personality' | 'scenario' | 'bookEntries'>, presetText: string, recentText: string, userName: string, castNames?: string[], macros?: Partial<TavernMacroContext>): string {
  const wb = scanCardBook(card.bookEntries, recentText);
  const parts = [
    presetText,
    card.systemPrompt || cardDefaultSystemPrompt(card, userName),
    wb.before,
    card.description,
    card.personality ? `【性格】${card.personality}` : '',
    card.scenario ? `【场景】${card.scenario}` : '',
    wb.after,
    castNames?.length ? `【同行者】除了玩家「${userName}」，${castNames.join('、')}也一同进入了这个故事（他们的言行附在玩家消息里）。请把他们自然地编进剧情与场面调度，但故事的主角判定、格式与规则仍按卡面执行；绝不替玩家「${userName}」做决定。` : '',
  ].filter((s) => s && s.trim());
  return expandTavernMacros(parts.join('\n\n'), cardMacroContext(card as GameCard, userName, macros), { scope: 'dynamic' });
}

/** 一一五一批·对局稳定版系统提示：与 buildCardSystem 同一骨架，但世界书只放 constant 常驻条目、
 * 不看本轮文本 → 同一局内逐字不变（订阅桥接 resume 续线程、中转站前缀缓存的地基，缓存文档①）。
 * 关键词触发条目与 postHistory 由 buildCardTurnTail 每轮挂到最后一条 user 消息末尾。
 * 一〇二六批：宏全量走 stable 口径——时钟族吃 macros.now 快照（调用方传开局时刻）、
 * pick/random/roll 按 seedKey+位置定种子；同一份输入永远同一份字节。 */
export function buildCardSystemStable(card: Pick<GameCard, 'name' | 'nickname' | 'systemPrompt' | 'description' | 'personality' | 'scenario' | 'bookEntries'>, presetText: string, userName: string, castNames?: string[], macros?: Partial<TavernMacroContext>): string {
  const wb = scanCardBookConstant(card.bookEntries);
  const parts = [
    // 一三六一批：与快照落档帽同值截断——首局/续局字节一致，超长预设也不再把稳定 system 顶上天
    (presetText || '').slice(0, CARD_PRESET_MAX_CHARS),
    card.systemPrompt || cardDefaultSystemPrompt(card, userName),
    wb.before,
    card.description,
    card.personality ? `【性格】${card.personality}` : '',
    card.scenario ? `【场景】${card.scenario}` : '',
    wb.after,
    castNames?.length ? `【同行者】除了玩家「${userName}」，${castNames.join('、')}也一同进入了这个故事（他们的言行附在玩家消息里）。请把他们自然地编进剧情与场面调度，但故事的主角判定、格式与规则仍按卡面执行；绝不替玩家「${userName}」做决定。` : '',
  ].filter((s) => s && s.trim());
  return expandTavernMacros(parts.join('\n\n'), cardMacroContext(card as GameCard, userName, macros), { scope: 'stable' });
}

/** 一一五一批·本轮动态尾：关键词触发的世界书条目 + 卡的 postHistory（后史指令），挂在最后一条
 * user 消息末尾——稳定 system 不被每轮扫描污染，postHistory 也不再是尾随 system 消息
 * （订阅桥接 resume 只重发本轮 user，尾随 system 在续聊轮会被整个丢掉）。空卡返回空串零成本。
 * 一〇二六批：dynamic 口径全量宏——时间/随机按本轮真实求值；post_history 内 {{original}}
 * 无全局默认（酒馆口径该槽位无内置原文）→ 空串；变量写宏经 persistVars 落盘。
 * 卡内书补齐批：可选传局级计时上下文——sticky/cooldown/delay 在卡内世界书上也生效
 * （与主聊天同一本 worldbookTiming 账；不传=三字段不生效，与旧版逐字一致）。 */
export function buildCardTurnTail(card: Pick<GameCard, 'name' | 'nickname' | 'bookEntries' | 'postHistory'>, recentText: string, userName: string, macros?: Partial<TavernMacroContext>, timing?: WorldbookTimedScan, presetDepthText = ''): string {
  const wb = scanCardBookTriggered(card.bookEntries, recentText, timing);
  const trig = [wb.before, wb.after].filter((s) => s && s.trim()).join('\n');
  const parts = [
    // 闭合标记让官方订阅桥接只在这个机器资料块内做相邻轮逐字去重；
    // 玩家原话与下方 postHistory 永远在块外，不能被误当作可省历史。
    trig ? `【世界书·本轮相关】\n${trig}\n【/世界书·本轮相关】` : '',
    // 一三六一批：postHistory 每轮随行（动态尾），病态超长的卡帽住防每轮直线膨胀
    (card.postHistory || '').slice(0, CARD_POST_HISTORY_MAX_CHARS),
    // 一〇二六批：预设@depth段（小剧场/字数/越狱类格式条例）——酒馆语义越贴末越强，
    // 放在 postHistory 之后的最末尾；开局算好的原文走同一趟 dynamic 口径宏展开（逐轮真实值），
    // 续局快照原样还原；旧档/无预设=空串零成本。
    (presetDepthText || '').slice(0, CARD_PRESET_DEPTH_MAX_CHARS),
  ].filter((s) => s && s.trim());
  if (!parts.length) return '';
  return expandTavernMacros(parts.join('\n\n'), cardMacroContext(card as GameCard, userName, { original: '', ...macros }), { scope: 'dynamic' });
}

/**
 * 把 KP 输出切成 文本/HTML 段：``` 围栏内是 html(或看着像 html)的段单独拿出来，
 * 交给沙箱 iframe 渲染（很多卡的状态栏靠自带 <script> 画内容，必须让脚本在隔离沙箱里跑起来才不黑屏）。
 * 无围栏但含 <script>/大块标签 的整段也判为 html。
 */
type HtmlSegment = { type: 'text' | 'html'; body: string };

/** 一〇二七批·显示层剥掉非代码块文本段里的 HTML 注释（含多行）。
 *  代码围栏内已在 scanMarkdownCodeFences 拆分时原样保留，不在此处理。
 *  注释 + 块级标签一起被判为 html 段时，注释随 HTML 进 iframe 被浏览器吞掉，也不在此处理。
 *  仅在确实剥掉了注释时才收尾空行（压成 \n\n），无注释文本原样返回（保留段落/空行）。 */
export function stripHtmlCommentsFromText(text: string): string {
  const stripped = text.replace(/<!--[\s\S]*?-->/g, '');
  const tidy = stripped === text ? stripped : stripped.replace(/[ \t]*\n(?:[ \t]*\n)+/g, '\n\n');
  return tidy.trim();
}

// 交互/绘图根元素必须与相邻脚本留在同一文档，否则裸canvas/button会变成剧情文字，
// 后面的脚本单独进iframe后找不到元素。普通a/img仍沿用聊天链接/图片入口。
const MIXED_HTML_ROOT_RE = /<(?:!doctype\s+html|html|head|body|div|section|article|main|aside|nav|header|footer|table|details|style|script|ul|ol|pre|figure|blockquote|p|span|font|mark|strong|em|code|h[1-6]|button|form|label|input|select|textarea|canvas|svg|audio|video|progress|meter|output|math)\b[^>]*>/gi;
const RAW_HTML_TAGS = new Set(['script', 'style']);
const VOID_HTML_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

export function balancedHtmlBlockEnd(source: string, start: number, requireClosed = false): number {
  const tagRe = requireClosed
    ? /<!--(?:[\s\S]*?-->|[\s\S]*$)|<!doctype\b(?:"[^"]*"|'[^']*'|[^'">])*>|<\/?([A-Za-z][\w:-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>|<(?=[A-Za-z/])/gi
    : /<!--[\s\S]*?-->|<\/?([A-Za-z][\w:-]*)\b[^>]*>/g;
  const stack: string[] = [];
  tagRe.lastIndex = start;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(source))) {
    const token = match[0];
    if (requireClosed && token === '<') return -1; // 已开始但未闭合的标签/属性不能跳过去找假闭标签。
    if (token.startsWith('<!--')) {
      if (requireClosed && !token.endsWith('-->')) return -1;
      continue;
    }
    const name = String(match[1] || '').toLowerCase();
    if (!name) continue;
    if (/^<\//.test(token)) {
      const at = stack.lastIndexOf(name);
      if (at >= 0) stack.length = at;
      if (!stack.length) return tagRe.lastIndex;
      continue;
    }
    if (/\/\s*>$/.test(token) || VOID_HTML_TAGS.has(name)) {
      if (!stack.length) return tagRe.lastIndex;
      continue;
    }
    stack.push(name);
    if (RAW_HTML_TAGS.has(name) || (requireClosed && /^(?:textarea|title|xmp|iframe|noembed|noframes)$/.test(name))) {
      const closeRe = new RegExp(`</${name}\\s*>`, 'ig');
      closeRe.lastIndex = tagRe.lastIndex;
      const close = closeRe.exec(source);
      if (!close) return requireClosed ? -1 : source.length;
      stack.pop();
      tagRe.lastIndex = closeRe.lastIndex;
      if (!stack.length) return tagRe.lastIndex;
    }
  }
  return requireClosed ? -1 : source.length;
}

/** 分界后的剧情可能是“纯文字 + 卡片自带 details/div”。两类必须拆开，否则一个标签会让整篇
 * 剧情进入 iframe，换行被 HTML 折叠、Markdown 星号也会全部原样显示。 */
function splitMixedNarrativeHtml(source: string): HtmlSegment[] {
  const out: HtmlSegment[] = [];
  const rootRe = new RegExp(MIXED_HTML_ROOT_RE.source, 'gi');
  let cursor = 0;
  let root: RegExpExecArray | null;
  const pushText = (value: string) => {
    const body = stripHtmlCommentsFromText(value);
    if (body) out.push({ type: 'text', body });
  };
  while ((root = rootRe.exec(source))) {
    if (root.index < cursor) continue;
    pushText(source.slice(cursor, root.index));
    const blockStart = root.index;
    let blockEnd = balancedHtmlBlockEnd(source, blockStart);
    // 同一张卡常是 <style> + <div> + <script> 三个相邻根块；合在同一个 iframe 才能共享样式。
    while (blockEnd < source.length) {
      const whitespaceEnd = blockEnd + (source.slice(blockEnd).match(/^\s*/)?.[0].length || 0);
      rootRe.lastIndex = blockEnd;
      const next = rootRe.exec(source);
      if (!next || next.index !== whitespaceEnd) break;
      blockEnd = balancedHtmlBlockEnd(source, next.index);
    }
    const body = source.slice(blockStart, blockEnd).trim();
    if (body) out.push({ type: 'html', body });
    cursor = blockEnd;
    rootRe.lastIndex = cursor;
  }
  pushText(source.slice(cursor));
  return out;
}

function splitHtmlSegmentsInternal(s: string, mixedNarrative = false): HtmlSegment[] {
  // 游戏助手状态栏正则会生成一整块 HTML，后面紧跟普通剧情。没有这条内部边界时，
  // `looksHtml` 会把整条消息都塞进 iframe，导致正文的段落和 Markdown 清洗完全失效。
  const gameNarrativeBoundary = '<!--tavo-game-assistant-narrative-->';
  const boundaryAt = s.indexOf(gameNarrativeBoundary);
  if (boundaryAt >= 0) {
    const before = splitHtmlSegmentsInternal(s.slice(0, boundaryAt));
    const narrative = s.slice(boundaryAt + gameNarrativeBoundary.length).trim();
    // 分界后的内容通常是纯剧情，但少数卡会自己输出 <details>/<div> 状态块。
    // 先混合拆分，文字再由 formatGameAssistantNarrativeDisplay 选最新层；HTML 独立进 iframe。
    // 绝不能在这里对整串 slice，否则历史标题位于 div 内时会把 HTML 外壳拦腰切断。
    const narrativeSegments = narrative ? splitHtmlSegmentsInternal(narrative, true).map((segment) => (
      segment.type === 'text' ? { ...segment, body: stripGameAssistantHistoryCarryMarker(segment.body) } : segment
    )).filter((segment) => segment.body.trim()) : [];
    return [...before, ...narrativeSegments];
  }
  const out: HtmlSegment[] = [];
  const pushText = (t: string) => {
    const b = t.trim();
    if (!b) return;
    if (mixedNarrative) {
      out.push(...splitMixedNarrativeHtml(b));
      return;
    }
    const looksHtml = /<script/i.test(b) || /<\/?(div|style|table|section|article|details|summary|span|font|mark|strong|em|code|pre|p|h[1-6]|svg|button|form|label|input|select|textarea|canvas|audio|video|progress|meter|output|math)\b/i.test(b);
    if (looksHtml) {
      out.push({ type: 'html', body: b });
    } else {
      // 显示层剥掉 HTML 注释（含多行），避免注释字面漏成正文
      const stripped = stripHtmlCommentsFromText(b);
      if (stripped) out.push({ type: 'text', body: stripped });
    }
  };
  const fences = scanMarkdownCodeFences(s);
  let last = 0;
  for (const fence of fences) {
    pushText(s.slice(last, fence.start));
    const lang = fence.language;
    const body = fence.body.trim();
    if (body) out.push(lang === 'html' || lang === 'xml' || /<\w+[\s>]/.test(body) ? { type: 'html', body } : { type: 'text', body });
    last = fence.end;
  }
  pushText(s.slice(last));
  if (out.length) return out;
  // 整段被注释剥空后不应回退到含注释的原文
  const stripped = stripHtmlCommentsFromText(s);
  return stripped ? [{ type: 'text', body: stripped }] : [];
}

export function splitHtmlSegments(s: string, mixedNarrative = false): HtmlSegment[] {
  return splitHtmlSegmentsInternal(s, mixedNarrative);
}

/** 把封面图文件压成小缩略图 dataURL（最长边 ~360px JPEG），存库不吃 localStorage。聊天底图用更大的边长。 */
export async function makeCardCover(file: Blob, maxEdge = 360): Promise<string | undefined> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    cv.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return cv.toDataURL('image/jpeg', 0.82);
  } catch { return undefined; }
}

export interface CharxVisuals {
  cover?: string;          // 内嵌 icon → 压缩封面 dataURL（外链 icon 则直接用 URL）
  chatBackground?: string; // 内嵌 background → 聊天底图（仅角色导入用；游戏卡无此字段）
  ignoredAssets: number;   // 声明了但现行模型存不下的资源数（表情/字体/外链未取等），写进导入回执
}

const CHAT_BG_DATAURL_MAX_CHARS = 4_000_000; // 聊天底图可全屏显示；再大就宁可跳过也不撑爆本地存储

/**
 * CHARX 内嵌资源落位：icon → 头像封面（压缩），background → 聊天底图（可选）。
 * 声明了 icon/background 但 URI 是外链 dataURL/HTTP 时直接复用；embeded:// 从 zip 里取；
 * 没声明时按 assets/icon|background/** 第一张图兜底。表情/user_icon/字体等其余类型计数进 ignoredAssets。
 */
export async function resolveCharxVisuals(pkg: CharxPackage, opts: { wantBackground?: boolean } = {}): Promise<CharxVisuals> {
  const d = pkg.json?.data || pkg.json || {};
  const declared = Array.isArray(d.assets) ? d.assets.filter((a: any) => a && typeof a === 'object' && typeof a.uri === 'string' && a.uri) : [];
  let used = 0;
  const out: CharxVisuals = { ignoredAssets: 0 };
  const asDataUrl = (asset: { bytes: Uint8Array; mime: string }) => `data:${asset.mime};base64,${uint8ToBase64(asset.bytes)}`;
  // TS 将 Uint8Array 标成 ArrayBufferLike（可能是 SharedArrayBuffer），拷贝独立 ArrayBuffer 再喂 Blob，
  // 与 inflatePngText 同款处理；顺带避免缩略图长期引用整包内存。
  const assetBlob = (asset: { bytes: Uint8Array; mime: string }) => {
    const owned = new Uint8Array(asset.bytes.byteLength);
    owned.set(asset.bytes);
    return new Blob([owned.buffer], { type: asset.mime });
  };
  const firstHit = async (paths: string[]) => {
    for (const p of paths) { const a = await pkg.readAsset(p); if (a) return a; }
    return null;
  };

  const iconUri = pickCardAssetUri(pkg.json, 'icon');
  if (iconUri && /^(data:image\/|https?:\/\/)/i.test(iconUri)) { out.cover = iconUri; used++; }
  else {
    const asset = (iconUri ? await pkg.resolveAsset(iconUri) : null) || await firstHit(charxIconCandidates(pkg));
    if (asset) {
      out.cover = (await makeCardCover(assetBlob(asset))) || asDataUrl(asset);
      used++;
    }
  }

  if (opts.wantBackground) {
    const bgUri = pickCardAssetUri(pkg.json, 'background');
    if (bgUri && /^(data:image\/|https?:\/\/)/i.test(bgUri)) { out.chatBackground = bgUri; used++; }
    else {
      const asset = (bgUri ? await pkg.resolveAsset(bgUri) : null) || await firstHit(charxBackgroundCandidates(pkg));
      if (asset) {
        const dataUrl = (await makeCardCover(assetBlob(asset), 1280)) || asDataUrl(asset);
        if (dataUrl.length <= CHAT_BG_DATAURL_MAX_CHARS) { out.chatBackground = dataUrl; used++; }
      }
    }
  }

  out.ignoredAssets = Math.max(0, declared.length - used);
  return out;
}

/** 渲染前消毒：去 script/iframe 等危险标签与 on* 事件、javascript: 链接。保留 style（状态栏靠它）。
 * 四〇九〇批加固（网上下载的卡=不可信输入，此 HTML 进的是主文档 DOM 非沙箱 iframe）：
 * ① base 必删——`<base href=攻击域>` 会改写整页相对 URL 解析基，连 `/assets/…` 的动态分块
 *   加载都被劫走（path-absolute 只取 base 的 origin）＝远程代码执行级，且 payload 不含
 *   "<script" 字样、恰好绕过沙箱分流那道闸；② noscript/xmp 等 raw-text 标签是 mXSS 变异源
 *   （序列化→再解析时内容能变身活标签），状态栏用不到，一并清；③ 协议闸补 vbscript:，
 *   href 再禁 data:（data:text/html 导航向量；图片 src 的 data:image 放行不误伤）。 */
export function sanitizeCardHtml(html: string): string {
  try {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll('script,iframe,object,embed,link,meta,form,base,noscript,noembed,xmp,plaintext,template').forEach((n) => n.remove());
    const all = tpl.content.querySelectorAll('*');
    all.forEach((el) => {
      for (const a of Array.from(el.attributes)) {
        if (/^on/i.test(a.name)) el.removeAttribute(a.name);
        else if (a.name === 'href' || a.name === 'src' || a.name === 'xlink:href') {
          if (/^\s*(javascript|vbscript):/i.test(a.value)) el.removeAttribute(a.name);
          else if (a.name === 'href' && /^\s*data:/i.test(a.value)) el.removeAttribute(a.name);
        }
      }
    });
    return tpl.innerHTML;
  } catch { return html.replace(/</g, '&lt;'); }
}
