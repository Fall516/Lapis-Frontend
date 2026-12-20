// 二七一〇批·图片分享/存手机 公用件。
// 缘起：时刻卡片弹窗（二二〇〇批）里有一套"系统分享面板优先、下载兜底"的成熟逻辑，
// 但收藏室相册大图从上线起只有 收藏/删除/关闭——卡片、明信片、梦境图存进相册后
// 反而出不了App（想发给朋友只能回聊天重新生成）。这里把那套逻辑抽成纯工具：
// dataURL 与 http(s)/blob 地址都吃（先取字节再分享，iPhone 走分享面板可直存相册），
// 弹窗与相册两处共用一条管线。零服务器、零提示词/缓存触碰。
import { bjShift } from './bjTime.ts';

/** 按来源与时间拼下载文件名：Lapis-时刻卡片-20260813.png；mime 认不出时落 png。 */
export function imageFileName(source: string, ts: number, mime?: string): string {
  const d = bjShift(Number.isFinite(ts) && ts > 0 ? ts : Date.now());
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const ext = /jpe?g/i.test(String(mime)) ? 'jpg' : /webp/i.test(String(mime)) ? 'webp' : /gif/i.test(String(mime)) ? 'gif' : 'png';
  const label = String(source || '图片').replace(/[\\/:*?"<>|\s]/g, '').slice(0, 12) || '图片';
  return `Lapis-${label}-${ymd}.${ext}`;
}

export type ShareImageOutcome = 'shared' | 'downloaded' | 'failed';

/**
 * 把一张图交给系统分享面板（iPhone 可直存相册/发给朋友）；不支持文件分享的环境退为浏览器下载。
 * @param src dataURL 或可 fetch 的图片地址（相册里两种都有）
 * @param source 来源标签（进文件名，如「时刻卡片」「明信片」）
 * @param ts 图片时间（进文件名日期）
 */
export async function shareOrDownloadImage(src: string, source: string, ts: number): Promise<ShareImageOutcome> {
  try {
    const blob = await (await fetch(src)).blob();
    const file = new File([blob], imageFileName(source, ts, blob.type), { type: blob.type || 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file] }).catch(() => { /* 用户取消分享面板不算错 */ });
      return 'shared';
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}
