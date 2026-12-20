import { paintMomentCard, type MomentCardOptions } from './momentCard';
import { splitStickerContent } from './stickerFormat';

export async function paintMomentCardWithStickers(options: MomentCardOptions): Promise<string> {
  const images = new Map<string, HTMLImageElement>();
  const texts = options.segments?.map((s) => s.text) || [options.text];
  const sources = [...new Set(texts.flatMap((text) => splitStickerContent(text).flatMap((p) => p.type === 'sticker' ? [p.src] : [])))];
  await Promise.all(sources.map(async (src) => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const value = new Image();
      const timer = window.setTimeout(() => reject(new Error('表情图片加载超时')), 15000);
      value.onload = () => { clearTimeout(timer); resolve(value); };
      value.onerror = () => { clearTimeout(timer); reject(new Error('表情图片加载失败')); };
      value.src = src;
    });
    images.set(src, img);
  }));
  return paintMomentCard({ ...options, stickerImages: images });
}
