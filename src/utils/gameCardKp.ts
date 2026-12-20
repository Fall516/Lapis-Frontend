import type { ApiConnection, Role } from '../stores/appStore';
import type { Conn } from '../stores/gameCardStore';

export const GAME_CARD_DEFAULT_SUB_MODEL = 'claude-opus-4-6';
const GAME_CARD_REASONING_MODEL_RE = /(?:reasoner|reasoning|thinking|deepseek[\w.-]*(?:r1|pro)|^o[134](?:[-.]|$))/i;

type SubscriptionService = { baseUrl?: string; apiKey?: string };

function usableApiConnection(c: ApiConnection | undefined): c is ApiConnection {
  return !!(c?.baseUrl && c?.apiKey);
}

/**
 * Claude 官方域名若不经本机桥接，就无法证明请求走了用户指定的静态出口。
 * 这类直连 API 不准被游戏卡（包括老存档中的 connection id）拿来发请求；
 * 用户保存的 :8787 官方订阅连接仍照常可选，由桥接硬保险丝接管。
 */
export function isDirectClaudeOfficialEndpoint(baseUrl: string | undefined): boolean {
  try {
    const u = new URL(String(baseUrl || ''));
    const host = u.hostname.toLowerCase();
    return u.port !== '8787' && (host === 'api.anthropic.com' || host === 'anthropic.com' || host === 'claude.ai' || host.endsWith('.claude.ai'));
  } catch { return false; }
}

/** 游戏卡 KP 只认用户自己保存的可安全出站连接；不读取全局系统AI，也不借用任何角色的通道。 */
export function selectableGameCardKpConnections(apiConnections: ApiConnection[]): ApiConnection[] {
  return apiConnections.filter((c) => usableApiConnection(c) && !isDirectClaudeOfficialEndpoint(c.baseUrl));
}

/** 每张卡保存的是连接 id；真正开局/续局时再从当前连接表取最新地址、密钥与模型。 */
export function resolveGameCardKpConn(connectionId: string, apiConnections: ApiConnection[]): Conn | null {
  const c = apiConnections.find((x) => x.id === connectionId);
  if (!usableApiConnection(c) || isDirectClaudeOfficialEndpoint(c.baseUrl)) return null;
  return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: c.model };
}

/** 推理模型先花 token 思考；2000 的旧帽会把 deepseek-v4-pro 正文全部挤没。 */
export function gameCardKpMaxTokens(model?: string): number {
  return GAME_CARD_REASONING_MODEL_RE.test(String(model || '')) ? 8192 : 2000;
}

/**
 * 一〇二六批：预设 openai_max_tokens 对 KP 输出上限的覆盖。
 * 酒馆预设的 max_tokens 是用户写的"单次回复该有多长"（1400字小剧场类规则就靠它喂得动）。
 * 只收正整数（字符串数字也认——导入原值不做暗改，非法值一律回落调用方旧默认）；
 * 夹到 [256, 32000]；推理模型仍保 8192 思考地板，取两者较大。
 */
export function gameCardKpPresetMaxTokens(presetMaxTokens: unknown, model?: string): number | null {
  const n = Number(presetMaxTokens);
  if (!Number.isInteger(n) || n <= 0) return null;
  const clamped = Math.min(32000, Math.max(256, n));
  return GAME_CARD_REASONING_MODEL_RE.test(String(model || '')) ? Math.max(clamped, 8192) : clamped;
}

/**
 * 游戏卡比普通后台生成重。调用方显式传了耐心就逐字尊重；自动档下普通通道沿用
 * 75/90 秒，推理模型放到 180 秒，并通过 relay-complete 的 patienceMs 同步抬高服务端超时闸。
 */
export function gameCardKpTimeoutMs(conn: { baseUrl?: string; model?: string }, configuredSec = 0): number {
  const manual = Math.floor(Number(configuredSec) || 0);
  if (manual > 0) return Math.min(300, Math.max(15, manual)) * 1000;
  const normal = /:8787(\/|$)/.test(String(conn.baseUrl || '')) ? 90000 : 75000;
  return GAME_CARD_REASONING_MODEL_RE.test(String(conn.model || '')) ? Math.max(normal, 180000) : normal;
}

/**
 * 只解析「同行角色本人」的反应通道；绝不能拿来当游戏卡 KP。
 * 浏览器仍只请求本机 /api/relay-complete；生产服务端再把 :8787 请求交给带静态 IP
 * 保险丝的订阅桥接，前端不会直接访问 Claude。
 */
export function resolveGameCardRoleConn(
  role: Role | undefined,
  subscriptionService: SubscriptionService,
  apiConnections: ApiConnection[],
  defaultSubscriptionModel = GAME_CARD_DEFAULT_SUB_MODEL,
): Conn | null {
  if (!role) return null;
  if (role.transportMode === 'A') {
    if (!subscriptionService.baseUrl || !subscriptionService.apiKey) return null;
    return {
      baseUrl: subscriptionService.baseUrl,
      apiKey: subscriptionService.apiKey,
      model: role.subModel || defaultSubscriptionModel,
    };
  }
  const c = apiConnections.find((x) => x.id === role.connectionId);
  if (!usableApiConnection(c)) return null;
  return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.model || c.model };
}
