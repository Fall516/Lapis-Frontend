// 1106·实时语音通话 · 麦克风与分段（主控设计审查 P2-C / P2-H）
//
// 整通电话只申请一条 MediaStream（speaking 期间不采样但不 stop 轨道，避免 iOS 每轮重新申请、
// PlayAndRecord 会话反复切换）；静音判停复用输入框同一套 createSpeechActivityMonitor
// （噪声底自适应、320ms 起算、1.5s 停顿、8s 无声），通话只是在它的 'pause' 之上再多等
// (pauseMs - 1500)ms 的持续安静才判完——零复制；speechActivity.ts 只加了一个可选的 onHeardSpeech 回调（输入框不传、行为不变）。

import { createSpeechActivityMonitor } from '../speechActivity.ts';
import { attachSilentAnalyser } from '../micAnalyser.ts';

export const CALL_SILENCE_DEFAULT_MS = 2000;
export const CALL_SILENCE_MIN_MS = 1200;
export const CALL_SILENCE_MAX_MS = 3500;
const INPUT_PAUSE_MS = 1500; // speechActivity 的既有停顿阈值（不改它，只在其上追加）

export function clampCallSilence(ms: number | undefined): number {
  const value = Number(ms);
  if (!Number.isFinite(value)) return CALL_SILENCE_DEFAULT_MS;
  return Math.max(CALL_SILENCE_MIN_MS, Math.min(CALL_SILENCE_MAX_MS, Math.round(value)));
}

/**
 * 包一层既有 monitor：它说 'pause' 之后还要连续安静 extra 毫秒才真正判完；中途回到 'listening' 就重置。
 * 'silent'（8s 没人声）原样透传。
 */
export function createCallSpeechMonitor(startedAt: number, pauseMs = CALL_SILENCE_DEFAULT_MS, onHeardSpeech?: () => void) {
  // 「又开口了」用既有 monitor 自己的 heardSpeech（自适应阈值 + 320ms 起算），与判停完全同口径，不另设能量门
  const base = createSpeechActivityMonitor(startedAt, onHeardSpeech);
  const extra = Math.max(0, clampCallSilence(pauseMs) - INPUT_PAUSE_MS);
  let pauseSince: number | null = null;
  return (energy: number, now: number): 'listening' | 'pause' | 'silent' => {
    const state = base(energy, now);
    if (state === 'silent') return 'silent';
    if (state === 'pause') {
      if (pauseSince == null) pauseSince = now;
      return now - pauseSince >= extra ? 'pause' : 'listening';
    }
    pauseSince = null;
    return 'listening';
  };
}

export type SegmentReason = 'pause' | 'silent' | 'stopped' | 'error';
export interface CallSegment { blob: Blob | null; durationMs: number; reason: SegmentReason; error?: string }

export function pickRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  // 与输入框一致：iPhone Safari 原生 mp4/aac 优先，扩展名与 MIME 端到端对齐
  const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
  return candidates.find((mime) => typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(mime)) || '';
}

export function callMediaSupported(): boolean {
  return !!(typeof window !== 'undefined' && window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined');
}

export interface CallRecorder {
  /** 录一段：说完停顿 pauseMs 判完 / 8s 无声 / 外部 stop；resolve 后轨道仍保留。onSpeech = monitor 判定真的听到人声（一次）。 */
  listen(options: { pauseMs: number; onEnergy?: (energy: number) => void; onSpeech?: () => void }): Promise<CallSegment>;
  /** 结束当前这一段（不释放轨道）。 */
  stop(): void;
  /** 用户主动点「说完立发」：以 pause 结束当前录音段并立即进入转写发送（不释放轨道）。 */
  flush(): void;
  /** 挂断/隐藏/轨道失效：停段 + 释放轨道。释放后 listen 立即以 error 结束，不再复用死流。 */
  release(): void;
  /** 轨道 ended/mute 或已 release：这台录音机不能再用，调用方须重新 openCallRecorder。 */
  readonly dead: boolean;
  readonly stream: MediaStream;
}

/**
 * 必须在手势链内调用（getUserMedia）。context 由 callAudio.ensureCallAudioContext 在同一手势里建好。
 * cancelled：授权返回时通话已挂断/卸载 → 新流就地 stop 全部轨道并返回 null，不交给调用方。
 */
export async function openCallRecorder(context: AudioContext | null, onTrackLost: () => void, cancelled?: () => boolean): Promise<CallRecorder | null> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  if (cancelled?.()) { stream.getTracks().forEach((track) => { try { track.stop(); } catch {} }); return null; }
  if (context && context.state !== 'running') { void context.resume().catch(() => {}); }
  let dead = false;
  const markDead = () => {
    if (dead) return;
    dead = true;
    current?.finish('error');
    onTrackLost();
  };
  for (const track of stream.getAudioTracks()) {
    track.onended = () => markDead();
    track.onmute = () => markDead();
  }
  let current: { recorder: MediaRecorder; finish: (reason: SegmentReason, manual?: boolean) => void } | null = null;
  let released = false;
  const source = context ? safeSource(context, stream) : null;

  const listen = (options: { pauseMs: number; onEnergy?: (energy: number) => void; onSpeech?: () => void }): Promise<CallSegment> => new Promise((resolve) => {
    // 同一时刻只录一段：仍在录的旧段先以 stopped 交回（stop() 只管 current，并录的旧段会把同一句话再交一次）
    current?.finish('stopped');
    if (released || dead || !stream.active) { resolve({ blob: null, durationMs: 0, reason: 'error' }); return; }
    const mime = pickRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      resolve({ blob: null, durationMs: 0, reason: 'error' }); return;
    }
    const chunks: Blob[] = [];
    const startedAt = performance.now();
    let settled = false;
    let manualFlushed = false;
    let frame = 0;
    let analyser: AnalyserNode | null = null;
    let detachAnalyser: (() => void) | null = null;
    let reasonOut: SegmentReason = 'stopped';
    const finish = (reason: SegmentReason, manual = false) => {
      if (settled) return;
      settled = true; reasonOut = reason; manualFlushed = manual;
      if (frame) cancelAnimationFrame(frame);
      // 每段一个 AnalyserNode（及其零增益节点）：不论 pause/silent/stopped/error 都断开，不在 destination 上堆积
      if (analyser && source) { try { source.disconnect(analyser); } catch {} }
      detachAnalyser?.();
      current = null;
      try { if (recorder.state !== 'inactive') recorder.stop(); else onStopped(); } catch { onStopped(); }
    };
    const onStopped = () => {
      const blob = chunks.length ? new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' }) : null;
      const elapsed = performance.now() - startedAt;
      resolve({ blob: reasonOut === 'pause' || reasonOut === 'stopped' ? blob : null, durationMs: manualFlushed && blob ? Math.max(500, elapsed) : elapsed, reason: reasonOut });
    };
    const monitor = createCallSpeechMonitor(startedAt, options.pauseMs, options.onSpeech);
    let chunkFloor = 0;
    recorder.ondataavailable = (event) => {
      const sz = event.data?.size || 0;
      if (sz) chunks.push(event.data);
      // iOS Safari 在 getUserMedia 切换通话会话后常把 AudioContext 置为 suspended/interrupted：
      // 此时用 250ms 编码分片字节波动驱动同一套自适应判停器兜底，并持续尝试唤醒 context。
      if (!settled && (!context || context.state !== 'running') && sz > 0) {
        if (context) void context.resume().catch(() => {});
        chunkFloor = chunkFloor <= 0 ? sz : Math.min(chunkFloor * 0.98 + sz * 0.02, sz);
        const ratio = chunkFloor > 0 ? Math.max(0, (sz - chunkFloor) / Math.max(120, chunkFloor)) : 0;
        const pseudoEnergy = Math.min(0.08, ratio * 0.025);
        options.onEnergy?.(pseudoEnergy);
        const st = monitor(pseudoEnergy, performance.now());
        if (st === 'pause') { finish('pause'); return; }
        if (st === 'silent') { finish('silent'); }
      }
    };
    recorder.onstop = () => onStopped();
    recorder.onerror = () => finish('error');
    current = { recorder, finish };
    try { recorder.start(250); } catch { finish('error'); return; }

    // 能量采样：与输入框同一算法（AnalyserNode 时域均值），context 不可用则由上方分片波动或手动立发兜底
    if (context && source) {
      // 经零增益接到输出端：iPhone 上悬空的 analyser 可能读到全平，通话就永远判不出「说完了」
      try { const tap = attachSilentAnalyser(context, source); analyser = tap.analyser; detachAnalyser = tap.detach; } catch { analyser = null; }
      if (analyser) {
        const node = analyser;
        const samples = new Uint8Array(node.fftSize);
        const tick = () => {
          if (settled) return;
          if (context.state !== 'running') {
            void context.resume().catch(() => {});
            frame = requestAnimationFrame(tick);
            return;
          }
          node.getByteTimeDomainData(samples);
          let energy = 0;
          for (const sample of samples) energy += Math.abs(sample - 128) / 128;
          const averageEnergy = energy / samples.length;
          options.onEnergy?.(averageEnergy);
          const now = performance.now();
          const state = monitor(averageEnergy, now);
          if (state === 'pause') { finish('pause'); return; }
          if (state === 'silent') { finish('silent'); return; }
          frame = requestAnimationFrame(tick);
        };
        void context.resume().catch(() => {});
        frame = requestAnimationFrame(tick);
      }
    }
  });

  return {
    stream,
    get dead() { return dead || released; },
    listen,
    stop() { current?.finish('stopped'); },
    flush() { current?.finish('pause', true); },
    release() {
      released = true;
      current?.finish('stopped');
      try { source?.disconnect(); } catch {}
      stream.getTracks().forEach((track) => { try { track.onended = null; track.onmute = null; track.stop(); } catch {} });
    },
  };
}

function safeSource(context: AudioContext, stream: MediaStream): MediaStreamAudioSourceNode | null {
  try { return context.createMediaStreamSource(stream); } catch { return null; }
}
