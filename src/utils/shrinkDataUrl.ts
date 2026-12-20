// 一七七批：明信片相册防撑爆 localStorage——生图服务只回 b64_json 时图是 1-2MB 的 dataURL，
// 12张就超整站 5MB 配额；配额一满 zustand persist(fall-app) 开始静默写失败="设置改了不保存"。
// 这里把 data: 图压成 ≤maxDim 的 JPEG 缩略后再进相册（聊天气泡里那张仍是原图）。
// 非 data:(普通http图链)或压缩失败原样返回，绝不因压缩丢卡片。
export async function shrinkDataUrl(url: string, maxDim = 640, quality = 0.82): Promise<string> {
  if (!url.startsWith('data:image/') || url.length < 200 * 1024) return url;
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return url;
    ctx.drawImage(img, 0, 0, w, h);
    const out = cv.toDataURL('image/jpeg', quality);
    return out.length < url.length ? out : url;
  } catch { return url; }
}
