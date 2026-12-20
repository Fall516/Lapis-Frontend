// 二二〇〇批·聊天时刻卡片：原生canvas绘卡（零依赖——项目先例MonthlyCapsule明确不引html2canvas）。
// 只在懒加载的 MomentCardModal 分包里被引用，聊天主包零增重。产出 PNG dataURL，
// 之后去向由用户定：存进收藏室（keepImage，与相册同一套账）或走系统分享存进手机相册。
import { wrapCardLines, anniversaryDayNumber, type CardSegment } from './momentCardText.ts';
import { bjShift } from './bjTime.ts';
import { splitStickerContent } from './stickerFormat.ts';
import type { CardLine } from './momentCardText.ts';

export interface MomentCardOptions {
  name: string;        // 说话人显示名（角色名或「我」）；对话卡传组合标题（duoCardTitle）
  accent: string;      // 角色色（点缀花标/名字色），如 #bf8568
  text: string;        // 已经 buildCardText 清洗过的正文（对话卡时可传空串，以 segments 为准）
  timestamp: number;   // 消息时间（对话卡=后一句的时间）
  now?: number;        // 页脚天数的"今天"（测试注入）
  // 二四四〇批·对话卡：给了两段就走分段排版（每段：小字名签+正文），单句卡完全不受影响。
  segments?: CardSegment[];
  stickerImages?: Map<string, HTMLImageElement>;
}

// 逻辑宽640×2x=物理1280：正好贴住收藏室 keepImage.shrink 的 maxDim=1280，
// 存收藏走原样PNG不会被二压成JPEG（文字卡最怕JPEG毛边）；分享/下载同一张图。
const W = 640;
const SCALE = 2;
const PAD_X = 56;
const HEADER_TOP = 68;
const BODY_FONT = '30px "Songti SC","Noto Serif CJK SC","Noto Serif SC",serif';
const LINE_H = 50;
const PARA_GAP = 22;
const MAX_LINES = 26;

const dateLabel = (ts: number) => {
  const d = bjShift(ts); // 二九三〇批：时刻卡日期章按北京钟
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日 · ${hh}:${mm}`;
};

// 对话卡分段排版参数：每段=名签一行+正文若干行；段与段之间留呼吸位。
const SEG_NAME_H = 34;    // 名签行高（20px字+留白）
const SEG_GAP = 26;       // 两段之间的额外间距
const SEG_MAX_LINES = 14; // 每段行数预算（两段合计≈28行，与单句卡26行同量级）

type VisualLine = CardLine & { image?: HTMLImageElement; width?: number; height?: number };
export function layoutStickerCard(measure: (s: string) => number, text: string, images: Map<string, HTMLImageElement> | undefined, maxLines: number): VisualLine[] {
  const parts = splitStickerContent(text);
  if (!parts.some((part) => part.type === 'sticker')) return wrapCardLines(measure, text, W - PAD_X * 2, maxLines).lines;
  return parts.flatMap((part): VisualLine[] => {
    if (part.type === 'text') {
      const wrapped = wrapCardLines(measure, part.text, W - PAD_X * 2, 200);
      if (wrapped.truncated) throw new Error('卡片太长，请减少合并的消息后再导出');
      return wrapped.lines;
    }
    const image = images?.get(part.src);
    if (!image) throw new Error('表情图片未加载，不能导出缺图卡片');
    const ratio = Math.min(1, 220 / image.naturalWidth, 220 / image.naturalHeight);
    return [{ text: '', paraStart: false, image, width: image.naturalWidth * ratio, height: image.naturalHeight * ratio + 24 }];
  });
}

export type MomentCardTextTone = 'body' | 'thinking' | 'innerVoice';

/** thinking / 心声在卡上是陪衬层，不和正文抢同一个墨色。 */
export function nextMomentCardTextTone(current: MomentCardTextTone, lineText: string): MomentCardTextTone {
  const marker = String(lineText || '').trim();
  if (marker === '【thinking】') return 'thinking';
  if (marker === '【心声】') return 'innerVoice';
  return current;
}

function applyMomentCardTextTone(ctx: CanvasRenderingContext2D, tone: MomentCardTextTone) {
  ctx.fillStyle = tone === 'thinking'
    ? 'rgba(69,58,47,0.46)'
    : tone === 'innerVoice'
      ? 'rgba(160,101,76,0.52)'
      : '#453a2f';
}

/** 画一张时刻卡，返回 PNG dataURL。文本排版逻辑在 momentCardText（纯函数已被契约测试罩住）。 */
export function paintMomentCard(opts: MomentCardOptions): string {
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) throw new Error('canvas 2d unavailable');
  probe.font = BODY_FONT;
  const duo = Array.isArray(opts.segments) && opts.segments.length >= 2 ? opts.segments : null;
  const measure = (t: string) => probe.measureText(t).width;
  const lines: VisualLine[] = duo ? [] : splitStickerContent(opts.text).some((p) => p.type === 'sticker')
    ? layoutStickerCard(measure, opts.text, opts.stickerImages, MAX_LINES)
    : wrapCardLines(measure, opts.text, W - PAD_X * 2, MAX_LINES).lines;
  const segLines = duo
    ? duo.map((s) => layoutStickerCard(measure, s.text, opts.stickerImages, SEG_MAX_LINES))
    : [];

  const bodyTop = HEADER_TOP + 96;
  const bodyHeight = duo
    ? segLines.reduce((h, ls, i) => h
        + (i > 0 ? SEG_GAP : 0) + SEG_NAME_H
        + ls.reduce((a, line) => a + (line.height || LINE_H) + (line.paraStart ? PARA_GAP : 0), 0), 0)
    : lines.reduce((h, line) => h + (line.height || LINE_H) + (line.paraStart ? PARA_GAP : 0), 0);
  const footerH = 118;
  const H = Math.max(420, bodyTop + bodyHeight + 42 + footerH);
  if (H > 15000) throw new Error('卡片太长，请减少合并的消息后再导出');

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d unavailable');
  ctx.scale(SCALE, SCALE);

  // 奶油纸底：细腻的纵向渐变 + 低频纸纹点，和 App 的 cream 基调一家人。
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f7f2e8');
  bg.addColorStop(1, '#efe6d6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(139,110,84,0.035)';
  for (let i = 0; i < 260; i++) {
    // 伪随机但确定（种子=i），同一条消息两次生成逐像素一致，收藏室去重不受随机噪点干扰。
    const x = (i * 137.508) % W;
    const y = (i * 89.73 + (i % 7) * 41) % H;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  // 双细线相框：外框贴边、内框留白——信纸的体面。
  ctx.strokeStyle = 'rgba(139,110,84,0.30)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.strokeStyle = 'rgba(139,110,84,0.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(22, 22, W - 44, H - 44);

  // 头部：角色色花标 + 名字，右侧日期。
  ctx.fillStyle = opts.accent || '#bf8568';
  ctx.font = '26px serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('❋', PAD_X, HEADER_TOP + 24);
  ctx.fillStyle = '#54453a';
  ctx.font = '600 30px "Songti SC","Noto Serif CJK SC","Noto Serif SC",serif';
  ctx.fillText(opts.name.slice(0, 12), PAD_X + 40, HEADER_TOP + 25);
  ctx.fillStyle = 'rgba(107,90,74,0.62)';
  ctx.font = '19px "Songti SC","Noto Serif CJK SC","Noto Serif SC",serif';
  const dl = dateLabel(opts.timestamp);
  ctx.fillText(dl, W - PAD_X - ctx.measureText(dl).width, HEADER_TOP + 23);
  ctx.strokeStyle = 'rgba(139,110,84,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD_X, HEADER_TOP + 48);
  ctx.lineTo(W - PAD_X, HEADER_TOP + 48);
  ctx.stroke();

  // 编辑感装饰：正文起头一枚淡淡的大引号。
  ctx.fillStyle = 'rgba(191,133,104,0.14)';
  ctx.font = '110px Georgia,serif';
  ctx.fillText('\u201C', PAD_X - 12, bodyTop + 26);

  // 正文。
  ctx.fillStyle = '#453a2f';
  ctx.font = BODY_FONT;
  let y = bodyTop + 34;
  if (duo) {
    // 对话卡：每段先落一行小字名签（说话人色），再排该段正文；段间留呼吸位。
    duo.forEach((seg, i) => {
      if (i > 0) y += SEG_GAP;
      ctx.fillStyle = seg.accent || '#bf8568';
      ctx.font = '600 20px "Songti SC","Noto Serif CJK SC","Noto Serif SC",serif';
      ctx.fillText(seg.name.slice(0, 12), PAD_X, y - 6);
      y += SEG_NAME_H;
      ctx.fillStyle = '#453a2f';
      ctx.font = BODY_FONT;
      let tone: MomentCardTextTone = 'body';
      for (const line of segLines[i]) {
        if (line.paraStart) y += PARA_GAP;
        if (line.image) { ctx.drawImage(line.image, PAD_X, y - 24, line.width!, line.height! - 24); y += line.height!; continue; }
        tone = nextMomentCardTextTone(tone, line.text);
        applyMomentCardTextTone(ctx, tone);
        ctx.fillText(line.text, PAD_X, y);
        y += LINE_H;
      }
    });
  } else {
    let tone: MomentCardTextTone = 'body';
    for (const line of lines) {
      if (line.paraStart) y += PARA_GAP;
      if (line.image) { ctx.drawImage(line.image, PAD_X, y - 24, line.width!, line.height! - 24); y += line.height!; continue; }
      tone = nextMomentCardTextTone(tone, line.text);
      applyMomentCardTextTone(ctx, tone);
      ctx.fillText(line.text, PAD_X, y);
      y += LINE_H;
    }
  }

  // 页脚：细线 + 左「Lapis」右「在一起第 N 天」。
  const fy = H - 64;
  ctx.strokeStyle = 'rgba(139,110,84,0.22)';
  ctx.beginPath();
  ctx.moveTo(PAD_X, fy - 28);
  ctx.lineTo(W - PAD_X, fy - 28);
  ctx.stroke();
  ctx.fillStyle = 'rgba(107,90,74,0.72)';
  ctx.font = '20px "Songti SC","Noto Serif CJK SC","Noto Serif SC",serif';
  ctx.fillText('Lapis', PAD_X, fy + 2);
  const days = anniversaryDayNumber(opts.now ?? Date.now());
  const tail = `在一起第 ${days} 天`;
  ctx.fillStyle = 'rgba(107,90,74,0.55)';
  ctx.font = '19px "Songti SC","Noto Serif CJK SC","Noto Serif SC",serif';
  ctx.fillText(tail, W - PAD_X - ctx.measureText(tail).width, fy + 2);

  return canvas.toDataURL('image/png');
}
