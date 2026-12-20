// 1106·实时语音通话 · 常驻播放器与音频上下文（主控设计审查 P1-1 / P2-C）
//
// iOS PWA 只对「在用户手势里创建并播放过」的媒体元素放行。通话每一轮第一句都在
// 转写 + 模型 + 合成之后才播，没有手势可依附；所以必须在点击「语音通话」/「接听」的
// 事件处理器里**同步**建一个常驻 <audio> 播一段静音，之后所有句子复用同一个元素。
// 这个模块只持有单例，不碰 tts.ts 的缓存/指纹；ttsStop 只会 pause 它，不会销毁。

import { createTapAudioContext } from '../micAnalyser.ts';

let player: HTMLAudioElement | null = null;
let context: AudioContext | null = null;
let silentWavUri: string | null = null;

/** 0.1s 8kHz 单声道 8bit 静音 WAV，运行时拼 data URI（零网络、零资源文件）。 */
export function silentWavDataUri(): string {
  if (silentWavUri) return silentWavUri;
  const sampleRate = 8000; const samples = 800;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => { for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + samples, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  ascii(36, 'data'); view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8bit PCM 的 0 电平是 128
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  silentWavUri = `data:audio/wav;base64,${btoa(binary)}`;
  return silentWavUri;
}

/**
 * 必须在用户手势的同步阶段调用（click/touchend handler 里、任何 await 之前）。
 * 首次创建常驻播放器并立刻播静音完成解锁；之后每次调用都复用同一元素（下一通电话也复用）。
 */
export function unlockCallPlayer(): HTMLAudioElement {
  if (!player) {
    player = new Audio();
    (player as any).playsInline = true;
    player.preload = 'auto';
  }
  const el = player;
  try {
    el.src = silentWavDataUri();
    const attempt = el.play();
    if (attempt && typeof (attempt as Promise<void>).catch === 'function') (attempt as Promise<void>).catch(() => {});
  } catch {
    // 解锁失败不致命：后续句子播放时会得到 NotAllowedError，由通话壳提示「点一下继续」
  }
  return el;
}

/** 当前常驻播放器（未解锁过则为 null）。 */
export function callPlayer(): HTMLAudioElement | null {
  return player;
}

/** 输入侧 AudioContext（静音检测用）：手势里建一次，整通复用；回前台在「继续」手势里 resume。 */
export function ensureCallAudioContext(): AudioContext | null {
  try {
    if (!context || context.state === 'closed') context = createTapAudioContext();
    if (!context) return null;
    if (context.state === 'suspended' || (context.state as string) === 'interrupted') void context.resume().catch(() => {});
    return context;
  } catch {
    return null;
  }
}

export function callAudioContext(): AudioContext | null {
  return context;
}
