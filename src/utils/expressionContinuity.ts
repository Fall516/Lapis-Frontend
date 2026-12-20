const STAGE_BLOCK_RE = /[（(]\s*([^（）()\n]{1,24})\s*[）)]/g;

function compact(value: unknown): string {
  return String(value || '').replace(/\s+/g, '').trim();
}

function genericStageKind(value: string): string {
  const text = compact(value);
  if (/^(?:先|忽然|又|稍微)?(?:顿了顿|顿了(?:一)?下|停顿了?(?:一会儿|一下|片刻)?|沉默了?(?:一会儿|一下|片刻)?)$/.test(text)) return 'pause';
  if (/^(?:轻轻|微微)?(?:愣|怔)了?(?:一)?下$/.test(text)) return 'startle';
  if (/^(?:轻轻|慢慢)?(?:吸|呼|吐)了?(?:一)?口气$/.test(text)) return 'breath';
  if (/^(?:轻轻|微微)?(?:眨了眨眼|垂下眼|垂了垂眼|抿了抿唇|歪了歪头)$/.test(text)) return `gesture:${text}`;
  return '';
}

/**
 * 人格/记忆原件只保留说了什么，不把无语义的舞台小动作当成“性格证据”回注。
 * 用户自己写的人设和聊天存档不在这里改动。
 */
export function stripGenericStageDirections(text: string): string {
  return String(text || '')
    .replace(STAGE_BLOCK_RE, (whole, inner: string) => genericStageKind(inner) ? '' : whole)
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
