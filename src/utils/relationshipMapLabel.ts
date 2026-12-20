/** 五五九〇批·关系网连线标签（纯函数，供页面与契约共用）。 */

/** 取首句并夹到 max 字，给连线药丸用。空输入→空串。 */
export function clipRelationPhrase(text: string, max = 10): string {
  const s = String(text || '').trim();
  if (!s) return '';
  const first = s.split(/[。！？!?\n；;]/)[0]?.trim() || s;
  return first.length <= max ? first : `${first.slice(0, max)}…`;
}

/** 连线标签：手填关系优先，否则用已形成的相处认识首句。两空=不画药丸。 */
export function spokeRelationLabel(legacy: string, summary = ''): string {
  const hand = String(legacy || '').trim();
  if (hand) return clipRelationPhrase(hand, 10);
  return clipRelationPhrase(summary, 10);
}
