export interface AppliedPwaIdentity {
  mode: 'static-ios' | 'dynamic';
  manifestUrl: string;
}

const FIXED_ICON_VERSION = '20261218';
const FIXED_FAVICON = `/app-icon-32.png?v=${FIXED_ICON_VERSION}`;
const FIXED_APPLE_ICON = `/app-icon-180.png?v=${FIXED_ICON_VERSION}`;
const FIXED_MANIFEST = `/manifest.json?v=${FIXED_ICON_VERSION}`;

export function isIosWebDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function upsertMeta(name: string, content: string): void {
  let meta = document.querySelector(`meta[name="${name}"]`) as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = name;
    document.head.appendChild(meta);
  }
  meta.content = content;
}

function manifestLink(): HTMLLinkElement {
  let link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'manifest';
    document.head.appendChild(link);
  }
  return link;
}

function replaceObjectManifest(link: HTMLLinkElement, nextUrl: string): void {
  const previous = link.dataset.pwaManifestObjectUrl || '';
  link.href = nextUrl;
  if (previous && previous !== nextUrl) URL.revokeObjectURL(previous);
  if (nextUrl.startsWith('blob:')) link.dataset.pwaManifestObjectUrl = nextUrl;
  else delete link.dataset.pwaManifestObjectUrl;
}

export function applyPwaIdentity(rawName: string, rawCustomIcon = ''): AppliedPwaIdentity {
  const isLapis = typeof document !== 'undefined' && document.documentElement?.dataset?.pgyShell === 'abyssal_v2';
  const name = rawName.trim() || (isLapis ? 'Lapis' : 'Lapis');
  const customIcon = rawCustomIcon.trim();
  upsertMeta('application-name', name);
  upsertMeta('apple-mobile-web-app-title', name);

  let favicon = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (!favicon) {
    favicon = document.createElement('link');
    favicon.rel = 'icon';
    document.head.appendChild(favicon);
  }
  favicon.type = 'image/png';
  favicon.setAttribute('sizes', customIcon ? 'any' : '32x32');
  favicon.href = customIcon || FIXED_FAVICON;

  let appleIcon = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
  if (!appleIcon) {
    appleIcon = document.createElement('link');
    appleIcon.rel = 'apple-touch-icon';
    document.head.appendChild(appleIcon);
  }
  appleIcon.setAttribute('sizes', '180x180');
  // 六〇二〇批：固定图只做“没有自定义时”的兜底。iPhone 添加到主屏幕主要读取
  // apple-touch-icon，因此这里必须让用户自己上传的图拥有最高优先级。
  appleIcon.href = customIcon || FIXED_APPLE_ICON;

  const link = manifestLink();
  if (isIosWebDevice()) {
    // iOS/Chrome 的系统分享菜单需要读取一个稳定的 HTTP(S) manifest，才能把图标
    // 建成真正的 Home Screen Web App。blob: manifest 可能退化成普通书签，进而
    // 永远不暴露 PushManager。名称/自定义图标仍由上面的 Apple 元数据保留；
    // 固定 manifest 只负责稳定的 Web App 身份，不再强制覆盖 apple-touch-icon。
    replaceObjectManifest(link, FIXED_MANIFEST);
    return { mode: 'static-ios', manifestUrl: FIXED_MANIFEST };
  }

  const customIconType = /^data:([^;,]+)/i.exec(customIcon)?.[1] || 'image/png';
  const canvas = isLapis
    ? '#020308'
    : (document.documentElement?.classList?.contains('dark') ? '#101011' : '#ffffff');
  const origin = typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)
    ? window.location.origin
    : '';
  const manifest = {
    name,
    short_name: name,
    id: `${origin}/`,
    scope: `${origin}/`,
    start_url: `${origin}/`,
    display: 'standalone' as const,
    background_color: canvas,
    theme_color: canvas,
    icons: customIcon
      ? [{ src: customIcon, sizes: 'any', type: customIconType, purpose: 'any' }]
      : [
          { src: `${origin}/app-icon-180.png?v=${FIXED_ICON_VERSION}`, sizes: '180x180', type: 'image/png', purpose: 'any' },
          { src: `${origin}/app-icon-192.png?v=${FIXED_ICON_VERSION}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${origin}/app-icon-512.png?v=${FIXED_ICON_VERSION}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${origin}/app-icon-maskable-512.png?v=${FIXED_ICON_VERSION}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
  replaceObjectManifest(link, url);
  return { mode: 'dynamic', manifestUrl: url };
}
