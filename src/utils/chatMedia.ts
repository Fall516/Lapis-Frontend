import { mapChatContentText } from './chatArtifacts.ts';

export interface InlineChatImage {
  src: string;
  alt: string;
}

export interface InlineChatMedia {
  text: string;
  images: InlineChatImage[];
}

const MAX_INLINE_IMAGES = 4;
const MAX_IMAGE_URL_LENGTH = 2_048;

function normalizeImageUrl(raw: string): string | null {
  const value = String(raw || '').trim().replace(/^<|>$/g, '');
  if (!value || value.length > MAX_IMAGE_URL_LENGTH) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return String(match?.[1] ?? match?.[2] ?? match?.[3] ?? '');
}

/**
 * Keeps Tavern-style image markup display-only. Model output is never inserted as
 * HTML: only validated HTTP(S) image URLs become <img> elements in the chat.
 */
export function extractInlineChatMedia(content: string): InlineChatMedia {
  const images: InlineChatImage[] = [];
  const seen = new Set<string>();

  const take = (rawUrl: string, rawAlt = ''): string => {
    const src = normalizeImageUrl(rawUrl);
    if (!src) return '';
    if (!seen.has(src) && images.length < MAX_INLINE_IMAGES) {
      seen.add(src);
      images.push({ src, alt: String(rawAlt || '').replace(/\s+/g, ' ').trim().slice(0, 160) });
    }
    return '';
  };

  const extractPlainText = (value: string): string => {
    let text = value;
    // Standard Markdown, plus the compact notation commonly used by Tavern cards.
    text = text.replace(/!\[([^\]]{0,160})\]\(\s*(https?:\/\/[^\s)]+)(?:\s+['\"][^'\"]*['\"])?\s*\)/gi, (_all, alt, src) => take(src, alt));
    text = text.replace(/\{\{\s*(?:image|img)\s*::\s*(https?:\/\/[^}\s]+)\s*\}\}/gi, (_all, src) => take(src));
    text = text.replace(/<img\b[^>]*>/gi, (tag) => {
      const src = attribute(tag, 'src');
      // Preserve malformed/unsafe model markup as plain text. It cannot execute,
      // and keeping it visible is less surprising than silently deleting content.
      return normalizeImageUrl(src) ? take(src, attribute(tag, 'alt')) : tag;
    });
    return text;
  };

  // 文件/代码围栏和已识别的 HTML 卡先留给高级渲染器：文件必须逐字可下载，远程 <img>
  // 也必须留在 connect-src/img-src 受限的 iframe 内，不能被提到主页面绕过沙箱发请求。
  const text = mapChatContentText(String(content || ''), extractPlainText);

  return {
    text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(),
    images,
  };
}
