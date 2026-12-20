import { useAppStore } from '../stores/appStore';
import { cacheBreakpointSupported, ensureCacheProbe } from './cacheProbe';
import { isDeepSeekConnection } from '../../shared/deepseekCachePolicy.mjs';

export interface ApiRelayConn {
  baseUrl: string;
  apiKey: string;
  model: string;
  apiBillingMode?: 'token' | 'request';
  anthropicCache?: boolean;
}

export interface ApiRelayEconomyFields {
  apiBillingMode?: 'token' | 'request';
  apiStablePrefixCache?: true;
}

function normalizedBase(baseUrl: string): string {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

/**
 * relay-complete 的统一计费分流：
 * - 订阅桥接不属于 API 计费，完全不加这些字段；
 * - 老连接/未知连接按 request 解释，保持原质量且不探测缓存；
 * - 只有明确 token 且探针已确认支持 cache_control，才允许服务端复用稳定前缀。
 *
 * 此函数只附加计费/缓存元数据，不裁历史、不改 maxTokens、不改变游戏轮数。
 */
export function apiRelayEconomyFields(conn: ApiRelayConn | null | undefined): ApiRelayEconomyFields {
  if (!conn?.baseUrl || !conn?.apiKey || !conn?.model) return {};
  if (/:8787(?:\/|$)/.test(normalizedBase(conn.baseUrl))) return {};

  const all = useAppStore.getState().apiConnections || [];
  const candidates = all.filter((c) => normalizedBase(c.baseUrl) === normalizedBase(conn.baseUrl) && c.apiKey === conn.apiKey);
  const stored = candidates.find((c) => c.model === conn.model) || candidates[0];
  const mode = conn.apiBillingMode === 'token'
    ? 'token'
    : conn.apiBillingMode === 'request'
      ? 'request'
      : stored?.billingMode === 'token' ? 'token' : 'request';
  if (mode === 'request') return { apiBillingMode: 'request' };

  const cacheConn = { baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model };
  const cacheDisabled = conn.anthropicCache === false || stored?.anthropicCache === false;
  // DeepSeek uses its own automatic prefix cache and OpenAI-compatible wire;
  // Anthropic cache_control probes are unsupported/noisy on that endpoint.
  const deepSeek = isDeepSeekConnection(cacheConn);
  if (!cacheDisabled && !deepSeek) ensureCacheProbe(cacheConn);
  return {
    apiBillingMode: 'token',
    ...(!cacheDisabled && !deepSeek && cacheBreakpointSupported(cacheConn) === true ? { apiStablePrefixCache: true as const } : {}),
  };
}
