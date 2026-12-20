import type { GptReasoningEffort } from '../stores/appStore';
import { ownerVendorKey, parseModelId, prettyModelName, stripChannelTag } from './modelGrouping.ts';

// 订阅模型 → 平台标注（2026-07-11 用户点名"模型名一样认不出哪个平台"）。
// 数据源=桥接 /v1/models 的 owned_by（codex/claude/gemini/agy/antigravity），经 /api/relay-models 的 owners 字段带回。
// 中转站一般不带 owned_by → owners 为空 → 界面不显示标注，零影响。
export const OWNER_LABEL: Record<string, string> = {
  codex: 'GPT订阅',
  claude: 'Claude官方',
  gemini: 'Gemini',
  agy: 'agy拼车',
  antigravity: 'Antigravity',
};
export function ownerLabel(owner?: string): string {
  return owner ? (OWNER_LABEL[owner] || owner) : '';
}

// Claude Code官方选择（2026-09-20按官方model-config）：
// - 别名受CLI版本、供应商和账号权限影响；没有实际解析证据时不展示猜测的版本号。
// - 方括号1m是CLI模型标识的一部分；Pro可能需要另购usage credits，界面只列出、不默认替用户开启。
export const CLAUDE_OFFICIAL_ALIAS_IDS = [
  'default', 'best', 'fable', 'sonnet', 'haiku', 'opus',
  'sonnet[1m]', 'opus[1m]', 'opusplan', 'opusplan[1m]',
] as const;

// 手工同步的公开固定目录，不是账号可用性探测；新增公开版本并保留既有固定选择。
// Mythos为邀请制安全研究项目，不混进普通订阅列表。
export const CLAUDE_OFFICIAL_PINNED_IDS = [
  'claude-fable-5-1',
  'claude-fable-5',
  'claude-opus-5',
  'claude-opus-4-8',
  'claude-opus-4-7',
  'claude-opus-4-6',
  'claude-opus-4-5-20251101',
  'claude-sonnet-5',
  'claude-sonnet-4-6',
  'claude-sonnet-4-5-20250929',
  'claude-haiku-4-5-20251001',
] as const;

const CLAUDE_OFFICIAL_ALIASES = new Set<string>(CLAUDE_OFFICIAL_ALIAS_IDS);
export function isClaudeOfficialModelId(modelId?: string): boolean {
  const id = String(modelId || '').trim().toLowerCase();
  return id.startsWith('claude') || CLAUDE_OFFICIAL_ALIASES.has(id);
}

const CLAUDE_ALIAS_LABELS: Record<string, string> = {
  default: '套餐默认（官方自动选择）',
  best: '最高能力（官方自动选择；可能需用量额度）',
  fable: 'Fable（官方自动别名；需账号开放，可能需用量额度）',
  sonnet: 'Sonnet（官方自动别名）',
  haiku: 'Haiku（官方自动别名·快速）',
  opus: 'Opus（官方自动别名）',
  'sonnet[1m]': 'Sonnet · 1M上下文（官方自动别名；Pro可能需用量额度）',
  'opus[1m]': 'Opus · 1M上下文（官方自动别名；Pro可能需用量额度）',
  opusplan: '规划 Opus / 执行 Sonnet（官方自动组合）',
  'opusplan[1m]': '规划 Opus / 执行 Sonnet · 1M（官方自动组合；Pro可能需用量额度）',
};

const CLAUDE_PINNED_LABELS: Record<string, string> = {
  'claude-fable-5-1': 'Fable 5.1（固定版本·需账号开放，可能需用量额度）',
  'claude-fable-5': 'Fable 5（固定版本·需账号开放）',
  'claude-opus-5': 'Opus 5（固定版本）',
  'claude-opus-4-8': 'Opus 4.8（固定版本）',
  'claude-opus-4-7': 'Opus 4.7（固定版本）',
  'claude-opus-4-6': 'Opus 4.6（固定版本）',
  'claude-opus-4-5-20251101': 'Opus 4.5 · 2025-11-01快照（固定版本）',
  'claude-sonnet-5': 'Sonnet 5（固定版本）',
  'claude-sonnet-4-6': 'Sonnet 4.6（固定版本）',
  'claude-sonnet-4-5-20250929': 'Sonnet 4.5 · 2025-09-29快照（固定版本）',
  'claude-haiku-4-5-20251001': 'Haiku 4.5 · 2025-10-01快照（固定版本）',
};

/** 给人看的Claude名称；真实请求仍始终使用原modelId，绝不拿显示文案当路由键。 */
export function claudeModelLabel(modelId?: string): string {
  const id = String(modelId || '').trim().toLowerCase();
  if (!id) return '';
  if (CLAUDE_ALIAS_LABELS[id]) return CLAUDE_ALIAS_LABELS[id];
  if (CLAUDE_PINNED_LABELS[id]) return CLAUDE_PINNED_LABELS[id];
  // 手填的未来Claude固定ID仍给出可读大小写，但不猜它的套餐可用性。
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-(\d{8}))?$/.exec(id);
  if (!m) return modelId || '';
  const family = m[1].charAt(0).toUpperCase() + m[1].slice(1);
  const version = `${m[2]}${m[3] ? `.${m[3]}` : ''}`;
  const date = m[4] ? ` · ${m[4].slice(0, 4)}-${m[4].slice(4, 6)}-${m[4].slice(6)}快照` : '';
  return `${family} ${version}${date}（固定版本）`;
}

// 静态推断：不用拉取，从模型名本身认出它属于哪家平台/公司（2026-07-11 用户点名"要自动显示在前面"）。
// 中转站的模型也适用（gpt/claude/gemini/glm/deepseek…名字都带家门）。认不出→返回空串→界面不显示，零误标。
// 一〇二六：识别逻辑整体迁到 modelGrouping（剥多层渠道前缀+全角括号+厂商表），短标沿用用户认可的旧文案。
const SHORT_TAG: Record<string, string> = {
  openai: 'OpenAI', claude: 'Anthropic', google: 'Google', glm: '智谱', deepseek: 'DeepSeek',
  qwen: '通义千问', kimi: '月之暗面', xai: 'xAI', meta: 'Meta', doubao: '字节豆包', tencent: '腾讯混元',
  baidu: '百度文心', mistral: 'Mistral', yi: '零一万物', minimax: 'MiniMax', spark: '讯飞星火',
  cohere: 'Cohere', step: '阶跃星辰', sensetime: '书生/商汤', flux: 'FLUX', midjourney: 'Midjourney',
  stability: 'SD',
};
export function platformOf(modelId?: string): string {
  const vendor = parseModelId(String(modelId || '')).vendor;
  return SHORT_TAG[vendor] || '';
}
// 平台标（2026-07-12 用户定稿v2）：**方括号扩起来放最前面**，如「[OpenAI]」；认不出返回空串。
export function platformTag(modelId?: string, owner?: string): string {
  const tag = ownerLabel(owner) || platformOf(modelId);
  return tag ? `[${tag}]` : '';
}
// 组合显示名（一〇二六用户要求去叠前缀，覆盖2026-07-12 定稿v2的"[平台]  模型名"）：
// "厂商 · 干净名"——渠道前缀剥成小字，owned_by 不可靠时按模型名认厂商。
export function modelDisplay(modelId?: string, owner?: string): string {
  const m = String(modelId || '').trim();
  if (!m) return '';
  const p = parseModelId(m, owner);
  // 完整claude-* ID也可能来自中转站/AGY；只有bridge明确给owner=claude且名字真属claude，或本身是官方专用别名，
  // 才标“Claude官方”。一〇二六：中转站 owned_by 不可靠（vertex的gemini被标claude），名字与owner冲突时按名字认。
  const claudeOfficial = (owner === 'claude' && p.vendor === 'claude') || CLAUDE_OFFICIAL_ALIASES.has(p.cleanId.toLowerCase());
  const shown = claudeOfficial ? claudeModelLabel(p.cleanId) : p.displayName;
  const ownerVendor = ownerVendorKey(owner);
  const ownerTag = ownerVendor && ownerVendor !== p.vendor ? '' : ownerLabel(owner);
  const tag = ownerTag || (p.vendor === 'other' ? '' : p.vendorTag);
  const chan = p.channelTag ? `（渠道 ${p.channelTag}）` : '';
  return tag ? `${tag} · ${shown}${chan}` : `${shown}${chan}`;
}

/** 选择器里额外保留真实ID，避免友好名称反过来让用户不知道实际发给CLI的是什么。 */
export function modelPickerDisplay(modelId?: string, owner?: string): string {
  const m = String(modelId || '').trim();
  const shown = modelDisplay(m, owner);
  if (!shown) return '';
  const clean = stripChannelTag(m).cleanId || m;
  return (owner === 'claude' || CLAUDE_OFFICIAL_ALIASES.has(clean.toLowerCase())) ? `${shown} · ${m}` : shown;
}

/** 聊天输入区只显示短的人类可读名；真实固定 ID 仍完整保留在模型选择器里。 */
export function chatModelLabel(modelId?: string): string {
  const full = String(modelId || '').trim();
  if (!full) return '选模型';
  // 一〇二六：先剥渠道前缀——胶囊上不再出现「[vertex逆次]gemini…」这种渠道原文
  const raw = stripChannelTag(full).cleanId || full;
  const thinking = /-thinking$/i.test(raw);
  const id = raw.replace(/-thinking$/i, '').toLowerCase();
  const suffix = thinking ? ' · thinking' : '';
  const gpt56 = /^gpt-5\.6-(sol|terra|luna)$/.exec(id);
  if (gpt56) return `${gpt56[1].charAt(0).toUpperCase()}${gpt56[1].slice(1)}${suffix}`;
  const gpt = /^gpt-(\d+(?:\.\d+)?)(?:-(mini))?$/.exec(id);
  if (gpt) return `GPT ${gpt[1]}${gpt[2] ? ' Mini' : ''}${suffix}`;
  if (isClaudeOfficialModelId(id)) {
    return claudeModelLabel(id)
      .replace(/（固定版本(?:·需账号开放)?）/g, '')
      .replace(/（自动最新版[^）]*）/g, '（自动）')
      .replace(/（固定版本[^）]*）/g, '')
      .trim();
  }
  const friendly = prettyModelName(raw.replace(/^.*\//, ''));
  return friendly.slice(0, 26) || '选模型';
}

export const GPT_REASONING_EFFORT_OPTIONS: ReadonlyArray<{
  value: GptReasoningEffort | undefined;
  label: string;
  compactLabel: string;
}> = [
  { value: undefined, label: '自动 / 沿用', compactLabel: '自动' },
  { value: 'low', label: '低', compactLabel: '低' },
  { value: 'medium', label: '中', compactLabel: '中' },
  { value: 'high', label: '高', compactLabel: '高' },
  { value: 'xhigh', label: '额外高', compactLabel: '额外高' },
];

/** 推理强度是模型选择的一部分；undefined 继续兼容旧角色和桥接默认值。 */
export function gptReasoningEffortLabel(effort?: GptReasoningEffort): string {
  return GPT_REASONING_EFFORT_OPTIONS.find((option) => option.value === effort)?.compactLabel || '自动';
}

/** 只负责组合显示，不参与真实模型ID或Provider路由。 */
export function chatModelWithEffortLabel(modelId?: string, effort?: GptReasoningEffort): string {
  return `${chatModelLabel(modelId)} · ${gptReasoningEffortLabel(effort)}`;
}
