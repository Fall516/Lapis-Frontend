// 1110·用户语音条的本机声学特征（零网络、零模型）。
// analyzeVoiceSamples 是纯函数（输入单声道 Float32Array 采样），便于单测；手机 WebKit 的解码只在
// decodeRecordingSamples 里，失败就返回 null——算不出来就不写声音描述，绝不编造。
// 描述词一律按「这个用户自己平时」比较：音量、音高水平没有个人基线时不下结论；
// 语速/停顿/起伏这类无量纲指标用宽松先验起步，随用户自己的录音逐步收敛到个人尺度。

export interface VoiceAcoustics {
  durationSec: number;
  voicedSec: number;
  /** 第一声到最后一声之间，≥200ms 的静段占比。 */
  pauseRatio: number;
  /** 有声帧平均电平（dBFS）。 */
  loudnessDb: number;
  /** 有声帧电平标准差（dB），越大=音量起伏越大。 */
  loudnessSpreadDb: number;
  pitchHz: number | null;
  /** 音高相对中位数的标准差（半音），越大=语调起伏越大。 */
  pitchSpreadSemitones: number | null;
  /** 1111：第一声到最后一声的时长（不含首尾静音）；旧数据没有这一项。 */
  spanSec?: number;
  /** 1111 二期：说话跨度内 ≥0.4s 的静段个数（通话合并时各段之间也算一次）；旧数据没有。 */
  pauseCount?: number;
  /** 1111 二期：说话跨度内最长静段（秒）。 */
  longestPauseSec?: number;
  /** 1202 六维声学增强：句尾 30% 相对前段中位音高差（半音，正=上扬疑问/撒娇，负=回落轻叹）。 */
  endingPitchDeltaSemitones?: number | null;
  /** 1202 六维声学增强：后半段相对前半段有声能量节拍比（>1.48 渐快，<0.64 渐缓）。 */
  tempoShiftRatio?: number | null;
  /** 1202 六维声学增强：开口前犹豫静默时长（秒）。 */
  leadingSilenceSec?: number;
  /** 1202 六维声学增强：峰值相对底噪信噪比（dB）。 */
  snrDb?: number;
}

const FRAME_SEC = 0.02;
const PAUSE_MIN_FRAMES = 10;
const COUNTED_PAUSE_FRAMES = 20;
const PITCH_MIN_HZ = 70;
const PITCH_MAX_HZ = 400;
const PITCH_WINDOW_SEC = 0.03;
const PITCH_FRAME_STEP = 3;
const PITCH_MIN_CORRELATION = 0.5;
const PITCH_MIN_FRAMES = 8;

function meanAndSpread(values: number[]): { mean: number; spread: number } {
  if (!values.length) return { mean: 0, spread: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, spread: Math.sqrt(variance) };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function estimatePitch(signal: Float32Array, start: number, window: number, minLag: number, maxLag: number, rate: number): number | null {
  if (start + window + maxLag + 1 > signal.length) return null;
  let energy0 = 0;
  for (let i = 0; i < window; i += 1) energy0 += signal[start + i] ** 2;
  if (energy0 <= 0) return null;
  const corr = new Float64Array(maxLag + 2);
  let best = -1;
  for (let lag = minLag - 1; lag <= maxLag + 1; lag += 1) {
    let cross = 0, energyLag = 0;
    for (let i = 0; i < window; i += 1) {
      const lagged = signal[start + i + lag];
      cross += signal[start + i] * lagged;
      energyLag += lagged * lagged;
    }
    const value = energyLag > 0 ? cross / Math.sqrt(energy0 * energyLag) : 0;
    corr[lag] = value;
    if (lag >= minLag && lag <= maxLag && value > best) best = value;
  }
  if (best < PITCH_MIN_CORRELATION) return null;
  // 取最短的、接近最高相关的局部峰：避免把两倍周期（低八度）当成音高。
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    const value = corr[lag];
    if (value < best * 0.9 || value < corr[lag - 1] || value < corr[lag + 1]) continue;
    const denom = corr[lag - 1] - 2 * value + corr[lag + 1];
    const offset = denom < 0 ? 0.5 * (corr[lag - 1] - corr[lag + 1]) / denom : 0;
    const refined = lag + Math.max(-0.5, Math.min(0.5, offset));
    return rate / refined;
  }
  return null;
}

export function analyzeVoiceSamples(samples: Float32Array, sampleRate: number): VoiceAcoustics | null {
  if (!(samples instanceof Float32Array) || !Number.isFinite(sampleRate) || sampleRate < 4000) return null;
  const durationSec = samples.length / sampleRate;
  if (durationSec < 0.3) return null;
  const frameLen = Math.max(1, Math.round(sampleRate * FRAME_SEC));
  const frameCount = Math.floor(samples.length / frameLen);
  if (frameCount < 10) return null;
  const rms = new Float64Array(frameCount);
  for (let f = 0; f < frameCount; f += 1) {
    let sum = 0;
    for (let i = f * frameLen, end = i + frameLen; i < end; i += 1) {
      const value = samples[i];
      if (Number.isFinite(value)) sum += value * value;
    }
    rms[f] = Math.sqrt(sum / frameLen);
  }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
  const peak = pct(0.98);
  if (!(peak > 1e-4)) return null;
  // 阈值全部相对这段录音自己的底噪与峰值，不用绝对音量。
  const threshold = Math.min(Math.max(pct(0.1) * 3, peak * 0.06, 1e-4), peak * 0.5);
  const voiced = Array.from(rms, (value) => value > threshold);
  const first = voiced.indexOf(true);
  const last = voiced.lastIndexOf(true);
  if (first < 0) return null;
  let voicedCount = 0, pauseFrames = 0, run = 0, pauseCount = 0, longestPause = 0;
  for (let f = first; f <= last; f += 1) {
    if (voiced[f]) {
      voicedCount += 1;
      if (run >= PAUSE_MIN_FRAMES) pauseFrames += run;
      if (run >= COUNTED_PAUSE_FRAMES) pauseCount += 1;
      longestPause = Math.max(longestPause, run);
      run = 0;
    } else run += 1;
  }
  const spanFrames = last - first + 1;
  const levels: number[] = [];
  for (let f = first; f <= last; f += 1) if (voiced[f]) levels.push(20 * Math.log10(Math.max(rms[f], 1e-9)));
  const loudness = meanAndSpread(levels);

  const factor = Math.max(1, Math.round(sampleRate / 8000));
  const rate = sampleRate / factor;
  const decimated = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < decimated.length; i += 1) {
    let sum = 0;
    for (let j = 0; j < factor; j += 1) sum += samples[i * factor + j] || 0;
    decimated[i] = sum / factor;
  }
  const window = Math.round(rate * PITCH_WINDOW_SEC);
  const minLag = Math.max(2, Math.floor(rate / PITCH_MAX_HZ));
  const maxLag = Math.ceil(rate / PITCH_MIN_HZ);
  const pitches: number[] = [];
  for (let f = first; f <= last; f += PITCH_FRAME_STEP) {
    if (!voiced[f]) continue;
    const hz = estimatePitch(decimated, Math.floor((f * frameLen) / factor), window, minLag, maxLag, rate);
    if (hz && hz >= PITCH_MIN_HZ && hz <= PITCH_MAX_HZ) pitches.push(hz);
  }
  let pitchHz: number | null = null;
  let pitchSpreadSemitones: number | null = null;
  let endingPitchDeltaSemitones: number | null = null;
  if (pitches.length >= PITCH_MIN_FRAMES) {
    pitchHz = median(pitches);
    const semis = pitches.map((hz) => 12 * Math.log2(hz / pitchHz!)).filter((value) => Math.abs(value) <= 12);
    if (semis.length >= PITCH_MIN_FRAMES) pitchSpreadSemitones = meanAndSpread(semis).spread;
    if (pitches.length >= 10) {
      const splitAt = Math.max(4, Math.floor(pitches.length * 0.7));
      const headMed = median(pitches.slice(0, splitAt));
      const tailMed = median(pitches.slice(splitAt));
      if (headMed > 0 && tailMed > 0) {
        const delta = 12 * Math.log2(tailMed / headMed);
        if (Number.isFinite(delta) && Math.abs(delta) <= 12) endingPitchDeltaSemitones = delta;
      }
    }
  }
  let tempoShiftRatio: number | null = null;
  if (spanFrames >= Math.round(2.2 / FRAME_SEC)) {
    const mid = first + Math.floor(spanFrames / 2);
    let firstChanges = 0, secondChanges = 0;
    for (let f = first + 1; f < mid; f += 1) if (voiced[f] !== voiced[f - 1] || Math.abs(rms[f] - rms[f - 1]) > peak * 0.14) firstChanges += 1;
    for (let f = mid + 1; f <= last; f += 1) if (voiced[f] !== voiced[f - 1] || Math.abs(rms[f] - rms[f - 1]) > peak * 0.14) secondChanges += 1;
    if (firstChanges >= 2 || secondChanges >= 2) {
      tempoShiftRatio = (secondChanges + 1) / (firstChanges + 1);
    }
  }
  const noiseFloor = Math.max(pct(0.1), 1e-6);
  const snrDb = 20 * Math.log10(Math.max(peak, 1e-6) / noiseFloor);
  return {
    durationSec,
    voicedSec: voicedCount * FRAME_SEC,
    pauseRatio: pauseFrames / spanFrames,
    loudnessDb: loudness.mean,
    loudnessSpreadDb: loudness.spread,
    pitchHz,
    pitchSpreadSemitones,
    spanSec: spanFrames * FRAME_SEC,
    pauseCount,
    longestPauseSec: longestPause * FRAME_SEC,
    endingPitchDeltaSemitones,
    tempoShiftRatio,
    leadingSilenceSec: first * FRAME_SEC,
    snrDb,
  };
}

/**
 * 1111：一句话分几段录（通话的尾句合并窗）时，把各段的特征合成一份，再按同一套个人尺度描述。
 * 时长相加；停顿按各段说话跨度加权；音量/音高按有声时长加权，起伏用合并后的总体标准差。
 */
export function mergeVoiceAcoustics(list: ReadonlyArray<VoiceAcoustics | null | undefined>): VoiceAcoustics | null {
  const parts = list.filter((item): item is VoiceAcoustics => !!item);
  if (parts.length <= 1) return parts[0] || null;
  const sum = (pick: (item: VoiceAcoustics) => number) => parts.reduce((total, item) => total + pick(item), 0);
  const span = (item: VoiceAcoustics) => item.spanSec ?? item.durationSec;
  const pooled = (items: Array<{ weight: number; mean: number; spread: number }>) => {
    const weight = items.reduce((total, item) => total + item.weight, 0);
    if (!(weight > 0)) return null;
    const mean = items.reduce((total, item) => total + item.weight * item.mean, 0) / weight;
    const variance = items.reduce((total, item) => total + item.weight * (item.spread ** 2 + (item.mean - mean) ** 2), 0) / weight;
    return { mean, spread: Math.sqrt(variance) };
  };
  const spanTotal = sum(span);
  const loudness = pooled(parts.map((item) => ({ weight: item.voicedSec, mean: item.loudnessDb, spread: item.loudnessSpreadDb })));
  const pitched = parts.filter((item) => item.pitchHz);
  const pitch = pooled(pitched.map((item) => ({ weight: item.voicedSec, mean: 12 * Math.log2(item.pitchHz! / 100), spread: item.pitchSpreadSemitones ?? 0 })));
  const spreadKnown = pitched.some((item) => item.pitchSpreadSemitones !== null);
  const counted = parts.every((item) => typeof item.pauseCount === 'number');
  return {
    durationSec: sum((item) => item.durationSec),
    voicedSec: sum((item) => item.voicedSec),
    pauseRatio: spanTotal > 0 ? sum((item) => item.pauseRatio * span(item)) / spanTotal : 0,
    loudnessDb: loudness?.mean ?? parts[0].loudnessDb,
    loudnessSpreadDb: loudness?.spread ?? parts[0].loudnessSpreadDb,
    pitchHz: pitch ? 100 * 2 ** (pitch.mean / 12) : null,
    pitchSpreadSemitones: pitch && spreadKnown ? pitch.spread : null,
    spanSec: spanTotal,
    ...(counted ? {
      pauseCount: sum((item) => item.pauseCount!) + parts.length - 1,
      longestPauseSec: Math.max(...parts.map((item) => item.longestPauseSec ?? 0)),
    } : {}),
    endingPitchDeltaSemitones: parts.at(-1)?.endingPitchDeltaSemitones ?? null,
    tempoShiftRatio: parts.at(-1)?.tempoShiftRatio ?? null,
    leadingSilenceSec: parts[0]?.leadingSilenceSec,
    snrDb: parts[0]?.snrDb,
  };
}

// ── 个人相对尺度 ───────────────────────────────────────────────────────
type MetricName = 'rate' | 'pause' | 'loudness' | 'loudnessSpread' | 'pitch' | 'pitchSpread';
interface MetricStat { n: number; mean: number; m2: number }
export interface VoiceBaseline { v: 1; metrics: Partial<Record<MetricName, MetricStat>> }

/** 无量纲指标的宽松起步先验（相当于 4 条「普通人」录音），会被用户自己的录音稀释。 */
const PRIORS: Partial<Record<MetricName, { mean: number; sd: number }>> = {
  rate: { mean: 4.5, sd: 1.3 },
  pause: { mean: 0.18, sd: 0.1 },
  loudnessSpread: { mean: 6, sd: 2 },
  pitchSpread: { mean: 2.5, sd: 1 },
};
const SD_FLOOR: Record<MetricName, number> = { rate: 0.5, pause: 0.05, loudness: 2, loudnessSpread: 1, pitch: 1, pitchSpread: 0.5 };
const PRIOR_WEIGHT = 4;
const OWN_SAMPLES_WITHOUT_PRIOR = 3;
const BASELINE_CAP = 40;
const CUE_Z = 1.25;
const MAX_ACOUSTIC_CUES = 3;
const CUE_RULES: Array<{ metric: MetricName; high?: string; low?: string }> = [
  { metric: 'rate', high: '语速偏快', low: '语速偏慢' },
  { metric: 'pitchSpread', high: '语调起伏大', low: '语调很平' },
  { metric: 'loudness', high: '声音偏大', low: '声音偏轻' },
  { metric: 'pitch', high: '音调偏高', low: '音调偏低' },
  { metric: 'loudnessSpread', high: '音量起伏大' },
  { metric: 'pause', high: '停顿较多' },
];

export function emptyVoiceBaseline(): VoiceBaseline {
  return { v: 1, metrics: {} };
}

function isBaseline(value: unknown): value is VoiceBaseline {
  return !!value && typeof value === 'object' && (value as VoiceBaseline).v === 1
    && !!(value as VoiceBaseline).metrics && typeof (value as VoiceBaseline).metrics === 'object';
}

export function normalizeVoiceBaseline(value: unknown): VoiceBaseline {
  if (!isBaseline(value)) return emptyVoiceBaseline();
  const metrics: VoiceBaseline['metrics'] = {};
  for (const name of Object.keys(SD_FLOOR) as MetricName[]) {
    const stat = value.metrics[name];
    if (stat && [stat.n, stat.mean, stat.m2].every(Number.isFinite) && stat.n > 0 && stat.m2 >= 0) metrics[name] = { n: stat.n, mean: stat.mean, m2: stat.m2 };
  }
  return { v: 1, metrics };
}

function voiceMetrics(acoustics: VoiceAcoustics | null, chars: number): Partial<Record<MetricName, number>> {
  const metrics: Partial<Record<MetricName, number>> = {};
  if (!acoustics) return metrics;
  if (chars >= 4 && acoustics.voicedSec >= 1) metrics.rate = chars / acoustics.voicedSec;
  if (acoustics.durationSec >= 1.5) metrics.pause = acoustics.pauseRatio;
  if (acoustics.voicedSec >= 0.5) {
    metrics.loudness = acoustics.loudnessDb;
    metrics.loudnessSpread = acoustics.loudnessSpreadDb;
  }
  if (acoustics.pitchHz) metrics.pitch = 12 * Math.log2(acoustics.pitchHz / 100);
  if (acoustics.pitchSpreadSemitones !== null) metrics.pitchSpread = acoustics.pitchSpreadSemitones;
  return metrics;
}

function reference(name: MetricName, stat: MetricStat | undefined): { mean: number; sd: number } | null {
  const prior = PRIORS[name];
  const n = stat?.n || 0;
  let mean: number, sd: number;
  if (prior) {
    mean = (n * (stat?.mean || 0) + PRIOR_WEIGHT * prior.mean) / (n + PRIOR_WEIGHT);
    sd = Math.sqrt(((stat?.m2 || 0) + PRIOR_WEIGHT * prior.sd ** 2) / (n + PRIOR_WEIGHT));
  } else {
    if (!stat || n < OWN_SAMPLES_WITHOUT_PRIOR) return null;
    mean = stat.mean;
    sd = Math.sqrt(stat.m2 / Math.max(1, n - 1));
  }
  return { mean, sd: Math.max(sd, SD_FLOOR[name]) };
}

/** 最多三个声学描述词；与用户自己平时相比差异明显才说，按差异大小排序。 */
export function describeVoiceAcoustics(acoustics: VoiceAcoustics | null, chars: number, baseline: VoiceBaseline | null): string[] {
  const metrics = voiceMetrics(acoustics, chars);
  const stats = normalizeVoiceBaseline(baseline).metrics;
  const found: Array<{ cue: string; score: number }> = [];
  for (const rule of CUE_RULES) {
    const value = metrics[rule.metric];
    if (value === undefined) continue;
    const ref = reference(rule.metric, stats[rule.metric]);
    if (!ref) continue;
    const z = (value - ref.mean) / ref.sd;
    if (z >= CUE_Z && rule.high) found.push({ cue: rule.high, score: z });
    else if (z <= -CUE_Z && rule.low) found.push({ cue: rule.low, score: -z });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, MAX_ACOUSTIC_CUES).map((item) => item.cue);
}

// ── 1111 二期：永远带简短描述 ─────────────────────────────────────────────
// 个人尺度只在明显偏离时开口，新用户和平常语气会一律留空，角色只拿到文字。这里先放个人尺度词，
// 再按「语速 → 停顿 → 语调」补上没被覆盖的维度的绝对事实（只说测得出的，不臆测情绪）。
// 没有声学（解码失败/超时）时只用时长与字数：总时长含静音，所以偏慢只能说「说得慢或有停顿」。
const FACT_RATE_FAST = 7.5;
const FACT_RATE_SLOW = 2.5;
const FACT_TOTAL_RATE_FAST = 6.5;
const FACT_TOTAL_RATE_STEADY = 3;
const FACT_LONG_PAUSE_SEC = 1.2;
const FACT_SHORT_CHARS = 3;
const FACT = {
  fast: '语速很快', steady: '语速适中', slow: '语速很慢', slowOrPaused: '说得慢或有停顿',
  accel: '语速渐快', decel: '语速渐缓',
  straight: '一口气说完', paused: '中间停了一下', pausedMany: '中间停了几次', pausedLong: '中间停了好一会儿',
  hesitated: '开口前停了一下',
  plainTone: '语调平常', risingTail: '音调尾扬', fallingTail: '音调尾落', softCloseMic: '声音贴麦很轻',
  short: '简短一句',
} as const;
/** 事实词的全集（测试与只计数诊断按它识别）；都不含「、｜]」与冒号。 */
export const VOICE_FACT_CUES: readonly string[] = Object.values(FACT);

type CueDimension = 'rate' | 'pause' | 'tone';
const dimensionOf = (cue: string): CueDimension => (cue.startsWith('语速') ? 'rate' : (cue === '停顿较多' || cue.includes('停') || cue === '一口气说完') ? 'pause' : 'tone');

function totalRateFact(chars: number, seconds: number): string {
  if (chars <= FACT_SHORT_CHARS || !Number.isFinite(seconds) || seconds < 1) return FACT.short;
  const rate = chars / seconds;
  return rate >= FACT_TOTAL_RATE_FAST ? FACT.fast : rate >= FACT_TOTAL_RATE_STEADY ? FACT.steady : FACT.slowOrPaused;
}

function measuredFacts(acoustics: VoiceAcoustics, chars: number, stats: VoiceBaseline['metrics']): Record<CueDimension, string | null> {
  let rate: string | null = null;
  if (chars <= FACT_SHORT_CHARS) rate = FACT.short;
  else if (acoustics.voicedSec >= 0.8) {
    const perSec = chars / acoustics.voicedSec;
    if (perSec >= FACT_RATE_FAST) rate = FACT.fast;
    else if (perSec <= FACT_RATE_SLOW) rate = FACT.slow;
    else if ((acoustics.tempoShiftRatio ?? 1) >= 1.65) rate = FACT.accel;
    else if ((acoustics.tempoShiftRatio ?? 1) <= 0.58) rate = FACT.decel;
    else rate = FACT.steady;
  }
  let pause: string | null = null;
  const span = acoustics.spanSec ?? acoustics.durationSec;
  if (typeof acoustics.pauseCount === 'number' && span >= 1.5) {
    pause = (acoustics.longestPauseSec ?? 0) >= FACT_LONG_PAUSE_SEC ? FACT.pausedLong
      : acoustics.pauseCount === 0
        ? ((acoustics.leadingSilenceSec ?? 0) >= 0.85 ? FACT.hesitated : FACT.straight)
        : acoustics.pauseCount === 1 ? FACT.paused : FACT.pausedMany;
  }
  let tone: string | null = null;
  if (typeof acoustics.endingPitchDeltaSemitones === 'number' && acoustics.endingPitchDeltaSemitones >= 2.4) {
    tone = FACT.risingTail;
  } else if (typeof acoustics.endingPitchDeltaSemitones === 'number' && acoustics.endingPitchDeltaSemitones <= -2.6) {
    tone = FACT.fallingTail;
  } else if (acoustics.loudnessDb <= -32 && (acoustics.snrDb ?? 0) >= 18) {
    tone = FACT.softCloseMic;
  } else {
    const ref = acoustics.pitchSpreadSemitones !== null ? reference('pitchSpread', stats.pitchSpread) : null;
    if (ref && Math.abs((acoustics.pitchSpreadSemitones! - ref.mean) / ref.sd) < CUE_Z) tone = FACT.plainTone;
  }
  return { rate, pause, tone };
}

/** 语音条与通话轮共用：最多三个声学词，有字就永不为空。 */
export function describeVoice(acoustics: VoiceAcoustics | null, chars: number, baseline: VoiceBaseline | null, seconds: number): string[] {
  const cues = describeVoiceAcoustics(acoustics, chars, baseline);
  const covered = new Set(cues.map(dimensionOf));
  const facts = acoustics ? measuredFacts(acoustics, chars, normalizeVoiceBaseline(baseline).metrics) : null;
  for (const dimension of ['rate', 'pause', 'tone'] as const) {
    if (cues.length >= MAX_ACOUSTIC_CUES) break;
    const fact = facts?.[dimension];
    if (fact && !covered.has(dimension) && !cues.includes(fact)) cues.push(fact);
  }
  if (!cues.length) cues.push(totalRateFact(chars, seconds));
  return cues;
}

export function updateVoiceBaseline(baseline: VoiceBaseline | null, acoustics: VoiceAcoustics | null, chars: number): VoiceBaseline {
  const next = normalizeVoiceBaseline(baseline);
  for (const [name, value] of Object.entries(voiceMetrics(acoustics, chars)) as Array<[MetricName, number]>) {
    const stat = next.metrics[name] || { n: 0, mean: 0, m2: 0 };
    const capped = stat.n >= BASELINE_CAP;
    const n = Math.min(stat.n + 1, BASELINE_CAP);
    const delta = value - stat.mean;
    const mean = stat.mean + delta / n;
    const m2 = (capped ? stat.m2 * (BASELINE_CAP - 1) / BASELINE_CAP : stat.m2) + delta * (value - mean);
    next.metrics[name] = { n, mean, m2: Math.max(0, m2) };
  }
  return next;
}

// ── 浏览器解码（手机 WebKit 不一定支持；失败即无声学描述） ─────────────────
type DecodeContext = BaseAudioContext & { close?: () => Promise<void> };

function decodeWith(context: DecodeContext, buffer: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const pending = context.decodeAudioData(buffer, resolve, reject) as Promise<AudioBuffer> | undefined;
    if (pending && typeof pending.then === 'function') pending.then(resolve, reject);
  });
}

/**
 * shared：1111 通话里传入通话自己的音频引擎（或 null）——离线解码不了时只借它解码，绝不另开实时 AudioContext
 * （iPhone 通话中多开一个会扰动录放音会话）。不传时保持输入框的旧行为。
 */
export async function decodeRecordingSamples(blob: Blob, timeoutMs = 3000, shared?: BaseAudioContext | null): Promise<{ samples: Float32Array; sampleRate: number } | null> {
  const work = (async () => {
    const bytes = await blob.arrayBuffer();
    const scope = globalThis as any;
    let audio: AudioBuffer | null = null;
    const Offline = scope.OfflineAudioContext || scope.webkitOfflineAudioContext;
    if (Offline) {
      try { audio = await decodeWith(new Offline(1, 1, 22050), bytes.slice(0)); } catch { audio = null; }
    }
    if (!audio && shared !== undefined) {
      if (!shared) return null;
      audio = await decodeWith(shared, bytes.slice(0));
    } else if (!audio) {
      const Live = scope.AudioContext || scope.webkitAudioContext;
      if (!Live) return null;
      const context: DecodeContext = new Live();
      try { audio = await decodeWith(context, bytes.slice(0)); }
      finally { void context.close?.().catch(() => {}); }
    }
    if (!audio || !audio.length) return null;
    const samples = new Float32Array(audio.length);
    for (let channel = 0; channel < audio.numberOfChannels; channel += 1) {
      const data = audio.getChannelData(channel);
      for (let i = 0; i < data.length; i += 1) samples[i] += data[i] / audio.numberOfChannels;
    }
    return { samples, sampleRate: audio.sampleRate };
  })().catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  try { return await Promise.race([work, timeout]); }
  finally { if (timer) clearTimeout(timer); }
}
