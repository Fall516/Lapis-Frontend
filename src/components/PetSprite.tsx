// ── 桌宠动画公共组件（2026-07-11 第四十九批：从 PetPage 抽出，聊天窗口也要用）──
// 横排帧条 PNG + CSS steps() 走帧；没贴图用 emoji 兜底。贴图存 IndexedDB key 'pet-sprites'。
// classifyPetMood：按它说的话零token归类情绪 → 聊天时它自己"切换动作状态"（用户点名要的活人感）。
import { useState, useEffect } from 'react';
import { idbGet } from '../utils/idbStore';

export type PetAnim =
  | 'idle' | 'happy' | 'eat' | 'play' | 'sleep' | 'walk' | 'hungry'
  | 'bath' | 'curious' | 'love' | 'upset' | 'dance'
  | 'surprised' | 'shy' | 'sad' | 'yawn' | 'stretch' | 'daydream'
  | 'wave' | 'nod' | 'shake' | 'chase' | 'stumble' | 'gift'
  | 'leave' | 'return' | 'levelup' | 'rain'
  | 'excited' | 'scared' | 'confused' | 'relieved' | 'nervous'
  | 'proud' | 'lonely' | 'anticipation' | 'jealous' | 'disgusted' | 'bored';

export const ANIM_DEF: Record<PetAnim, { label: string; frames: number; fps: number; loop: boolean }> = {
  idle: { label: '待机漂浮', frames: 6, fps: 6, loop: true },
  happy: { label: '开心（被摸摸）', frames: 6, fps: 8, loop: false },
  eat: { label: '吃东西', frames: 6, fps: 7, loop: false },
  play: { label: '玩耍', frames: 8, fps: 9, loop: false },
  sleep: { label: '睡觉', frames: 4, fps: 3, loop: true },
  walk: { label: '走路（出门在外）', frames: 6, fps: 8, loop: true },
  hungry: { label: '饿了蔫蔫', frames: 4, fps: 4, loop: true },
  bath: { label: '洗澡泡泡', frames: 6, fps: 7, loop: false },
  curious: { label: '好奇张望', frames: 4, fps: 5, loop: true },
  love: { label: '撒娇贴贴', frames: 6, fps: 7, loop: false },
  upset: { label: '生气鼓脸', frames: 4, fps: 5, loop: true },
  dance: { label: '跳舞庆祝', frames: 8, fps: 9, loop: false },
  surprised: { label: '吓一跳', frames: 6, fps: 10, loop: false },
  shy: { label: '害羞躲闪', frames: 6, fps: 7, loop: false },
  sad: { label: '委屈掉眼泪', frames: 6, fps: 6, loop: false },
  yawn: { label: '打哈欠', frames: 8, fps: 7, loop: false },
  stretch: { label: '伸懒腰', frames: 8, fps: 8, loop: false },
  daydream: { label: '发呆走神', frames: 8, fps: 5, loop: true },
  wave: { label: '挥手招呼', frames: 8, fps: 8, loop: false },
  nod: { label: '认真点头', frames: 6, fps: 7, loop: false },
  shake: { label: '摇头拒绝', frames: 6, fps: 8, loop: false },
  chase: { label: '追逐鬼火', frames: 8, fps: 10, loop: false },
  stumble: { label: '摔倒弹起', frames: 8, fps: 10, loop: false },
  gift: { label: '收到礼物', frames: 8, fps: 8, loop: false },
  leave: { label: '背包出门', frames: 8, fps: 8, loop: false },
  return: { label: '回家掏纪念品', frames: 8, fps: 8, loop: false },
  levelup: { label: '升级星光爆发', frames: 8, fps: 11, loop: false },
  rain: { label: '躲雨抖水', frames: 8, fps: 8, loop: true },
  excited: { label: '兴奋蹦跳', frames: 8, fps: 10, loop: false },
  scared: { label: '害怕发抖', frames: 8, fps: 8, loop: false },
  confused: { label: '困惑歪头', frames: 8, fps: 6, loop: true },
  relieved: { label: '安心松气', frames: 8, fps: 5, loop: true },
  nervous: { label: '紧张忐忑', frames: 8, fps: 7, loop: true },
  proud: { label: '得意神气', frames: 8, fps: 7, loop: false },
  lonely: { label: '孤单抱抱自己', frames: 8, fps: 5, loop: true },
  anticipation: { label: '期待等待', frames: 8, fps: 7, loop: true },
  jealous: { label: '吃醋别扭', frames: 8, fps: 7, loop: false },
  disgusted: { label: '嫌弃躲开', frames: 8, fps: 7, loop: false },
  bored: { label: '无聊发蔫', frames: 8, fps: 4, loop: true },
};
export const ANIM_EMOJI: Record<PetAnim, string> = {
  idle: '👻', happy: '😊', eat: '😋', play: '✨', sleep: '💤', walk: '🚶',
  hungry: '🥺', bath: '🫧', curious: '👀', love: '💕', upset: '😤', dance: '🎶',
  surprised: '😲', shy: '🫣', sad: '🥹', yawn: '🥱', stretch: '🙌',
  daydream: '💭', wave: '👋', nod: '😌', shake: '🙅', chase: '💨',
  stumble: '💫', gift: '🎁', leave: '🎒', return: '🏠', levelup: '🌟', rain: '🌧️',
  excited: '🤩', scared: '😨', confused: '😕', relieved: '😌', nervous: '😰',
  proud: '😏', lonely: '😔', anticipation: '👀', jealous: '😒', disgusted: '😖', bored: '😑',
};
// v2：高清内置帧条启用后隔离旧的 64px 上传缓存，避免低清 data URL 继续覆盖项目素材。
export const SPRITE_IDB_KEY = 'pet-sprites-hd-v2';

// 项目内置母版；用户在「外观」上传的同名动作会覆盖这里。
export const DEFAULT_PET_SHEETS: Partial<Record<PetAnim, string>> = {
  idle: '/pet-sprites/ghost-idle.png',
  happy: '/pet-sprites/ghost-happy.png',
  eat: '/pet-sprites/ghost-eat.png',
  play: '/pet-sprites/ghost-play.png',
  sleep: '/pet-sprites/ghost-sleep.png',
  walk: '/pet-sprites/ghost-walk.png',
  hungry: '/pet-sprites/ghost-hungry.png',
  bath: '/pet-sprites/ghost-bath.png',
  curious: '/pet-sprites/ghost-curious.png',
  love: '/pet-sprites/ghost-love.png',
  upset: '/pet-sprites/ghost-upset.png',
  dance: '/pet-sprites/ghost-dance.png',
  surprised: '/pet-sprites/ghost-surprised.png',
  shy: '/pet-sprites/ghost-shy.png',
  sad: '/pet-sprites/ghost-sad.png',
  yawn: '/pet-sprites/ghost-yawn.png',
  stretch: '/pet-sprites/ghost-stretch.png',
  daydream: '/pet-sprites/ghost-daydream.png',
  wave: '/pet-sprites/ghost-wave.png',
  nod: '/pet-sprites/ghost-nod.png',
  shake: '/pet-sprites/ghost-shake.png',
  chase: '/pet-sprites/ghost-chase.png',
  stumble: '/pet-sprites/ghost-stumble.png',
  gift: '/pet-sprites/ghost-gift.png',
  leave: '/pet-sprites/ghost-leave.png',
  return: '/pet-sprites/ghost-return.png',
  levelup: '/pet-sprites/ghost-levelup.png',
  rain: '/pet-sprites/ghost-rain.png',
  excited: '/pet-sprites/ghost-excited.png',
  scared: '/pet-sprites/ghost-scared.png',
  confused: '/pet-sprites/ghost-confused.png',
  relieved: '/pet-sprites/ghost-relieved.png',
  nervous: '/pet-sprites/ghost-nervous.png',
  proud: '/pet-sprites/ghost-proud.png',
  lonely: '/pet-sprites/ghost-lonely.png',
  anticipation: '/pet-sprites/ghost-anticipation.png',
  jealous: '/pet-sprites/ghost-jealous.png',
  disgusted: '/pet-sprites/ghost-disgusted.png',
  bored: '/pet-sprites/ghost-bored.png',
};

// ── 表情协议（2026-07-11 第五十三批·治"聊天时它没反应"）──
// 关键词猜情绪命中率太低（大部分话什么词都不带→一直待机）。现在让它**自己标注**：
// persona 里告诉它每次回话末尾带 [表情:开心] 这样的小标记（显示层已剥、用户看不见），
// 它说什么心情就是什么心情——即时、准确、真正是它自己选的。标记解析不到才退回关键词猜。
const EXPR_MAP: Record<string, PetAnim> = {
  开心: 'happy', 高兴: 'happy', 难过: 'sad', 委屈: 'sad', 伤心: 'sad', 生气: 'upset', 气鼓鼓: 'upset',
  害羞: 'shy', 好奇: 'curious', 困: 'sleep', 困了: 'sleep', 想睡: 'sleep', 睡觉: 'sleep',
  撒娇: 'love', 贴贴: 'love', 想吃: 'eat', 吃东西: 'eat', 饿了: 'hungry', 玩耍: 'play', 想玩: 'play',
  跳舞: 'dance', 庆祝: 'dance', 惊讶: 'surprised', 吓一跳: 'surprised', 点头: 'nod', 摇头: 'shake',
  发呆: 'daydream', 走神: 'daydream', 打哈欠: 'yawn', 伸懒腰: 'stretch', 挥手: 'wave', 打招呼: 'wave',
  收到礼物: 'gift', 礼物: 'gift', 追逐: 'chase', 摔倒: 'stumble', 洗澡: 'bath', 走路: 'walk', 出门: 'leave',
  兴奋: 'excited', 激动: 'excited', 害怕: 'scared', 怕怕: 'scared', 困惑: 'confused', 不明白: 'confused',
  安心: 'relieved', 放心: 'relieved', 紧张: 'nervous', 忐忑: 'nervous', 得意: 'proud', 骄傲: 'proud',
  孤单: 'lonely', 寂寞: 'lonely', 期待: 'anticipation', 等不及: 'anticipation', 吃醋: 'jealous',
  嫌弃: 'disgusted', 不喜欢: 'disgusted', 无聊: 'bored', 没劲: 'bored',
};
export const EXPR_CHOICES = Object.keys(EXPR_MAP).join('/');
export function parsePetExpression(text: string): PetAnim | null {
  // 取最后一个 [表情:xx]（全半角括号都认）；没有或认不出返回 null
  const matches = [...(text || '').matchAll(/[[【〔［]\s*表情\s*[:：]\s*([^\]】〕］\n]{1,12})\s*[\]】〕］]/g)];
  if (!matches.length) return null;
  const label = matches[matches.length - 1][1].trim();
  if (EXPR_MAP[label]) return EXPR_MAP[label];
  for (const k of Object.keys(EXPR_MAP)) { if (label.includes(k)) return EXPR_MAP[k]; } // 它写"有点开心"也认
  return null;
}

// 聊天内容 → 它此刻的状态（零token关键词法，宁可保守回 idle 也别乱切）。
// 顺序有讲究：情绪强的词先判（生气/贴贴），泛词(玩/吃)后判。
export function classifyPetMood(text: string): PetAnim {
  const t = (text || '').slice(0, 400);
  if (/吃醋|醋坛子|酸溜溜/.test(t)) return 'jealous';
  if (/嫌弃|好恶心|不喜欢这个/.test(t)) return 'disgusted';
  if (/害怕|怕怕|吓人|不敢/.test(t)) return 'scared';
  if (/紧张|忐忑|心慌|担心/.test(t)) return 'nervous';
  if (/困惑|不明白|没懂|什么意思/.test(t)) return 'confused';
  if (/孤单|寂寞|一个人/.test(t)) return 'lonely';
  if (/期待|等不及|好想快点/.test(t)) return 'anticipation';
  if (/无聊|没劲|没意思/.test(t)) return 'bored';
  if (/安心|放心|松口气|还好/.test(t)) return 'relieved';
  if (/兴奋|激动|迫不及待/.test(t)) return 'excited';
  if (/得意|骄傲|厉害吧/.test(t)) return 'proud';
  if (/升级|变强|突破|新等级/.test(t)) return 'levelup';
  if (/吓我|吓到|突然|天哪|不会吧|震惊/.test(t)) return 'surprised';
  if (/害羞|不好意思|脸红|别看我/.test(t)) return 'shy';
  if (/难过|伤心|想哭|呜呜|眼泪/.test(t)) return 'sad';
  if (/哼+|生气|不理你|讨厌|气鼓鼓|不开心|委屈/.test(t)) return 'upset';
  if (/贴贴|抱抱|蹭|喜欢你|爱你|想你|亲亲/.test(t)) return 'love';
  if (/打哈欠|哈欠/.test(t)) return 'yawn';
  if (/伸懒腰|活动一下|舒展/.test(t)) return 'stretch';
  if (/困|睡|晚安|呼噜|梦/.test(t)) return 'sleep';
  if (/下雨|淋湿|雨伞|雨滴/.test(t)) return 'rain';
  if (/再见|拜拜|我走啦|出门/.test(t)) return 'leave';
  if (/回来啦|到家|回家了|纪念品/.test(t)) return 'return';
  if (/礼物|送给你|惊喜给你/.test(t)) return 'gift';
  if (/你好|嗨|早上好|晚上好/.test(t)) return 'wave';
  if (/好呀|嗯嗯|同意|可以的|没问题/.test(t)) return 'nod';
  if (/不要|不行|不可以|拒绝/.test(t)) return 'shake';
  if (/好奇|咦|诶[?？]|什么呀|看看|张望|探头/.test(t)) return 'curious';
  if (/唱|跳舞|庆祝|耶+[!！]|太棒了/.test(t)) return 'dance';
  if (/吃|饿|香|零食|干粮|布丁|饼干/.test(t)) return 'eat';
  if (/玩|游戏|冒险|探险|追|扑/.test(t)) return 'play';
  if (/哈哈|嘿嘿|嘻嘻|开心|好耶|高兴/.test(t)) return 'happy';
  return 'idle';
}

// 情绪广播：聊天里它每说一句 → 分类 → 通知所有正在显示它的 Sprite（聊天迷你宠/宠物小屋）。
export function broadcastPetMood(anim: PetAnim): void {
  try { localStorage.setItem('pet-chat-mood', anim); localStorage.setItem('pet-chat-mood-at', String(Date.now())); } catch { /* 无所谓 */ }
  window.dispatchEvent(new CustomEvent('pet-mood', { detail: { anim } }));
}
export function usePetMood(fallback: PetAnim = 'idle'): PetAnim {
  const [mood, setMood] = useState<PetAnim>(() => {
    const at = Number(localStorage.getItem('pet-chat-mood-at') || 0);
    return Date.now() - at < 60000 ? ((localStorage.getItem('pet-chat-mood') as PetAnim) || fallback) : fallback;
  });
  useEffect(() => {
    let timer: number | null = null;
    const on = (e: Event) => {
      setMood(((e as CustomEvent).detail?.anim as PetAnim) || 'idle');
      if (timer) clearTimeout(timer);
      timer = window.setTimeout(() => setMood(fallback), 45000);
    };
    window.addEventListener('pet-mood', on);
    return () => { window.removeEventListener('pet-mood', on); if (timer) clearTimeout(timer); };
  }, [fallback]);
  return mood;
}

// 贴图表加载（IDB）——多处共用一个 hook
// 2026-07-12 治"每次进小屋先闪默认形象"：①模块级缓存——IDB 只读一次，之后进页面同步拿到，零闪；
// ②首次加载时若 localStorage 标记过"用户传过自定义形象"，初始就别给默认幽灵（返回空表，Sprite 显示
// 空白占位），等真数据回来直接显示用户的形象——默认形象再也不会抢先露脸。
const HAS_CUSTOM_FLAG = 'pet-sprites-has-custom';
let sheetsCache: Record<string, string> | null = null;
export function primePetSheetsCache(custom: Record<string, string>): void {
  sheetsCache = { ...DEFAULT_PET_SHEETS, ...custom };
  try { if (Object.keys(custom).length) localStorage.setItem(HAS_CUSTOM_FLAG, '1'); else localStorage.removeItem(HAS_CUSTOM_FLAG); } catch { /* 无所谓 */ }
}
export function usePetSheets(): Record<string, string> {
  const [sheets, setSheets] = useState<Record<string, string>>(() => {
    if (sheetsCache) return sheetsCache;
    let hasCustom = false;
    try { hasCustom = !!localStorage.getItem(HAS_CUSTOM_FLAG); } catch { /* 无所谓 */ }
    return hasCustom ? {} : { ...DEFAULT_PET_SHEETS };
  });
  useEffect(() => {
    if (sheetsCache) { setSheets(sheetsCache); return; }
    void idbGet<Record<string, string>>(SPRITE_IDB_KEY).then((s) => {
      primePetSheetsCache(s || {});
      setSheets(sheetsCache!);
    });
  }, []);
  return sheets;
}

// ── 装帧校正 v2（2026-07-11 二修：不再按"图宽÷图高"猜格子，改按透明间隙找真实帧边界）──
// GPT 出图不守规矩：总尺寸随机(1024×1024/1536×1024…)、帧宽不是64、甚至画成两行网格。
// v1 按比例切格会把幽灵拦腰切开（"左右被截+留白"的真凶：切片位置和画的内容对不上）。
// v2：扫 alpha 找内容的行带/列带 → 按空隙聚成"真实的帧"（优先凑成该动作的期望帧数，凑不齐用自然分段）→
// 每帧内容取包围盒、原分辨率居中重排成干净的等宽方帧条。结果缓存；任何一步失败退回原图，绝不把宠物搞没。
const fixedSheetCache = new Map<string, string>();
// 解码就绪缓存（2026-07-12）：rawSheet → 归一化后的图和尺寸，二次挂载零等待零闪烁
const readyCache = new Map<string, { url: string; w: number; h: number }>();

// 一维内容带聚类：has[i]=该行/列有内容。gap<minGap 的断口当作同一坨（漂浮小装饰不被拆成独立帧）。
function clusterBands(has: boolean[], minGap: number): Array<{ a: number; b: number }> {
  const out: Array<{ a: number; b: number }> = [];
  let i = 0;
  while (i < has.length) {
    if (!has[i]) { i++; continue; }
    let a = i, b = i;
    while (i < has.length) {
      if (has[i]) { b = i; i++; continue; }
      let j = i;
      while (j < has.length && !has[j]) j++;
      if (j - i < minGap && j < has.length) { i = j; continue; } // 小断口：并进当前帧
      break;
    }
    out.push({ a, b });
  }
  return out;
}

function normalizeSheet(src: string, img: HTMLImageElement, expectedFrames?: number): string {
  const key = `${src.slice(0, 80)}|${src.length}|${expectedFrames || 0}`;
  const cached = fixedSheetCache.get(key);
  if (cached) return cached;
  try {
    const w = img.naturalWidth, h = img.naturalHeight;
    if (w * h > 4096 * 4096) return src; // 离谱大图不折腾
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    if (!cx) return src;
    cx.drawImage(img, 0, 0);
    const d = cx.getImageData(0, 0, w, h).data;
    const hasAt = (x: number, y: number) => d[(y * w + x) * 4 + 3] > 16;
    // ① 行带：支持 GPT 画成上下多行的网格
    const rowHas: boolean[] = new Array(h).fill(false);
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) { if (hasAt(x, y)) { rowHas[y] = true; break; } } }
    const rowBands = clusterBands(rowHas, Math.max(3, Math.round(h * 0.04)));
    if (!rowBands.length || rowBands.length > 6) return src;
    // ② 每行内按列空隙聚帧：自适应 minGap——从小到大试，能凑成"期望帧数"就用那个（治漂浮装饰被拆/相邻帧被并）
    interface Cell { x0: number; x1: number; y0: number; y1: number }
    const cells: Cell[] = [];
    for (const rb of rowBands) {
      const colHas: boolean[] = new Array(w).fill(false);
      for (let x = 0; x < w; x++) { for (let y = rb.a; y <= rb.b; y++) { if (hasAt(x, y)) { colHas[x] = true; break; } } }
      const wantPerRow = expectedFrames && rowBands.length ? Math.ceil(expectedFrames / rowBands.length) : 0;
      let best = clusterBands(colHas, Math.max(4, Math.round(w * 0.01)));
      if (wantPerRow) {
        for (let g = 2; g <= Math.round(w / 6); g += 2) {
          const c = clusterBands(colHas, g);
          if (c.length === wantPerRow) { best = c; break; }
          if (c.length < wantPerRow) break; // 再放大间隙只会更少，到此为止用当前最接近的
          best = c;
        }
      }
      for (const cb of best) {
        // 帧内容的纵向包围盒（在这一行带里精确到内容）
        let y0 = rb.b, y1 = rb.a;
        for (let y = rb.a; y <= rb.b; y++) { for (let x = cb.a; x <= cb.b; x++) { if (hasAt(x, y)) { if (y < y0) y0 = y; if (y > y1) y1 = y; break; } } }
        cells.push({ x0: cb.a, x1: cb.b, y0, y1 });
      }
    }
    if (!cells.length || cells.length > 30) return src;
    // ③ 重排：等宽方帧条，内容原分辨率居中（不缩放=像素最锐），帧边=最大内容边/0.88（周围留一点呼吸）
    let maxDim = 0;
    for (const c of cells) maxDim = Math.max(maxDim, c.x1 - c.x0 + 1, c.y1 - c.y0 + 1);
    if (!maxDim) return src;
    const F = Math.ceil(maxDim / 0.88);
    if (F * cells.length > 8192) return src;
    const out = document.createElement('canvas');
    out.width = F * cells.length; out.height = F;
    const ox = out.getContext('2d');
    if (!ox) return src;
    ox.imageSmoothingEnabled = false;
    cells.forEach((c, i) => {
      const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
      ox.drawImage(cv, c.x0, c.y0, cw, ch, i * F + Math.round((F - cw) / 2), Math.round((F - ch) / 2), cw, ch);
    });
    const url = out.toDataURL('image/png');
    fixedSheetCache.set(key, url);
    return url;
  } catch { return src; } // canvas 异常 → 原图照播
}

export function PetSprite({ anim: wantAnim, sheets, size = 96 }: { anim: PetAnim; sheets: Record<string, string>; size?: number }) {
  // 播完回待机（2026-07-12 治"聊天页宠物卡住不动"）：非循环动作（开心/委屈/贴贴…占一大半）
  // CSS 动画播一遍后会定格在第一帧永远不动——尤其聊天迷你宠的情绪存在 localStorage，
  // 一进页面就是定格状态。现在非循环动作播完自动切回"待机漂浮"循环，宠物永远是活的。
  const [donePlaying, setDonePlaying] = useState(false);
  useEffect(() => {
    setDonePlaying(false);
    const d = ANIM_DEF[wantAnim] || ANIM_DEF.idle;
    if (d.loop) return;
    const t = setTimeout(() => setDonePlaying(true), Math.max(300, (d.frames / d.fps) * 1000) + 250);
    return () => clearTimeout(t);
  }, [wantAnim]);
  const anim: PetAnim = donePlaying ? 'idle' : wantAnim;
  // 用户曾上传过一张坏图/旧缓存缺帧时，不能把整个小屋渲染成空白：
  // 每个动作都沿用项目内置母版，idle 再作为最后一道兜底。
  const rawSheet = sheets[anim] || sheets['idle'] || DEFAULT_PET_SHEETS[anim] || DEFAULT_PET_SHEETS.idle;
  const def = ANIM_DEF[anim] || ANIM_DEF.idle;
  // 解码结果也做模块级缓存（2026-07-12 治闪烁）：同一张贴图第二次挂载直接同步就绪，
  // 不再经历"emoji兜底→真图"的一闪。加载中显示同尺寸空白占位；真加载失败才退回 emoji。
  const [ready, setReady] = useState<{ url: string; w: number; h: number } | null>(() => (rawSheet ? readyCache.get(rawSheet) || null : null));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!rawSheet) { setReady(null); return; }
    const cached = readyCache.get(rawSheet);
    if (cached) { setReady(cached); return; }
    setReady(null);
    let dead = false;
    const done = (r: { url: string; w: number; h: number }) => { readyCache.set(rawSheet, r); if (!dead) setReady(r); };
    const img = new Image();
    img.onload = () => {
      if (dead) return;
      const url = normalizeSheet(rawSheet, img);
      if (url === rawSheet) { done({ url, w: img.naturalWidth, h: img.naturalHeight }); return; }
      const img2 = new Image();
      img2.onload = () => done({ url, w: img2.naturalWidth, h: img2.naturalHeight });
      img2.src = url;
    };
    img.onerror = () => { if (!dead) { setReady(null); setFailed(true); } };
    img.src = rawSheet;
    return () => { dead = true; };
  }, [rawSheet]);
  const sheet = ready?.url;
  const dims = ready ? { w: ready.w, h: ready.h } : null;
  if (!sheet || !dims) {
    if (!failed) return <div style={{ width: size, height: size }} />; // 加载中：空白占位，不闪默认形象
    return <div className="select-none animate-bounce" style={{ animationDuration: '2.4s', fontSize: size * 0.62, lineHeight: 1 }}>{ANIM_EMOJI[anim] || '👻'}</div>;
  }
  const frames = Math.max(1, Math.round(dims.w / dims.h)); // 帧宽=图高（方形帧），按图自动算
  const scale = size / dims.h;
  const kf = `pet-steps-${anim}-${frames}-${size}`; // 名字带尺寸/帧数，多实例不互踩
  // 用 <img> 而不是 background-image 播帧（2026-07-11 治"iOS上模糊"）：iOS Safari 对背景图的
  // image-rendering:pixelated 支持很差(放大走平滑=糊成一团)，<img> 上的 pixelated 才可靠。
  // maxWidth:'none' 必须写死——全局 CSS 的 img{max-width:100%} 会把整条帧带压扁。
  return (
    <div style={{ width: size, height: size, overflow: 'hidden', position: 'relative' }}>
      <img
        src={sheet} alt="" draggable={false} decoding="async"
        style={{
          position: 'absolute', left: 0, top: 0,
          width: dims.w * scale, height: size, maxWidth: 'none',
          imageRendering: 'pixelated',
          animation: `${kf} ${Math.max(0.3, frames / def.fps)}s steps(${frames}) ${def.loop ? 'infinite' : '1'}`,
        }}
      />
      <style>{`@keyframes ${kf} { from { transform: translateX(0); } to { transform: translateX(-${dims.w * scale}px); } }`}</style>
    </div>
  );
}
