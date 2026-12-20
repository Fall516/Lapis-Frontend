// 1110·麦克风音量分析的共用接线（通话录音机、输入框声纹条共用一份写法）
//
// iPhone 只在点按的同步段里放行音频引擎；悬空（没接到输出端）的 AnalyserNode 在 iPhone 上可能读到全平。
// 所以：AudioContext 在点按同步段里建并 resume；analyser 经零增益节点接到 destination——扬声器里永远无声，
// 麦克风原声绝不直接接扬声器；MediaRecorder 直接录轨道，不经过这张图，录音与转写不受影响。

/** 必须在点按的同步段里调用（任何 await 之前）。不支持 Web Audio 时返回 null。 */
export function createTapAudioContext(): AudioContext | null {
  try {
    const Ctor: typeof AudioContext | undefined = (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
    if (!Ctor) return null;
    const context = new Ctor();
    void context.resume().catch(() => {});
    return context;
  } catch {
    return null;
  }
}

/** source → analyser → 零增益 → destination；detach 断开这三段（可重复调用）。连线失败时已接上的部分先断开再抛出。 */
export function attachSilentAnalyser(context: AudioContext, source: AudioNode, fftSize = 1024): { analyser: AnalyserNode; detach: () => void } {
  const analyser = context.createAnalyser();
  analyser.fftSize = fftSize;
  const mute = context.createGain();
  mute.gain.value = 0;
  const detach = () => {
    try { source.disconnect(analyser); } catch {}
    try { analyser.disconnect(mute); } catch {}
    try { mute.disconnect(context.destination); } catch {}
  };
  try {
    source.connect(analyser);
    analyser.connect(mute);
    mute.connect(context.destination);
  } catch (error) {
    detach();
    throw error;
  }
  return { analyser, detach };
}
