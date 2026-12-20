// Fixed color/device enums only. No URLs, selectors, text, image data or settings.
let resumeModeGetter: (() => unknown) | null = null;
export function registerResumeModeGetter(getMode: () => unknown): void { resumeModeGetter = getMode; }
let resumeAutoModeGetter: (() => unknown) | null = null;
export function registerResumeAutoModeGetter(getAutoMode: () => unknown): void { resumeAutoModeGetter = getAutoMode; }

/** Two finite diagnostics: app policy (auto/manual) and OS appearance.
 * Neither is used to choose the app color or change the return path. */
export function captureResumeModePolicy(): string {
  let app = 'u', os = 'u';
  try { const auto = resumeAutoModeGetter?.(); app = auto === true ? 'a' : auto === false ? 'm' : 'u'; } catch { /* unknown */ }
  try { const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches; os = dark === true ? 'n' : dark === false ? 'd' : 'u'; } catch { /* unknown */ }
  return app + os;
}

/** Read only the in-memory effective mode; never hydrate or inspect an archive. */
export function captureResumeStoreMode(): string {
  try { const mode = resumeModeGetter?.(); return mode === 'dark' ? 'n' : mode === 'light' ? 'd' : 'u'; }
  catch { return 'u'; }
}

/** Existing startup marks: access=1, application styles=2, React commit=4.
 * Module/HTTP timing already travels in bt/nt; no resource URLs or new requests. */
export function captureResumeStartupStage(): string {
  try {
    const times = (window as unknown as { __pgyBootTimes?: Record<string, unknown> }).__pgyBootTimes;
    if (!times) return 'u';
    return String(['access', 'styles', 'commit'].reduce((bits, key, i) => {
      const value = times[key];
      return bits | (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? 1 << i : 0);
    }, 0));
  } catch { return 'u'; }
}

export function resumePaintTone(value: unknown): string {
  if (typeof value !== 'string') return 'u';
  const color = value.trim().toLowerCase();
  if (color === 'transparent') return 't';
  const hex = /^#([0-9a-f]{6})$/.exec(color);
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(color);
  const channels = hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16))
    : rgb ? rgb.slice(1, 4).map(Number) : null;
  if (!channels || channels.some((c) => c > 255)) return 'u';
  if (rgb?.[4] !== undefined && Number(rgb[4]) === 0) return 't';
  if (channels.join(',') === '16,16,17') return 'b';
  if (channels.every((c) => c === 255)) return 'w';
  if (channels.every((c) => c >= 230)) return 'l';
  if (channels.every((c) => c < 80)) return 'd';
  return 'o';
}

/** mode, html, body, shell, top ancestor background, image, cover, return. */
export function captureResumePaint(): string {
  try {
    const root = document.documentElement;
    const tone = (el: Element | null) => el ? resumePaintTone(getComputedStyle(el).backgroundColor) : 'u';
    let top = document.elementFromPoint(window.innerWidth / 2, Math.min(96, window.innerHeight / 2));
    let topTone = 'u';
    let image = false;
    for (let i = 0; top && i < 8; i++, top = top.parentElement) {
      const css = getComputedStyle(top);
      image = image || css.backgroundImage !== 'none';
      topTone = resumePaintTone(css.backgroundColor);
      if (topTone !== 't') break;
    }
    return `${root.classList.contains('dark') ? 'n' : 'd'}${tone(root)}${tone(document.body)}${tone(document.querySelector('.app-shell'))}${topTone}${Number(image)}${Number(!!document.getElementById('launch-cover'))}${Number(root.classList.contains('pgy-page-return'))}`;
  } catch { return 'uuuuu000'; }
}

/** Seven finite fields: present, CSS/viewport-visible, display, visibility,
 * opacity (0/partial/1), positive viewport-overlapping rectangle, launching.
 * This observes webpage geometry, not actual compositor/OS snapshot pixels. */
export function captureResumeCover(): string {
  try {
    const root = document.documentElement;
    const launching = Number(root.classList.contains('pgy-launching'));
    const cover = document.getElementById('launch-cover');
    if (!cover) return `00uuuu${launching}`;
    const css = getComputedStyle(cover);
    const rect = cover.getBoundingClientRect();
    const display = css.display === 'none' ? '0' : css.display ? '1' : 'u';
    const visibility = css.visibility === 'visible' ? '1' : ['hidden', 'collapse'].includes(css.visibility) ? '0' : 'u';
    const alpha = css.opacity.trim() ? Number(css.opacity) : NaN;
    const opacity = !Number.isFinite(alpha) ? 'u' : alpha <= 0 ? '0' : alpha < 1 ? 'p' : '1';
    const width = window.innerWidth || root.clientWidth;
    const height = window.innerHeight || root.clientHeight;
    const valid = [rect.width, rect.height, rect.left, rect.top, rect.right, rect.bottom, width, height].every(Number.isFinite)
      && width > 0 && height > 0;
    const geometry = !valid ? 'u' : rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0
      && rect.left < width && rect.top < height ? '1' : '0';
    const visible = [display, visibility, opacity, geometry].includes('0') ? '0'
      : [display, visibility, opacity, geometry].includes('u') ? 'u' : '1';
    return `1${visible}${display}${visibility}${opacity}${geometry}${launching}`;
  } catch { return 'uuuuuuu'; }
}

export function resumePaintDevice(): string {
  try {
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'i';
    return /Android/i.test(navigator.userAgent) ? 'a' : 'o';
  } catch { return 'u'; }
}

/** Before the earliest return repair: mode, variable/html/body/underlay/meta
 * tones, then color scheme. Colors only: no geometry, pixels or OS snapshot. */
export function captureResumeBeforeReturn(): string {
  try {
    const root = document.documentElement;
    const colorTone = (value: string) => {
      const alpha = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/i.exec(value.trim());
      return alpha && Number(alpha[1]) > 0 && Number(alpha[1]) < 1 ? 'u' : resumePaintTone(value);
    };
    const tone = (element: Element | null) => element ? colorTone(getComputedStyle(element).backgroundColor) : 'u';
    const scheme = getComputedStyle(root).colorScheme.trim();
    return (root.classList.contains('dark') ? 'n' : 'd')
      + colorTone(root.style.getPropertyValue('--pgy-resume-paint-color'))
      + tone(root) + tone(document.body) + tone(document.getElementById('pgy-resume-underlay'))
      + colorTone(document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '')
      + (scheme === 'dark' ? 'n' : scheme === 'light' ? 'd' : scheme === 'normal' ? 'a' : 'u');
  } catch { return 'uuuuuuu'; }
}

/** Resume variable/html/body/underlay tones, geometry coverage, own CSS visibility/
 * opacity, and three
 * layout-state bits. Event-time DOM only: neither first-frame pixels nor an OS
 * snapshot. Called only after the existing lifecycle report budget admits it. */
export function captureResumeUnderlay(): string {
  try {
    const root = document.documentElement;
    const underlay = document.getElementById('pgy-resume-underlay');
    const colorTone = (value: string) => {
      const alpha = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/i.exec(value.trim());
      // RGB channels of a partly transparent color do not identify the canvas.
      return alpha && Number(alpha[1]) > 0 && Number(alpha[1]) < 1 ? 'u' : resumePaintTone(value);
    };
    const tone = (element: Element | null) => element ? colorTone(getComputedStyle(element).backgroundColor) : 'u';
    let coverage = '0', visible = '0';
    if (underlay) {
      const css = getComputedStyle(underlay), rect = underlay.getBoundingClientRect();
      const width = window.innerWidth, height = window.innerHeight;
      const alpha = css.opacity.trim() ? Number(css.opacity) : NaN;
      coverage = ![rect.left, rect.top, rect.right, rect.bottom, width, height].every(Number.isFinite)
        || width <= 0 || height <= 0 ? 'u'
        : rect.left <= 0 && rect.top <= 0 && rect.right >= width && rect.bottom >= height ? '1' : '0';
      visible = css.display === 'none' || ['hidden', 'collapse'].includes(css.visibility) ? '0'
        : !css.display || css.visibility !== 'visible' || !Number.isFinite(alpha) ? 'u'
        : alpha <= 0 ? '0' : alpha < 1 ? 'p' : '1';
    }
    return colorTone(root.style.getPropertyValue('--pgy-resume-paint-color'))
      + tone(root) + tone(document.body) + tone(underlay) + coverage + visible
      + ['kb-open', 'kb-shrunk-world', 'compact-nav-open'].map(name => Number(root.classList.contains(name))).join('');
  } catch { return 'uuuuuuuuu'; }
}
