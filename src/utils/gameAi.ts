// 小游戏的「系统AI通道」解析：凡是**非角色本人说话**的系统性生成（KP叙事编排、论坛冒泡编排、
// 发牌/世界叙述这类），一律优先走用户在 设置→系统AI 配的通道；没配 → 返回 null，调用方回退原行为。
// 角色本人的台词/反应永远走各自角色通道，不经过这里。
import { resolveSystemAiConn } from './summaryGen';
export { apiRelayEconomyFields } from './apiBillingEconomy';

export interface GameConn {
  baseUrl: string;
  apiKey: string;
  model: string;
  apiBillingMode?: 'token' | 'request';
  anthropicCache?: boolean;
}

/** 系统AI通道 → 对局通用 Conn（modelOverride 优先）。没配返回 null。 */
export function systemGameConn(): GameConn | null {
  const c = resolveSystemAiConn();
  if (!c) return null;
  return {
    baseUrl: c.baseUrl,
    apiKey: c.apiKey,
    model: c.modelOverride || c.model,
    ...(c.apiBillingMode ? { apiBillingMode: c.apiBillingMode } : {}),
    ...(c.anthropicCache === false ? { anthropicCache: false } : {}),
  };
}
