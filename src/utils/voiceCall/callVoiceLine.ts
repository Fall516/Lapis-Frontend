// 1111·语音通话每一轮也带声音描述：与输入框语音条同一协议行、同一套 SenseVoice 标签解析与本机声学特征。
//   [我的语音 6秒｜通话中、听着挺开心、语速偏快] 转写原话
// 头部第一个词「通话中」仍在同一个「｜描述」段里，spokenTextOfUserVoiceLine / parseUserVoiceLine / 桥接去头全都原样认得。
// 纯函数、零网络、零模型；录音不存本机库（通话设计不变），只把描述随这一轮的普通消息发出。

import { buildUserVoiceLine, parseSenseVoiceMarkers, parseUserVoiceLine, senseVoiceCues, spokenCharCount, USER_VOICE_CALL_CUE } from '../userVoiceMessage.ts';
import { analyzeVoiceSamples, decodeRecordingSamples, describeVoice, mergeVoiceAcoustics, type VoiceAcoustics, type VoiceBaseline } from '../voiceAcoustics.ts';
import { voiceCueNote } from '../voiceCueDiagnostic.ts';
import type { VoiceCueDiagnostic } from '../clientErrorReport.ts';

export interface CallTurnPart {
  /** 转写原样（可能带 SenseVoice 情绪/事件标签） */
  spoken: string;
  /** 这一段里真正在说话的大约时长（毫秒，已扣掉判停用的尾部静音） */
  speechMs: number;
  acoustics: VoiceAcoustics | null;
  /** 只计数诊断：本机解码成功 true / 失败 false / 宽限内没等到 null。 */
  decoded?: boolean | null;
}

export interface CallSegmentMeasure { decoded: boolean; acoustics: VoiceAcoustics | null }

/** 本机解码+声学分析一段通话录音（与转写并行跑）；解不了/太大/出错一律无声学，不编造。 */
export function analyzeCallSegment(blob: Blob, shared: BaseAudioContext | null): Promise<CallSegmentMeasure> {
  if (!blob?.size || blob.size > 8 * 1024 * 1024) return Promise.resolve({ decoded: false, acoustics: null });
  return decodeRecordingSamples(blob, 3000, shared)
    .then((decoded) => ({ decoded: !!decoded, acoustics: decoded ? analyzeVoiceSamples(decoded.samples, decoded.sampleRate) : null }))
    .catch(() => ({ decoded: false, acoustics: null }));
}

/** 转写回来后最多再等这么久拿声学结果；等不到就只带 SenseVoice 标签，不拖慢这一轮。 */
export const CALL_ACOUSTICS_GRACE_MS = 180;

export function settleWithin<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(fallback); });
  });
}

/** 字幕、发送闸用的纯转写：去掉标签，原文没有标签时逐字不变。 */
export function callTranscriptText(spoken: string): string {
  return parseSenseVoiceMarkers(spoken).text;
}

/** 这一轮要发的正文；没有分段证据或生成不出合法协议行时返回 null（调用方照旧发纯转写）。 */
export function buildCallTurnLine(text: string, parts: ReadonlyArray<CallTurnPart>, baseline: VoiceBaseline | null): string | null {
  const transcript = String(text || '').trim();
  if (!transcript || !parts.length) return null;
  const markers = parseSenseVoiceMarkers(parts.map((part) => part.spoken).join(' '));
  const acoustics = mergeVoiceAcoustics(parts.map((part) => part.acoustics));
  const measuredSec = acoustics ? acoustics.spanSec ?? acoustics.durationSec : 0;
  const fallbackSec = parts.reduce((total, part) => total + Math.max(0, part.speechMs), 0) / 1000;
  const seconds = measuredSec > 0 ? measuredSec : fallbackSec;
  const cues = [USER_VOICE_CALL_CUE, ...senseVoiceCues(markers), ...describeVoice(acoustics, spokenCharCount(transcript), baseline, seconds)];
  const line = buildUserVoiceLine({ seconds, transcript, cues });
  return parseUserVoiceLine(line) ? line : null;
}

/** 这一轮的只计数诊断：各段解码结果汇总成 1 全成 / 0 全败 / p 部分 / t 没等到。 */
export function callTurnCueNote(parts: ReadonlyArray<CallTurnPart>, line: string | null): VoiceCueDiagnostic {
  const states = parts.map((part) => part.decoded ?? null);
  const decode = states.every((state) => state === null) ? 't'
    : states.every((state) => state === true) ? '1'
      : states.every((state) => state === false) ? '0' : 'p';
  return voiceCueNote({
    lane: 'call', decode, features: parts.some((part) => !!part.acoustics),
    spoken: parts.map((part) => part.spoken).join(' '), line,
  });
}
