/** Read displayable legacy attachment shapes without rewriting the stored message. */
export function displayMessageImages(value: unknown): string[] {
  if (value == null) return [];
  const rows = Array.isArray(value) ? value : [value];
  return rows.map((row) => {
    if (typeof row === 'string') return row;
    if (row && typeof row === 'object') {
      const image = row as { src?: unknown; url?: unknown; image_url?: { url?: unknown } };
      const src = image.src ?? image.url ?? image.image_url?.url;
      if (typeof src === 'string') return src;
    }
    // Leave the raw attachment visible in the single-message recovery card.
    throw new TypeError('这条消息的图片信息无法显示');
  }).filter(Boolean);
}
