type Rgb = [number, number, number];

function parseSolidColor(value: string): Rgb | null {
  const raw = String(value || '').trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
  if (hex) {
    const full = hex[1].length === 3
      ? hex[1].split('').map((part) => part + part).join('')
      : hex[1];
    return [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16)) as Rgb;
  }
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)/i.exec(raw);
  if (!rgb) return null;
  return [rgb[1], rgb[2], rgb[3]].map((part) => (
    Math.round(Math.max(0, Math.min(255, Number(part))))
  )) as Rgb;
}

function rgbToHex(rgb: Rgb): string {
  return `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Some iOS Home Screen versions paint the status area outside the DOM and only
 * accept a solid theme-color. Pre-composite the same glass surface over the
 * current top backdrop so that native chrome follows the configured bar alpha.
 */
export function compositeTopGlassColor(surface: string, backdrop: string, alpha: number): string {
  const foreground = parseSolidColor(surface);
  const background = parseSolidColor(backdrop);
  if (!foreground || !background) return surface;
  const a = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 0.6));
  return rgbToHex(foreground.map((channel, index) => (
    channel * a + background[index] * (1 - a)
  )) as Rgb);
}

/**
 * Sample the part of the active wallpaper that feeds the status area and the
 * adjacent top bar. Expanding the band by blurPx approximates the neighbourhood
 * used by backdrop-filter without retaining another full-size image or canvas.
 */
export async function sampleTopBackdropColor(source: string, blurPx = 0): Promise<string | null> {
  if (typeof Image === 'undefined' || typeof document === 'undefined' || !source) return null;
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 3500);
    image.onload = () => {
      window.clearTimeout(timer);
      try {
        const viewportWidth = Math.max(1, window.innerWidth || 390);
        // Use the same layout viewport height as the DOM wallpaper. screen.height
        // can include a native status area that iOS has already moved outside it.
        const viewportHeight = Math.max(1, window.innerHeight || window.screen?.height || 844);
        const width = 32;
        const height = 64;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context || !image.naturalWidth || !image.naturalHeight) return finish(null);

        const scale = Math.max(viewportWidth / image.naturalWidth, viewportHeight / image.naturalHeight);
        const renderWidth = image.naturalWidth * scale;
        const renderHeight = image.naturalHeight * scale;
        const left = (viewportWidth - renderWidth) / 2;
        const top = (viewportHeight - renderHeight) / 2;
        context.drawImage(
          image,
          left / viewportWidth * width,
          top / viewportHeight * height,
          renderWidth / viewportWidth * width,
          renderHeight / viewportHeight * height,
        );

        const topGlassHeight = Math.min(viewportHeight, 116 + Math.max(0, blurPx) * 2);
        const bandHeight = Math.max(3, Math.min(height, Math.ceil(topGlassHeight / viewportHeight * height)));
        const pixels = context.getImageData(0, 0, width, bandHeight).data;
        const total: Rgb = [0, 0, 0];
        let count = 0;
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index + 3] < 16) continue;
          total[0] += pixels[index];
          total[1] += pixels[index + 1];
          total[2] += pixels[index + 2];
          count += 1;
        }
        finish(count ? rgbToHex(total.map((value) => value / count) as Rgb) : null);
      } catch {
        // Cross-origin or undecodable legacy values keep the deterministic theme fallback.
        finish(null);
      }
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    try {
      const url = new URL(source, window.location.href);
      if (url.origin !== window.location.origin) image.crossOrigin = 'anonymous';
    } catch {
      // data/blob/legacy local values can be handed directly to Image.
    }
    image.src = source;
  });
}
