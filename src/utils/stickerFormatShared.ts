// 双端纯格式合同。保存批注及不可变图片引用，后续不重复发送视觉附件。
export interface Sticker {
  id: string;
  name: string;
  description: string;
  meaning: string;
  favorite: boolean;
  createdAt: number;
  recognitionId?: string;
  recognitionMessageId?: string;
  recognitionClaimedAt?: number;
  userNote?: string;
  userNoteUpdatedAt?: number;
}
export const STICKER_FILE_RE = /^[a-f0-9]{32}\.(?:png|jpg|webp|gif)$/;
export function stickerImageUrl(id: string): string { return `/sticker-image/${id}`; }
export function stickerLabel(value: string): string {
  return String(value || '').replace(/[\[\]\r\n|]/g, ' ').replace(/\s+/g, ' ').trim();
}
export function stickerMarkup(sticker: Sticker): string {
  return `![${stickerLabel([sticker.meaning, sticker.description, sticker.userNote ? `我的说明：${sticker.userNote}` : ''].filter(Boolean).join('；')) || stickerLabel(sticker.name)}](${stickerImageUrl(sticker.id)})`;
}
export type StickerPart = { type: 'text'; text: string } | { type: 'sticker'; id: string; alt: string; src: string };
export function splitStickerContent(text: string): StickerPart[] {
  const parts: StickerPart[] = [];
  // 图片与链接两种 Markdown 形态都渲染成图：模型偶尔把 ![...] 写成 [...]，链接形态同样是贴纸引用，
  // 不应露成“一串代码+文字描述”。服务端测试按本文件内容核验前端指纹，改此处须同步 STICKER_FORMAT_BUILD_KEY。
  const re = /!?\[([^\]\r\n]{0,1200})\]\(\/sticker-image\/([a-f0-9]{32}\.(?:png|jpg|webp|gif))\)/g;
  let last = 0;
  for (const match of text.matchAll(re)) {
    const at = match.index!;
    if (at > last) parts.push({ type: 'text', text: text.slice(last, at) });
    parts.push({ type: 'sticker', id: match[2], alt: match[1], src: stickerImageUrl(match[2]) });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}
// 本轮只提供有界候选，完整库仍保留；匹配批注的中文词组/英文词，收藏作为同分优先项。
export function buildStickerContext(stickers: Sticker[], query = ''): string {
  const terms = [...new Set((query.toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]{2,}/g) || [])
    .flatMap((term) => /[\u3400-\u9fff]/.test(term) ? Array.from({ length: term.length - 1 }, (_, i) => term.slice(i, i + 2)) : [term]))];
  const score = (s: Sticker) => terms.reduce((n, t) => n + (`${s.name} ${s.meaning} ${s.description} ${s.userNote || ''}`.toLowerCase().includes(t) ? 10 : 0), s.favorite ? 1 : 0);
  const ready = stickers.filter((s) => s.meaning && s.description && STICKER_FILE_RE.test(s.id))
    .sort((a, b) => score(b) - score(a) || b.createdAt - a.createdAt).slice(0, 16);
  if (!ready.length) return '';
  const lines: string[] = [];
  let size = 0;
  for (const item of ready) {
    // 菜单简版：只留含义短标签，不再塞画面描述与用户长说明——省字且够模型选中对的图。
    const alt = stickerLabel(item.meaning) || stickerLabel(item.name);
    const line = `![${alt}](${stickerImageUrl(item.id)})`;
    if (size + line.length > 1400) break;
    lines.push(line); size += line.length + 1;
  }
  return `【可用表情包】你的表情库菜单（不是用户发来的消息）：下面每张都可原样放进回复选用，也可以不用。\n${lines.join('\n')}\n【表情包结束】`;
}
