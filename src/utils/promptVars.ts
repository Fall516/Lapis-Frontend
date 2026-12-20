// 提示词占位符(VCPToolBox Agent-TVS 精神)：在人设/提示里写 {{char}}、{{user}} 等，发送时替换成真值。
// ⚠️ 只替换"稳定"变量(角色名/用户名)——它们不随时间变，替换后文本仍可安全进 1 小时缓存前缀，不破坏缓存。
// 当前时间这类"会变"的量本就由动态记忆层单独注入，不放这里(否则缓存会失效)。
export interface VarCtx { charName?: string; userName?: string }

export function substituteVars(text: string, ctx: VarCtx): string {
  if (!text || text.indexOf('{{') < 0) return text;
  const char = (ctx.charName || '').trim();
  const user = (ctx.userName || '').trim() || '你';
  return text
    .replace(/\{\{\s*(char|char_name|角色名|角色)\s*\}\}/gi, char)
    .replace(/\{\{\s*(user|user_name|用户名|用户)\s*\}\}/gi, user);
}
