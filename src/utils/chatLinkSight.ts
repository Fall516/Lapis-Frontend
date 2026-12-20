// 第五三四〇批·聊天发链接：前端只负责把用户原话交给服务端，把返回的有界正文挂进当轮动态尾。
// 抽取规则与 server/src/chatLinkSight.ts 同字面（跨侧契约锁）；真正 SSRF/抓取仍在服务端。
export const LINK_SIGHT_BLOCK_MARK = '【本轮网页正文】';
export const CHAT_LINK_SIGHT_MAX_URLS = 2;
// 小红书短链需要先过代理读取 INITIAL_STATE，再并行处理图片；给图片处理留出余量，
// 否则服务端已经拿到正文时，前端10秒闸会先把结果丢掉，角色只会看到首页壳。
export const CHAT_LINK_SIGHT_TIMEOUT_MS = 20_000;

export function extractChatLinkUrls(text: string, maxUrls = CHAT_LINK_SIGHT_MAX_URLS): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const cap = Math.max(1, Math.min(maxUrls, CHAT_LINK_SIGHT_MAX_URLS));
  for (const match of String(text || '').matchAll(/https?:\/\/[^\s<>"'`，。！？；：、]+/gi)) {
    const raw = match[0].replace(/[\])}>,，。！？；：、…]+$/g, '').replace(/[.!?;:]+$/g, '');
    if (!raw || raw.length > 2_048) continue;
    try {
      const url = new URL(raw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      if (url.username || url.password) continue;
      const expectedPort = url.protocol === 'https:' ? 443 : 80;
      const port = url.port ? Number(url.port) : expectedPort;
      if (port !== expectedPort) continue;
      url.hash = '';
      const normalized = url.toString();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= cap) break;
    } catch { /* 半截网址本轮不抓，原消息保持原样。 */ }
  }
  return out;
}

export interface ChatLinkSightPayload { block: string; images: string[] }

/**
 * 聊天看链接是发消息前的第一条同源 API 请求。虽然 appKey.ts 已经有全局
 * fetch 包装层，但这里显式带上同一把钥匙，避免旧入口、预加载顺序或第三方
 * fetch 包装差异让服务端收到无钥匙请求后静默回退成“只显示小红书外壳”。
 */
function chatLinkSightHeaders(): Record<string, string> {
  let key = '';
  try { key = (localStorage.getItem('peek-key') || '').trim(); } catch { /* 存储不可用时交给服务端原有门禁处理 */ }
  return {
    'Content-Type': 'application/json',
    ...(key ? { 'x-app-key': key } : {}),
  };
}

/** 失败返回空载荷：抓不到就不挡聊天，角色仍看得到原话里的 URL。 */
export async function loadChatLinkSightBlock(text: string): Promise<ChatLinkSightPayload> {
  if (!extractChatLinkUrls(text).length) return { block: '', images: [] };
  try {
    const response = await fetch('/api/chat-link-sight', {
      method: 'POST',
      headers: chatLinkSightHeaders(),
      body: JSON.stringify({ text: String(text || '').slice(0, 8_000) }),
      signal: AbortSignal.timeout(CHAT_LINK_SIGHT_TIMEOUT_MS),
    });
    const body: any = await response.json().catch(() => ({}));
    const block = String(body?.block || '').trim();
    if (!response.ok || !block) return { block: '', images: [] };
    if (!block.startsWith(LINK_SIGHT_BLOCK_MARK)) return { block: '', images: [] };
    const images = Array.isArray(body?.images)
      ? body.images.map(String).filter((value: string) => /^data:image\/(jpeg|png|webp|gif);base64,/i.test(value)).slice(0, 9)
      : [];
    return { block: block.slice(0, 8_000), images };
  } catch {
    return { block: '', images: [] };
  }
}
