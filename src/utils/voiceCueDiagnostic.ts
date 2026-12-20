// 1111 二期：把一条语音的声音描述来历折成只计数诊断（枚举 + 数字）。正文与描述词在这里就地丢掉，
// 交给 reportVoiceCueDiagnostic 的只有计数——诊断模块本身不 import 语音模块，不进启动包。
import type { VoiceCueDiagnostic } from './clientErrorReport.ts';
import { USER_VOICE_CALL_CUE, parseUserVoiceLine, senseVoiceCues, parseSenseVoiceMarkers, senseVoiceTagSummary } from './userVoiceMessage.ts';
import { VOICE_FACT_CUES } from './voiceAcoustics.ts';

export function voiceCueNote({ lane, decode, features, spoken, line }: {
  lane: VoiceCueDiagnostic['lane']; decode: VoiceCueDiagnostic['decode']; features: boolean;
  spoken: string; line: string | null;
}): VoiceCueDiagnostic {
  const cues = (line && parseUserVoiceLine(line)?.cues) || [];
  const sense = new Set(senseVoiceCues(parseSenseVoiceMarkers(spoken)));
  return {
    lane, decode, features,
    tags: senseVoiceTagSummary(spoken),
    cues: cues.filter((cue) => cue !== USER_VOICE_CALL_CUE).length,
    cueChars: cues.join('、').length,
    sense: cues.filter((cue) => sense.has(cue)).length,
    facts: cues.filter((cue) => VOICE_FACT_CUES.includes(cue)).length,
  };
}
