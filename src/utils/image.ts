/** 把图片 dataURL 缩到 ~max 像素再返回，避免头像把 localStorage 撑爆。
 *  keepAlpha(二六〇批)：透明PNG贴纸走JPEG会把透明区填黑——需要保透明的调用传true输出PNG。 */
export function downscaleImage(dataUrl: string, max = 160, keepAlpha = false, maxHeight = max): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      // 普通头像继续使用 max×max；主题/聊天背景可以单独给更高的纵向上限，
      // 这样 1:2～1:3 长图保留原比例，不会被当成方图裁掉或过早缩短。
      const scale = Math.min(1, max / img.width, maxHeight / img.height);
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(dataUrl); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/** 读取 file input 选中的图片 → 缩图 → dataURL。PNG/WebP源图自动保透明(二六〇批)。 */
export function readImageScaled(file: File, max = 160, maxHeight = max): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const keepAlpha = /png|webp/i.test(file.type || '');
    reader.onload = async () => resolve(await downscaleImage(reader.result as string, max, keepAlpha, maxHeight));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// 聊天附件不能沿用上面的“解码失败就原样返回”兜底：原样 HEIC/AVIF/SVG data URL
// 会让气泡显示为已发送，而 Claude CLI 实际无法 Read。这里要么产出 Claude 可读图，
// 要么明确失败并阻止整条消息交接。
const CHAT_IMAGE_MIME_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;
export const CHAT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

export function dataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const body = dataUrl.slice(comma + 1).replace(/\s/g, '');
  const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
}

function readFileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('图片读取结果无效'));
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

/**
 * 聊天专用：统一转成 Claude CLI 可读的 JPEG/PNG，不让未解码的原始格式悄悄穿透。
 * 这只在用户点发送时运行，结果仅随本轮消息进入既有发送箱，不落新的图片仓。
 */
export async function prepareChatImage(file: File, max = 1024): Promise<string> {
  const source = await readFileDataUrl(file);
  const keepAlpha = /png|webp/i.test(file.type || '');
  const targetMime = keepAlpha ? 'image/png' : 'image/jpeg';

  const rendered = await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        if (!img.naturalWidth || !img.naturalHeight) throw new Error('图片尺寸无效');
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('浏览器无法处理图片');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(targetMime === 'image/png' ? canvas.toDataURL(targetMime) : canvas.toDataURL(targetMime, 0.84));
      } catch (error) {
        reject(error);
      }
    };
    img.onerror = () => reject(new Error('当前浏览器无法转换这张图片'));
    img.src = source;
  });

  if (!CHAT_IMAGE_MIME_RE.test(rendered)) throw new Error('图片没有转换为 Claude 可读格式');
  if (dataUrlByteLength(rendered) > CHAT_IMAGE_MAX_BYTES) throw new Error('图片转换后仍超过单张大小上限');
  return rendered;
}

/** CSS 实色 → rgba(r,g,b,a)。
 *  主题方案既可能来自颜色选择器（#RRGGBB），也可能来自导入方案（#RGB / #RGBA /
 *  #RRGGBBAA / rgb() / rgba()）。透明度拉杆必须覆盖这些常见写法，不能只有内置 hex 真生效。
 *  CSS 变量、渐变等无法安全拆色的输入仍原样返回。 */
export function hexToRgba(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const outAlpha = Math.round(a * 1000) / 1000;
  const value = (hex || '').trim();
  const hexMatch = /^#([0-9a-fA-F]{3,8})$/.exec(value);
  if (hexMatch) {
    let raw = hexMatch[1];
    if (raw.length === 3 || raw.length === 4) raw = raw.split('').map((c) => c + c).join('');
    if (raw.length === 6 || raw.length === 8) {
      const n = parseInt(raw.slice(0, 6), 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${outAlpha})`;
    }
  }
  const rgbMatch = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/i.exec(value);
  if (rgbMatch) {
    const channel = (v: string) => Math.round(Math.max(0, Math.min(255, Number(v))));
    return `rgba(${channel(rgbMatch[1])}, ${channel(rgbMatch[2])}, ${channel(rgbMatch[3])}, ${outAlpha})`;
  }
  return hex;
}
