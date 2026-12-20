// 模型分组与排序（一〇二六·用户要求）：
// 「拉取模型」等所有模型选择列表按厂商整齐分组——同一厂家放一起、按版本新→旧、
// 基础版在前 thinking 等变体紧随其后、同名不同渠道相邻；渠道前缀剥成小字副标签，
// 不再把「[Claude官方] [Custom-Line]」一层层叠在模型名前面。
// 厂商只看模型名本身（owned_by 只作兜底）：中转站的 owned_by 不可靠，
// 实测 [vertex逆次]gemini-* 被标成 owned_by=claude——按名归类 GPT 跟 GPT、Kimi 跟 Kimi。
// 发请求必须仍用原始 id：本模块只产展示数据，绝不改写 id。

export interface ModelEntry {
  id: string;
  owner?: string;
}

export interface ParsedModel {
  id: string;            // 原始 id，发请求用它
  owner?: string;
  channelTag: string;    // 剥下来的渠道前缀原文，如 'Custom-Line'；多段用 ' · ' 连
  cleanId: string;       // 剥渠道前缀/命名空间后的模型名
  vendor: string;        // 内部键 'claude' | 'openai' | ... | 'other'
  vendorLabel: string;   // 组标题 'Anthropic Claude' 等
  vendorTag: string;     // 短标 'Anthropic' 'Google'（连接卡片沿用方括号标）
  vendorNote: string;    // 组级一句说明（如「数字越大越新」），空串=没有
  family: string;        // 'opus' | 'flash' | '' 用于厂商内排序
  version: number[];     // [4,5]
  variantTags: string[]; // ['thinking','image','preview','mini','c','2k'...]
  hints: string[];       // 中文用途说明（短句）
  displayName: string;   // 干净显示名 'Claude Sonnet 4.5 Thinking'
  searchText: string;    // 原始id+干净名+渠道+厂商（小写），搜索用
  sortKey: string;       // 字典序排序键：厂商→系列→版本降序→变体→同名渠道
}

// ── 厂商表（顺序=显示顺序，常用在前）────────────────────────────
const VENDORS: ReadonlyArray<{
  key: string;
  label: string;
  tag: string;
  note?: string;
  match: RegExp;
}> = [
  { key: 'claude', label: 'Anthropic Claude', tag: 'Anthropic',
    note: 'Opus最强适合复杂推理·Sonnet均衡·Haiku最快最便宜；版本数字越大越新；thinking=先思考再回答，更慢更费额度但更严谨',
    match: /^(?:claude\b|anthropic\b)/i },
  { key: 'openai', label: 'OpenAI', tag: 'OpenAI',
    note: '数字越大越新；mini/轻量款更快更便宜；image/dall-e=生图、whisper/tts=语音、o系列=推理型',
    match: /^(?:gpt|chatgpt|codex|openai|o\d|dall[-_]?e|whisper|tts[-\d]|text-embedding|davinci|babbage|sora)/i },
  { key: 'google', label: 'Google Gemini', tag: 'Google',
    note: 'Pro高配·Flash快速便宜·Gemma开源轻量；image/imagen/veo=生图生视频；版本数字越大越新',
    match: /^(?:gemini|gemma|imagen|veo|palm|bard|learnlm|nano[-_]?banana)/i },
  { key: 'deepseek', label: 'DeepSeek', tag: 'DeepSeek', note: 'V/R数字越大越新；reasoner=推理型',
    match: /^deep[-_]?seek/i },
  { key: 'kimi', label: 'Kimi（月之暗面）', tag: '月之暗面', note: 'K2/K1.5等数字越大越新',
    match: /^(?:kimi|moonshot)/i },
  { key: 'glm', label: '智谱 GLM', tag: '智谱', note: '数字越大越新；cogview=生图',
    match: /^(?:glm|chatglm|zhipu|z\.ai|cogview|codegeex)/i },
  { key: 'qwen', label: '通义千问（阿里）', tag: '通义千问', note: '数字越大越新；vl=能看图',
    match: /^(?:qwen|qwq|qvq|tongyi|wanx)/i },
  { key: 'xai', label: 'xAI Grok', tag: 'xAI', note: '数字越大越新；imagine=生图',
    match: /^grok/i },
  { key: 'doubao', label: '豆包/Seed（字节）', tag: '字节豆包', note: 'seedream=生图',
    match: /^(?:doubao|seed|skylark|ark[-_])/i },
  { key: 'minimax', label: 'MiniMax', tag: 'MiniMax', note: 'hailuo=视频',
    match: /^(?:minimax|abab|hailuo)/i },
  { key: 'meta', label: 'Meta Llama', tag: 'Meta',
    match: /^(?:llama|meta[-_]|codellama)/i },
  { key: 'mistral', label: 'Mistral', tag: 'Mistral', note: 'codestral=代码向',
    match: /^(?:mistral|mixtral|codestral|ministral|pixtral)/i },
  { key: 'baidu', label: '文心（百度）', tag: '百度文心',
    match: /^(?:ernie|wenxin|文心)/i },
  { key: 'tencent', label: '混元（腾讯）', tag: '腾讯混元',
    match: /^hunyuan/i },
  { key: 'yi', label: '零一万物', tag: '零一万物',
    match: /^yi[-\d]/i },
  { key: 'step', label: '阶跃星辰', tag: '阶跃星辰',
    match: /^step[-\d]/i },
  { key: 'spark', label: '讯飞星火', tag: '讯飞星火',
    match: /^(?:spark|xinghuo)/i },
  { key: 'cohere', label: 'Cohere', tag: 'Cohere',
    match: /^(?:command|cohere)/i },
  { key: 'sensetime', label: '商汤', tag: '书生/商汤',
    match: /^(?:sensechat|sensenova|internlm|intern[-_]?s1)/i },
  { key: 'flux', label: 'Black Forest FLUX', tag: 'FLUX', note: '生图模型',
    match: /^flux[-\d.]/i },
  { key: 'midjourney', label: 'Midjourney', tag: 'Midjourney', note: '生图模型',
    match: /^(?:midjourney|mj[-_])/i },
  { key: 'stability', label: 'Stable Diffusion', tag: 'SD', note: '生图模型',
    match: /^(?:stable[-_]?diffusion|sdxl|sd[-_\d])/i },
];
const VENDOR_INDEX = new Map(VENDORS.map((v, i) => [v.key, i]));
export const OTHER_VENDOR = 'other';
export const OTHER_VENDOR_LABEL = '其他';

// Claude 官方自动别名本身不带 claude- 前缀（与 modelOwners.ts 的固定目录保持一致，
// 那边由测试逐字锁定；default/best 太通用，无 owner 证据时不抢认）。
const CLAUDE_BARE_ALIAS = /^(?:sonnet|haiku|opus|fable|opusplan)(?:\[1m\])?$/i;

// ── 渠道前缀剥离 ────────────────────────────────────────────────
// 中转站渠道前缀样式：半角[Custom-Line]、全角【k-个人】、【J2缓存按量】、[vertex逆次]、
// [满血Ais]、[aistudio量]、[0.025次]、[正向] 等，可能连着叠好几段；括号内容留原样做 channelTag。
const BRACKET_PREFIX = /^[[【(（][^\]】)）]{1,16}[\]】)）]\s*/;
// 括号前面还可能贴中转站品牌字（如「Relay[channel]gemini-…」）：先吃掉 CJK 品牌段再剥括号。
const CJK_BRAND_PREFIX = /^[一-龥]{2,6}(?=\s*[[【(（])/;
const CJK_VENDOR_HEAD = /^[一-龥]{1,6}(?=(?:claude|anthropic|gemini|gemma|imagen|veo|gpt|chatgpt|codex|grok|glm|chatglm|deepseek|kimi|moonshot|qwen|doubao|llama|mistral|hunyuan|ernie|minimax|abab|yi[-\d]|step[-\d]|spark|command|sensechat|internlm|flux|midjourney|sdxl|dall|whisper|tts|sora|seed|hailuo|zhipu|cogview|qwq|palm|bard)\b)/i;

export function stripChannelTag(id: string): { cleanId: string; channelTag: string } {
  let rest = String(id || '').trim();
  const tags: string[] = [];
  for (let i = 0; i < 6; i++) {
    const brand = CJK_BRAND_PREFIX.exec(rest);
    if (brand) { tags.push(brand[0]); rest = rest.slice(brand[0].length); continue; }
    const m = BRACKET_PREFIX.exec(rest);
    if (!m) break;
    const inner = m[0].replace(/^[[【(（]+/, '').replace(/[\]】)）]+\s*$/, '').trim();
    if (inner) tags.push(inner);
    const next = rest.slice(m[0].length);
    if (!next.trim()) break; // 整个 id 全是前缀就不剥了，保留原名兜底
    rest = next;
  }
  // 「Relay-gemini-3.1」这类无括号品牌字：CJK 短头直接贴着厂商词才剥（文心/混元本身就是厂商词，先行匹配不会走到这）
  const cjk = CJK_VENDOR_HEAD.exec(rest);
  if (cjk) { tags.push(cjk[0]); rest = rest.slice(cjk[0].length); }
  return { cleanId: rest.trim(), channelTag: tags.join(' · ') };
}

// ── 厂商识别：名字先行，owned_by 只兜底 ─────────────────────────
function vendorByName(cleanId: string): string {
  const m = cleanId.toLowerCase();
  for (const v of VENDORS) if (v.match.test(m)) return v.key;
  if (CLAUDE_BARE_ALIAS.test(m)) return 'claude';
  // 命名空间形式 openrouter 风：'anthropic/claude-sonnet-4'→取斜杠后重试
  const slash = m.lastIndexOf('/');
  if (slash > 0) {
    const tail = m.slice(slash + 1);
    for (const v of VENDORS) if (v.match.test(tail)) return v.key;
    if (CLAUDE_BARE_ALIAS.test(tail)) return 'claude';
  }
  return '';
}

const OWNER_VENDOR: Array<[RegExp, string]> = [
  [/claude|anthropic/i, 'claude'],
  [/codex|openai|gpt/i, 'openai'],
  [/gemini|gemma|google|bard|vertex|aistudio/i, 'google'],
  [/deepseek/i, 'deepseek'],
  [/kimi|moonshot/i, 'kimi'],
  [/glm|zhipu|z\.ai|chatglm/i, 'glm'],
  [/qwen|tongyi|aliyun|dashscope/i, 'qwen'],
  [/grok|xai/i, 'xai'],
  [/doubao|bytedance|volc|ark|seed/i, 'doubao'],
  [/minimax|abab|hailuo/i, 'minimax'],
  [/llama|meta/i, 'meta'],
  [/mistral|mixtral/i, 'mistral'],
  [/ernie|wenxin|baidu/i, 'baidu'],
  [/hunyuan|tencent/i, 'tencent'],
  [/yi[-\d ]|01ai/i, 'yi'],
];
function vendorByOwner(owner?: string): string {
  const o = String(owner || '').trim();
  if (!o) return '';
  for (const [re, key] of OWNER_VENDOR) if (re.test(o)) return key;
  return '';
}
/** owned_by 文本对应的厂商键（认不出→''）。display 层拿它判断 owner 与模型名是否打架。 */
export function ownerVendorKey(owner?: string): string {
  return vendorByOwner(owner);
}

// ── 系列/版本/变体解析 ─────────────────────────────────────────
// 从干净名里挑数字段做版本：连续点分或横杠数字都算；带前导0的4位段(0731)和8位日期算日期标签不算版本。
function extractVersion(cleanId: string): { version: number[]; rest: string } {
  const version: number[] = [];
  const rest = cleanId
    .replace(/\[[^\]]*\]/g, ' boxx ') // sonnet[1m] 这类官方标识不当版本号
    .replace(/\d{8}/g, ' datex ') // 20250929 这类快照日期不当版本号
    .replace(/\b0\d{3}\b/g, ' datex ') // 0731 这类月日标注不当版本号
    .replace(/\d+k\b/gi, ' sizek ') // 2k/4k 分辨率档位不当版本号
    .replace(/[v.]?(\d+)/gi, (_all, d: string) => { version.push(parseInt(d, 10)); return ' '; })
    .replace(/\bdatex\b/g, ' ');
  return { version, rest };
}

const VARIANT_RULES: Array<{ re: RegExp; tag: string; hint: string }> = [
  { re: /thinking|reasoning|(?:^|[-_\s])think(?:[-_\s]|$)/i, tag: 'thinking', hint: '思考版：先思考再回答，更慢更费额度但更严谨' },
  { re: /image|imagen|imagine|seedream|dall|draw|paint|绘|cogview/i, tag: 'image', hint: '生图模型（画图/出图用）' },
  { re: /preview|beta|alpha|experimental|exp[-_\d]|latest/i, tag: 'preview', hint: '预览/测试版，能力可能变动' },
  { re: /(?:^|[-_\s.])(?:mini|lite|nano|tiny|small|turbo|air)(?:[-_\s.]|$)/i, tag: 'mini', hint: '轻量款：更快更便宜' },
  { re: /audio|voice|speech|whisper|transcribe|asr|tts/i, tag: 'audio', hint: '语音相关（识别或合成）' },
  { re: /embed|rerank|moderation/i, tag: 'tool', hint: '技术用途（向量/排序/审核），不是对话模型' },
  { re: /video|veo|hailuo|wanx|sora/i, tag: 'video', hint: '视频生成' },
  { re: /search|online|联网/i, tag: 'search', hint: '联网搜索向' },
  { re: /\b\d{8}\b|\b0\d{3}\b|snapshot/i, tag: 'dated', hint: '日期快照版' },
  { re: /\[1m\]|[-_\s]1m\b|\b1mctx/i, tag: 'longctx', hint: '超长上下文档' },
  { re: /\b\d+k\b/i, tag: 'size', hint: '分辨率/规格档位' },
  { re: /instruct|chat[-_\s]|it\b/i, tag: 'chat', hint: '' },
  { re: /free/i, tag: 'free', hint: '免费档' },
  { re: /coder|code/i, tag: 'code', hint: '代码向' },
];
const SINGLE_LETTER_TAIL = /[-_\s]([a-z])$/i; // '-c' 这类渠道自编尾缀，原样亮出
const FAMILY_NOISE = new Set(['preview', 'latest', 'official', 'model', 'models', 'chat', 'instruct', 'it', 'base', 'the']);

// Claude 系列的用途说明（一〇二六用户点名：同模型好几款看不懂，要标差别）
const CLAUDE_FAMILY_HINT: Record<string, string> = {
  opus: '最强也最贵，适合复杂推理与长文',
  sonnet: '均衡款：智能和速度折中，日常够用',
  haiku: '最快最便宜，适合轻聊天',
  fable: '官方新系列（需账号开放）',
  opusplan: '官方组合：Opus 规划、Sonnet 执行',
};
const CLAUDE_ALIAS_HINT: Record<string, string> = {
  default: '套餐默认·官方自动选择',
  best: '最高能力档·官方自动选择（可能需用量额度）',
  fable: 'Fable·官方自动别名（需账号开放）',
  sonnet: 'Sonnet·官方自动别名（随官方升级）',
  haiku: 'Haiku·官方自动别名·快速',
  opus: 'Opus·官方自动别名（随官方升级）',
  'sonnet[1m]': 'Sonnet·超长上下文（Pro可能需用量额度）',
  'opus[1m]': 'Opus·超长上下文（Pro可能需用量额度）',
  opusplan: 'Opus规划+Sonnet执行·官方组合',
  'opusplan[1m]': 'Opus规划+Sonnet执行·超长上下文（Pro可能需用量额度）',
};
const FAMILY_HINT: Record<string, Record<string, string>> = {
  claude: CLAUDE_FAMILY_HINT,
  openai: {
    '': '通用对话；数字越大越新',
    codex: '代码向',
    image: '生图模型',
    sora: '视频生成',
  },
  google: {
    pro: '高配款',
    flash: '快速便宜款',
    gemma: '开源轻量',
    imagen: '生图模型',
    image: '生图模型',
    veo: '视频生成',
  },
  deepseek: { flash: '快速便宜款', reasoner: '深度推理型', r: '深度推理型', '': '通用对话' },
  kimi: { '': '长文本见长' },
  glm: { '': '通用对话', cogview: '生图模型' },
  xai: { imagine: '生图模型', '': '通用对话' },
  qwen: { vl: '能看图（视觉）', '': '通用对话' },
};

function familyOfVendor(_vendor: string, cleanId: string, variantTags: string[]): string {
  const low = cleanId.toLowerCase();
  const tail = low.slice(low.lastIndexOf('/') + 1);
  // 去掉厂商词：取名字里第一个字母 token 起的部分已经剥过厂商正则，简化成按 token 过一遍
  const tokens = tail.split(/[-_\s\[\]]+/).filter(Boolean);
  const variantSet = new Set(variantTags.map((t) => t.toLowerCase()));
  const kept: string[] = [];
  for (const t of tokens) {
    const tl = t.toLowerCase();
    if (/^v?\d[\d.]*$/.test(tl) || /^\d{8}$/.test(tl) || /^0\d{3}$/.test(tl)) continue; // 版本/日期（含 3.0、4.5）
    if (/^\d+[kmg]$/.test(tl)) continue; // 2k/4k 规格、1m 上下文
    if (variantSet.has(tl) || tl === 'image' || tl === 'thinking' || tl === 'mini' || tl === 'preview') continue;
    if (FAMILY_NOISE.has(tl)) continue;
    kept.push(tl);
  }
  // 第一个 token 是厂商名时扔掉
  const drop = new Set(['claude', 'anthropic', 'gpt', 'chatgpt', 'openai', 'gemini', 'deepseek', 'kimi', 'moonshot',
    'glm', 'chatglm', 'qwen', 'grok', 'doubao', 'llama', 'mistral', 'hunyuan', 'ernie', 'minimax', 'abab',
    'codex', 'tongyi', 'gemma', 'skylark', 'zhipu', 'bard', 'palm', 'wenxin', 'sensechat', 'midjourney']);
  while (kept.length && drop.has(kept[0])) kept.shift();
  return kept.join('-');
}

// 厂商内系列排序：旗舰/主力在前，生图语音等技术用途靠后，未知名排中间
const FAMILY_RANK: Record<string, Record<string, number>> = {
  claude: { opus: 0, sonnet: 1, haiku: 2, fable: 3, opusplan: 4 },
  openai: { '': 0, codex: 1 },
  google: { pro: 0, flash: 1, argon: 2, gemma: 6, imagen: 8, image: 8, veo: 8 },
  deepseek: { '': 0, flash: 1, reasoner: 2, r: 2 },
  xai: { '': 0, imagine: 8 },
  glm: { '': 0, cogview: 8 },
};
const IMAGE_AUDIO_RANK = 8;
function familyRankOf(vendor: string, family: string): number {
  const table = FAMILY_RANK[vendor];
  if (table && family in table) return table[family];
  if (family === '') return 0;
  if (/image|imagen|imagine|dall|veo|sora|wanx|hailuo|seedream|draw|paint|cogview|video/i.test(family)) return IMAGE_AUDIO_RANK;
  if (/audio|voice|whisper|tts|speech|embed|rerank|moderation/i.test(family)) return 9;
  return 5;
}

// ── 干净显示名 ─────────────────────────────────────────────────
const WORD_CASE: Record<string, string> = {
  claude: 'Claude', anthropic: 'Anthropic', sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku', fable: 'Fable',
  opusplan: 'OpusPlan', gemini: 'Gemini', gemma: 'Gemma', imagen: 'Imagen', imagine: 'Imagine', veo: 'Veo',
  gpt: 'GPT', chatgpt: 'ChatGPT', codex: 'Codex', openai: 'OpenAI', dall: 'DALL', e: 'E', whisper: 'Whisper',
  tts: 'TTS', sora: 'Sora', deepseek: 'DeepSeek', kimi: 'Kimi', moonshot: 'Moonshot', glm: 'GLM',
  chatglm: 'ChatGLM', zhipu: 'Zhipu', cogview: 'CogView', qwen: 'Qwen', qwq: 'QwQ', qvq: 'QVQ',
  tongyi: 'Tongyi', wanx: 'Wanx', grok: 'Grok', doubao: 'Doubao', seed: 'Seed', seedream: 'Seedream',
  skylark: 'Skylark', llama: 'Llama', codellama: 'CodeLlama', mistral: 'Mistral', mixtral: 'Mixtral',
  codestral: 'Codestral', ministral: 'Ministral', pixtral: 'Pixtral', hunyuan: 'Hunyuan', ernie: 'Ernie',
  wenxin: 'Wenxin', minimax: 'MiniMax', abab: 'Abab', hailuo: 'Hailuo', yi: 'Yi', step: 'Step',
  spark: 'Spark', xinghuo: 'Xinghuo', command: 'Command', cohere: 'Cohere', sensechat: 'SenseChat',
  sensenova: 'SenseNova', internlm: 'InternLM', flux: 'FLUX', midjourney: 'Midjourney', mj: 'MJ',
  sdxl: 'SDXL', sd: 'SD', palm: 'PaLM', bard: 'Bard', learnlm: 'LearnLM', flash: 'Flash', pro: 'Pro',
  mini: 'Mini', lite: 'Lite', nano: 'Nano', turbo: 'Turbo', thinking: 'Thinking', preview: 'Preview',
  image: 'Image', audio: 'Audio', video: 'Video', search: 'Search', free: 'Free', latest: 'Latest',
  beta: 'Beta', alpha: 'Alpha', argon: 'Argon', reasoner: 'Reasoner', vl: 'VL', max: 'Max', ultra: 'Ultra',
  sol: 'Sol', terra: 'Terra', luna: 'Luna', default: 'Default', best: 'Best', text: 'Text', embedding: 'Embedding',
  rerank: 'Rerank', moderation: 'Moderation', realtime: 'Realtime', air: 'Air', chat: 'Chat', instruct: 'Instruct',
  stable: 'Stable', diffusion: 'Diffusion', ark: 'Ark', banana: 'Banana', large: 'Large', xlarge: 'XLarge',
};
function prettyToken(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  const low = t.toLowerCase();
  if (WORD_CASE[low]) return WORD_CASE[low];
  if (/^v?\d/.test(t)) return t; // 版本数字原样
  if (/^[a-z]$/.test(t)) return t.toUpperCase(); // 单字母尾缀 -c → C
  if (t.length <= 3 && /^[a-z]+$/.test(t)) return t.toUpperCase(); // vl/tts 类短词
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export function prettyModelName(cleanId: string): string {
  const s = String(cleanId || '').trim();
  if (!s) return '';
  // 「sonnet[1m]」这类 id 自带的方括号尾巴是官方标识不是渠道前缀，留原位显示
  const keptBrackets: string[] = [];
  const core = s.replace(/\[[^\]]*\]/g, (b) => { keptBrackets.push(b); return ' '; });
  const parts: string[] = [];
  for (const seg of core.split(/[-_\s]+/)) {
    if (!seg) continue;
    // 段内可能粘着字母+数字（v4、o3、4o、2k）
    const sub = seg.split(/(?<=[a-zA-Z])(?=\d)|(?<=\d)(?=[a-zA-Z])/).map(prettyToken).join('');
    parts.push(sub);
  }
  // 连续纯数字段按「版本」用点连起来：Opus 5 5 → Opus 5.5；Gemini 3 1 → Gemini 3.1
  const merged: string[] = [];
  for (const p of parts) {
    if (/^\d+$/.test(p) && merged.length && /^\d+$/.test(merged[merged.length - 1])) merged[merged.length - 1] += `.${p}`;
    else merged.push(p);
  }
  return [...merged, ...keptBrackets].join(' ');
}

// ── 主解析 ─────────────────────────────────────────────────────
export function parseModelId(id: string, owner?: string): ParsedModel {
  const raw = String(id || '').trim();
  const { cleanId, channelTag } = stripChannelTag(raw);
  const name = cleanId || raw;
  const vendor = vendorByName(name) || vendorByOwner(owner) || OTHER_VENDOR;
  const meta = VENDORS.find((v) => v.key === vendor);
  const { version } = extractVersion(name.toLowerCase());
  const variantTags: string[] = [];
  const hints: string[] = [];
  const low = name.toLowerCase();
  for (const rule of VARIANT_RULES) {
    if (rule.re.test(low) && !variantTags.includes(rule.tag)) {
      variantTags.push(rule.tag);
      if (rule.hint && !hints.includes(rule.hint)) hints.push(rule.hint);
    }
  }
  const singleTail = SINGLE_LETTER_TAIL.exec(low);
  if (singleTail && !variantTags.includes(singleTail[1])) {
    // '-c' 尾缀：渠道自编变体，原样亮出来跟兄弟渠道区分
    variantTags.push(singleTail[1]);
    hints.push(`「${singleTail[1].toUpperCase()}」渠道自编尾缀（同系列变体）`);
  }
  const family = familyOfVendor(vendor, name, variantTags);
  let fhint: string | undefined = (vendor === 'claude' ? CLAUDE_ALIAS_HINT[low] : undefined) || FAMILY_HINT[vendor]?.[family];
  // 已有生图/语音等能力标签时，「通用对话」这类兜底家族说明是误导，跳过
  if (fhint && /通用对话|长文本/.test(fhint) && variantTags.some((t) => ['image', 'audio', 'video', 'tool', 'code'].includes(t))) fhint = undefined;
  if (fhint && variantTags.includes('image') && /生图/.test(fhint)) fhint = undefined; // 变体标签已说生图，家族说明不重复
  if (fhint && !hints.includes(fhint)) hints.unshift(fhint); // 家族说明放最前
  const displayName = prettyModelName(name) || name;
  // 排序键：厂商序 | 系列序 | 版本降序(每段999999-n) | 变体(基础0/thinking1/其他2) | 干净名 | 渠道
  const vIdx = VENDOR_INDEX.get(vendor) ?? VENDORS.length;
  const fRank = familyRankOf(vendor, family);
  const verKey = [0, 1, 2, 3].map((i) => (i < version.length ? String(999999 - version[i]).padStart(6, '0') : 'zzzzzz')).join('.');
  const variantRank = variantTags.length === 0 ? 0 : (variantTags.includes('thinking') ? 1 : 2);
  // \x01 终止符：让 'gemini-3.8-flash' 排在 'gemini-3.8-flash-c' 前（'-'比'|'小会破坏前缀序）
  const sortKey = `${String(vIdx).padStart(2, '0')}|${String(fRank).padStart(2, '0')}|${family}|${verKey}|${variantRank}|${low}\x01|${channelTag.toLowerCase()}\x01`;
  const searchText = [raw, name, channelTag, meta?.label || '', displayName].join(' ').toLowerCase();
  return {
    id: raw, owner, channelTag, cleanId: name, vendor,
    vendorLabel: meta?.label || OTHER_VENDOR_LABEL,
    vendorTag: meta?.tag || OTHER_VENDOR_LABEL,
    vendorNote: meta?.note || '',
    family, version, variantTags, hints, displayName, searchText, sortKey,
  };
}

export function compareParsedModel(a: ParsedModel, b: ParsedModel): number {
  return a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0;
}

export interface ModelGroup {
  vendor: string;
  vendorLabel: string;
  vendorNote: string;
  items: ParsedModel[];
}

/** 去重→解析→排序→按厂商连续分组。同名不同渠道天然相邻（sortKey 末尾是渠道）。 */
export function groupModels(entries: Iterable<ModelEntry | string>): ModelGroup[] {
  const seen = new Set<string>();
  const parsed: ParsedModel[] = [];
  for (const e of entries) {
    const id = typeof e === 'string' ? e : e.id;
    const owner = typeof e === 'string' ? undefined : e.owner;
    const key = String(id || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    parsed.push(parseModelId(key, owner));
  }
  parsed.sort(compareParsedModel);
  const groups: ModelGroup[] = [];
  for (const p of parsed) {
    const last = groups[groups.length - 1];
    if (last && last.vendor === p.vendor) last.items.push(p);
    else groups.push({ vendor: p.vendor, vendorLabel: p.vendorLabel, vendorNote: p.vendorNote, items: [p] });
  }
  return groups;
}

export interface ModelPickItem {
  id: string;          // 原始 id（选中/发请求用）
  name: string;        // 干净显示名
  vendorLabel: string; // 厂商组标题（渲染时相邻同厂商只显示一次）
  vendorNote: string;
  sub: string;         // 小字副标签：渠道 + 用途说明
  title: string;       // hover：原始 id
}

/** 给 RolePickerModal/ModelEffortPickerModal 用的已排序选项；id 保持原始，显示归显示。 */
export function modelPickOptions(entries: Iterable<ModelEntry | string>): ModelPickItem[] {
  return groupModels(entries).flatMap((g) => g.items.map((p) => ({
    id: p.id,
    name: p.displayName,
    vendorLabel: p.vendorLabel,
    vendorNote: p.vendorNote,
    sub: [p.channelTag ? `渠道 ${p.channelTag}` : '', ...p.hints].filter(Boolean).join(' · '),
    title: p.id,
  })));
}
