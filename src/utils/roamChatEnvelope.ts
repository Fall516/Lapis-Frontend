/** 只解开误串入聊天的完整 message 信封；不执行活动、不解析命名附件。 */
export function unwrapRoamChatEnvelope(value: string): string {
  let source = String(value || '').trim();
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(source);
  if (fence) source = fence[1].trim();
  if (!source.startsWith('{') || !source.endsWith('}')) return value;
  try {
    const parsed = JSON.parse(source);
    if (!parsed || Object.keys(parsed).some((k) => !['actions', 'encore'].includes(k)) || !Array.isArray(parsed.actions) || !parsed.actions.length) return value;
    if (!parsed.actions.every((a: any) => a && a.type === 'message' && typeof a.content === 'string' && Object.keys(a).every((k) => ['type', 'content'].includes(k)))) return value;
    return parsed.actions.map((a: { content: string }) => a.content).join('\n\n');
  } catch { return value; }
}
