export interface LinkPreviewData {
  url: string;
  domain: string;
  title: string;
  siteName: string;
  description: string;
  fetchedAt: number;
}

/** Display-only extraction: at most three unique HTTP(S) links; fetching still revalidates everything on the server. */
export function extractPreviewUrls(text: string, maxUrls = 3): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`，。！？；：、]+/gi)) {
    const raw = match[0].replace(/[\])}>,，。！？；：、…]+$/g, '').replace(/[.!?;:]+$/g, '');
    if (!raw || raw.length > 2_048) continue;
    try {
      const url = new URL(raw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      url.hash = '';
      const normalized = url.toString();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= Math.max(1, Math.min(maxUrls, 3))) break;
    } catch { /* 半截网址不显示按钮，原消息保持原样。 */ }
  }
  return out;
}

export function previewDomain(rawUrl: string): string {
  try { return new URL(rawUrl).hostname.replace(/^www\./i, ''); } catch { return '链接'; }
}
