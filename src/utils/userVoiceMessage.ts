// 1110·用户语音条协议：用户在输入框录的语音以一行可读文本发出，走与文字完全相同的发送链。
//   [我的语音 12秒｜语速偏快、带着笑声] 转写正文
// 头部只放时长与少量声音描述（不含冒号，避免被「独占一行的[标签：内容]」功能协议隐藏规则误剥）；
// 转写在括号外，记忆指纹（会去掉开头的[…]标签）与召回检索看到的就是用户原话。
// 音频原件只存本机（userVoiceClipStore），不进协议行、不上传、不发给任何模型。

import { USER_VOICE_LABEL, USER_VOICE_LINE_RE } from '../../shared/userVoiceLine.mjs';

export { USER_VOICE_LABEL };

export interface UserVoiceLine {
  seconds: number;
  transcript: string;
  cues: string[];
}

export const USER_VOICE_CUES_MAX_CHARS = 40;
const USER_VOICE_MAX_SECONDS = 600;
/** 1111：语音通话里说的一轮，头部第一个描述词就是它；仍在同一个「｜描述」段里，所有去头/解析点原样认得。 */
export const USER_VOICE_CALL_CUE = '通话中';

export function isCallVoiceLine(voice: UserVoiceLine | null | undefined): boolean {
  return !!voice && voice.cues[0] === USER_VOICE_CALL_CUE;
}

function cleanTranscript(text: string): string {
  return String(text || '')
    .replace(/[[［【]/g, '（').replace(/[\]］】]/g, '）')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCue(cue: string): string {
  return String(cue || '').replace(/[[\]［］【】｜|、\r\n]/g, '').replace(/\s+/g, '').trim();
}

export function buildUserVoiceLine({ seconds, transcript, cues = [] }: { seconds: number; transcript: string; cues?: string[] }): string {
  const secs = Math.max(1, Math.min(USER_VOICE_MAX_SECONDS, Math.round(Number.isFinite(seconds) ? seconds : 1)));
  const kept: string[] = [];
  let length = 0;
  for (const raw of cues) {
    const cue = cleanCue(raw);
    if (!cue || kept.includes(cue)) continue;
    const next = length + (kept.length ? 1 : 0) + cue.length;
    if (next > USER_VOICE_CUES_MAX_CHARS) continue;
    kept.push(cue);
    length = next;
  }
  const head = kept.length ? `[${USER_VOICE_LABEL} ${secs}秒｜${kept.join('、')}]` : `[${USER_VOICE_LABEL} ${secs}秒]`;
  return `${head} ${cleanTranscript(transcript)}`;
}

/** 只认「整条消息就是一行语音」：普通提及、多行、空转写都不当语音气泡。 */
export function parseUserVoiceLine(text: string): UserVoiceLine | null {
  const match = USER_VOICE_LINE_RE.exec(String(text || ''));
  if (!match) return null;
  const transcript = match[3].trim();
  if (!transcript) return null;
  const cues = (match[2] || '').split('、').map((cue) => cue.trim()).filter(Boolean);
  return { seconds: Number(match[1]), transcript, cues };
}

/** 本机录音键：由协议行内容派生（FNV-1a + 长度），键本身不进消息、不发给模型。 */
export function userVoiceClipKey(line: string): string {
  const text = String(line || '').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `uv1-${hash.toString(16).padStart(8, '0')}-${text.length}`;
}

// ── SenseVoice 情绪/事件标签 ─────────────────────────────────────────────
// SenseVoiceSmall 原始输出形如 <|zh|><|HAPPY|><|Laughter|><|withitn|>正文；官方 rich 后处理会改成
// 「事件emoji 正文 情绪emoji」。硅基流动接口文档只承诺 text 字段——两种形态都认，没有就什么都不加。
const EMOTION_CUES: Record<string, string> = {
  HAPPY: '听着挺开心', SAD: '听着有点低落', ANGRY: '语气有点冲',
  FEARFUL: '听着有点害怕', DISGUSTED: '带点嫌弃', SURPRISED: '听着很意外',
};
const EVENT_CUES: Record<string, string> = {
  Laughter: '带着笑声', Cry: '带着哭腔', Cough: '咳嗽了', Sneeze: '打了喷嚏', CoughSneeze: '咳嗽或打喷嚏',
  BGM: '背景有音乐', Applause: '背景有掌声', Breath: '带着轻叹呼吸',
};
const EMOTION_EMOJI: Record<string, string> = {
  '😊': 'HAPPY', '😔': 'SAD', '😡': 'ANGRY', '😰': 'FEARFUL', '🤢': 'DISGUSTED', '😮': 'SURPRISED',
};
const EVENT_EMOJI: Record<string, string> = {
  '😀': 'Laughter', '😭': 'Cry', '😷': 'Cough', '🤧': 'CoughSneeze', '🎼': 'BGM', '👏': 'Applause',
};
const RAW_EMOTIONS = new Set(Object.keys(EMOTION_CUES));
const RAW_EVENTS: Record<string, string> = {
  LAUGHTER: 'Laughter', CRY: 'Cry', COUGH: 'Cough', SNEEZE: 'Sneeze', BGM: 'BGM', APPLAUSE: 'Applause', BREATH: 'Breath',
};
const MARKER_EMOJI_RE = new RegExp(`(?:${[...Object.keys(EMOTION_EMOJI), ...Object.keys(EVENT_EMOJI)].join('|')})`, 'gu');

export interface SenseVoiceMarkers {
  text: string;
  emotion: string | null;
  events: string[];
}

export function parseSenseVoiceMarkers(raw: string): SenseVoiceMarkers {
  const input = String(raw || '');
  const emotionCounts = new Map<string, number>();
  const events: string[] = [];
  const noteEvent = (event: string) => { if (!events.includes(event)) events.push(event); };
  const noteEmotion = (emotion: string) => emotionCounts.set(emotion, (emotionCounts.get(emotion) || 0) + 1);
  let text = input.replace(/<\|([^|<>]{1,32})\|>/g, (_all, tag: string) => {
    const key = tag.trim().split(':')[0].toUpperCase();
    if (RAW_EMOTIONS.has(key)) noteEmotion(key);
    else if (RAW_EVENTS[key]) noteEvent(RAW_EVENTS[key]);
    return '';
  });
  if (MARKER_EMOJI_RE.test(text)) {
    MARKER_EMOJI_RE.lastIndex = 0;
    text = text.replace(MARKER_EMOJI_RE, (emoji) => {
      if (EMOTION_EMOJI[emoji]) noteEmotion(EMOTION_EMOJI[emoji]);
      else if (EVENT_EMOJI[emoji]) noteEvent(EVENT_EMOJI[emoji]);
      return '';
    });
  }
  MARKER_EMOJI_RE.lastIndex = 0;
  let emotion: string | null = null;
  let best = 0;
  for (const [key, count] of emotionCounts) if (count > best) { emotion = key; best = count; }
  const changed = text !== input;
  return { text: changed ? text.replace(/\s+/g, ' ').trim() : input.trim(), emotion, events };
}

export function senseVoiceCues(markers: SenseVoiceMarkers): string[] {
  const cues: string[] = [];
  if (markers.emotion && EMOTION_CUES[markers.emotion]) cues.push(EMOTION_CUES[markers.emotion]);
  for (const event of markers.events) if (EVENT_CUES[event]) cues.push(EVENT_CUES[event]);
  return cues;
}

// 1111 二期·只计数诊断：转写里有没有 SenseVoice 标签、是哪种形态、哪些枚举值。只出枚举，不出正文。
const SUMMARY_EMOTIONS = new Set(['HAPPY', 'SAD', 'ANGRY', 'NEUTRAL', 'FEARFUL', 'DISGUSTED', 'SURPRISED', 'EMO_UNKNOWN']);
const SUMMARY_EVENTS: Record<string, string> = {
  ...RAW_EVENTS, SPEECH: 'Speech', BREATH: 'Breath', COUGHSNEEZE: 'CoughSneeze', EVENT_UNK: 'EventUnk',
};
const STRUCTURAL_TAGS = new Set(['ZH', 'EN', 'YUE', 'JA', 'KO', 'NOSPEECH', 'AUTO', 'WITHITN', 'WOITN']);

export interface SenseVoiceTagSummary { form: 'tag' | 'emoji' | 'none'; emotions: string[]; events: string[]; other: number }

export function senseVoiceTagSummary(raw: string): SenseVoiceTagSummary {
  const input = String(raw || '');
  const emotions: string[] = [];
  const events: string[] = [];
  const add = (list: string[], value: string) => { if (!list.includes(value)) list.push(value); };
  let tags = 0, other = 0;
  for (const match of input.matchAll(/<\|([^|<>]{1,32})\|>/g)) {
    tags += 1;
    const key = match[1].trim().split(':')[0].toUpperCase();
    if (SUMMARY_EMOTIONS.has(key)) add(emotions, key);
    else if (SUMMARY_EVENTS[key]) add(events, SUMMARY_EVENTS[key]);
    else if (!STRUCTURAL_TAGS.has(key)) other += 1;
  }
  if (tags) return { form: 'tag', emotions, events, other };
  let emojis = 0;
  for (const [emoji] of input.matchAll(MARKER_EMOJI_RE)) {
    emojis += 1;
    if (EMOTION_EMOJI[emoji]) add(emotions, EMOTION_EMOJI[emoji]);
    else if (EVENT_EMOJI[emoji]) add(events, EVENT_EMOJI[emoji]);
  }
  MARKER_EMOJI_RE.lastIndex = 0;
  return { form: emojis ? 'emoji' : 'none', emotions, events, other: 0 };
}

/** 语速用的「字数」：去掉空白与标点，英文按单词计。 */
export function spokenCharCount(text: string): number {
  const value = String(text || '');
  const words = value.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g)?.length || 0;
  const cjk = value.replace(/[A-Za-z]+(?:'[A-Za-z]+)?/g, '').replace(/[\s\p{P}\p{S}]/gu, '').length;
  return cjk + words;
}

/**
 * 转写完成后一次性生成协议行。转写为空（含只有标签/表情）时返回 null——沿用空转写保护，不发空消息。
 */
export function prepareUserVoiceLine({ spoken, seconds, acousticCues = [] }: {
  spoken: string; seconds: number; acousticCues?: string[];
}): { line: string | null; transcript: string; chars: number } {
  const markers = parseSenseVoiceMarkers(spoken);
  const transcript = cleanTranscript(markers.text);
  if (!transcript) return { line: null, transcript: '', chars: 0 };
  const line = buildUserVoiceLine({ seconds, transcript, cues: [...senseVoiceCues(markers), ...acousticCues] });
  return { line: parseUserVoiceLine(line) ? line : null, transcript, chars: spokenCharCount(transcript) };
}

export type VoiceDraftSendPlan = { kind: 'send'; line: string } | { kind: 'blocked' } | { kind: 'stale' } | { kind: 'wait' };

/** 发送前的唯一判定：就绪 + 属于当前会话 + 未在安全开窗中，才把协议行交给普通发送函数。 */
export function voiceDraftSendPlan(
  draft: { status: 'transcribing' | 'preparing' | 'ready' | 'failed'; line?: string | null; draftKey: string } | null,
  context: { sendBlocked: boolean; draftKey: string },
): VoiceDraftSendPlan {
  if (!draft || draft.status !== 'ready' || !draft.line || !parseUserVoiceLine(draft.line)) return { kind: 'wait' };
  if (draft.draftKey !== context.draftKey) return { kind: 'stale' };
  if (context.sendBlocked) return { kind: 'blocked' };
  return { kind: 'send', line: draft.line };
}
