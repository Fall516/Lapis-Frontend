// ── 角色语音 TTS（2026-07-11 第四十八批）──
// 走后端 /api/tts 纯转发到角色选中的声音线路；key 存设置档、每次请求带上（服务器不存）。
// 省钱设计：点了播放才合成；同一文字+线路+模型+音色+语速按有界内存/设备缓存复用；文本截 600 字。
// 状态广播用 window 事件（气泡组件被 memo 死死包着，走 props 会破坏它的重渲优化）。
import { useAppStore } from '../stores/appStore';
import { idbAtomicUpdate } from './idbStore';
import { selectedTtsProfile, ttsProfileRequest, type TtsProfile } from './ttsProfiles';

export const TTS_VOICES = [
  { id: 'anna', name: 'anna · 女声·温柔' },
  { id: 'bella', name: 'bella · 女声·活泼' },
  { id: 'claire', name: 'claire · 女声·清亮' },
  { id: 'diana', name: 'diana · 女声·成熟' },
  { id: 'alex', name: 'alex · 男声·沉稳' },
  { id: 'benjamin', name: 'benjamin · 男声·低音' },
  { id: 'charles', name: 'charles · 男声·磁性' },
  { id: 'david', name: 'david · 男声·清朗' },
] as const;

// ── 1106：角色级朗读语种/方言与语气风格 ──
// instruct 是给 CosyVoice2 这类支持自然语言指令的线路用的一句话；code 是 ElevenLabs 等按语种码的线路用的。
// 方言没有通用语种码，只能靠指令；留空 = 自动跟随文字语言（和旧版完全一样）。
export const TTS_LANGUAGE_OPTIONS: ReadonlyArray<{ id: string; name: string; instruct: string; code: string }> = [
  { id: '', name: '自动 · 跟随文字', instruct: '', code: '' },
  { id: 'zh', name: '普通话', instruct: '请用标准普通话说', code: 'zh' },
  { id: 'yue', name: '粤语', instruct: '请用粤语说', code: '' },
  { id: 'sichuan', name: '四川话', instruct: '请用四川话说', code: '' },
  { id: 'shanghai', name: '上海话', instruct: '请用上海话说', code: '' },
  { id: 'dongbei', name: '东北话', instruct: '请用东北话说', code: '' },
  { id: 'tianjin', name: '天津话', instruct: '请用天津话说', code: '' },
  { id: 'en', name: '英语', instruct: '请用英语说', code: 'en' },
  { id: 'ja', name: '日语', instruct: '请用日语说', code: 'ja' },
  { id: 'ko', name: '韩语', instruct: '请用韩语说', code: 'ko' },
];
export const TTS_STYLE_MAX_CHARS = 120;

/** 语种句 + 风格句 → 一条指令。风格里不许夹带协议分隔符，长度有界；都为空返回空串（不下发）。 */
export function composeTtsInstruction(language?: string, style?: string): string {
  const option = TTS_LANGUAGE_OPTIONS.find((item) => item.id === String(language || '').trim());
  const cleanStyle = String(style || '')
    .replace(/<\|endofprompt\|>/gi, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, TTS_STYLE_MAX_CHARS);
  return [option?.instruct || '', cleanStyle].filter(Boolean).join('，');
}

export type RoleTtsMode = 'on' | 'off' | undefined;
/** 角色开关：关=永不合成；开=不受全局开关约束；未设=跟随全局。 */
export function roleTtsAllowed(mode: RoleTtsMode, globalEnabled: boolean): boolean {
  if (mode === 'off') return false;
  if (mode === 'on') return true;
  return !!globalEnabled;
}

let audioEl: HTMLAudioElement | null = null;
let playingId: string | null = null;
let playbackGeneration = 0;
const pendingAudio = new Map<string, Promise<string>>();
const pendingAudioWrites = new Map<string, Promise<void>>();
const rejectedAudioCache = new Map<string, { url: string; cleanup: Promise<void> }>();
const blobCache = new Map<string, string>(); // 声音指纹 -> blob URL（上限 20 条，超了丢最老的）
const PERSISTENT_CACHE = 'fall-tts-audio-v1';
const PERSISTENT_INDEX = 'tts-audio-cache-index-v1';
const PERSISTENT_LIMIT = 24;

interface PersistentAudioEntry {
  key: string;
  at: number;
  bytes: number;
}

function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function persistentRequestUrl(cacheKey: string): string {
  return new URL(`/__fall_tts_cache__/v1/${encodeURIComponent(cacheKey)}`, window.location.origin).toString();
}

async function readPersistentAudio(cacheKey: string): Promise<Blob | null> {
  const rejected = rejectedAudioCache.get(cacheKey);
  if (rejected) { await rejected.cleanup; return null; }
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(PERSISTENT_CACHE);
    const response = await cache.match(persistentRequestUrl(cacheKey));
    if (!response?.ok) return null;
    const blob = await response.blob();
    if (blob.size > 0) return blob;
    await cache.delete(persistentRequestUrl(cacheKey));
    return null;
  } catch {
    return null;
  }
}

// A definite decoder rejection retires only these bytes. Finish an older put
// before deleting so it cannot restore the bad object after a later click.
function discardFailedAudio(cacheKey: string, url: string): void {
  if (blobCache.get(cacheKey) !== url) return;
  blobCache.delete(cacheKey);
  URL.revokeObjectURL(url);
  const pendingWrite = pendingAudioWrites.get(cacheKey);
  const cleanup = (async () => {
    await pendingWrite;
    if (typeof caches === 'undefined') return;
    try {
      const cache = await caches.open(PERSISTENT_CACHE);
      await cache.delete(persistentRequestUrl(cacheKey));
    } catch { /* Keep this key rejected in memory when device storage fails. */ }
  })();
  rejectedAudioCache.set(cacheKey, { url, cleanup });
  if (rejectedAudioCache.size > PERSISTENT_LIMIT) rejectedAudioCache.delete(rejectedAudioCache.keys().next().value!);
}

async function writePersistentAudio(cacheKey: string, blob: Blob): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(PERSISTENT_CACHE);
    await cache.put(
      persistentRequestUrl(cacheKey),
      new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg', 'Cache-Control': 'private, max-age=31536000' } }),
    );
    const expired = await idbAtomicUpdate<string[]>([PERSISTENT_INDEX], (values) => {
      const old = Array.isArray(values[PERSISTENT_INDEX])
        ? (values[PERSISTENT_INDEX] as PersistentAudioEntry[]).filter((entry) => entry?.key && entry.key !== cacheKey)
        : [];
      const next = [...old, { key: cacheKey, at: Date.now(), bytes: blob.size }]
        .sort((a, b) => b.at - a.at);
      const keep = next.slice(0, PERSISTENT_LIMIT);
      return {
        set: { [PERSISTENT_INDEX]: keep },
        result: next.slice(PERSISTENT_LIMIT).map((entry) => entry.key),
      };
    });
    await Promise.all(expired.map((key) => cache.delete(persistentRequestUrl(key))));
  } catch {
    // 持久缓存只是省重复扣费的旁路；写失败不影响本次播放，内存缓存仍可复用。
  }
}

export type TtsState = 'idle' | 'loading' | 'playing';
function emit(id: string, state: TtsState) {
  window.dispatchEvent(new CustomEvent('tts-state', { detail: { id, state } }));
}

export function ttsConfigured(): boolean {
  const s = useAppStore.getState();
  const profile = selectedTtsProfile(s);
  return !!(s.ttsEnabled && profile.apiKey && profile.baseUrl && profile.model && profile.voice);
}

export interface ResolvedRoleTts {
  profile: TtsProfile;
  voice: string;
  speed: number;
  /** 角色级朗读指令（语种/方言 + 语气风格），空串=不下发。 */
  instruct: string;
  /** 角色所选语种对应的语种码（给按语种码工作的线路，如 ElevenLabs）；方言或自动=空串，不下发。 */
  language: string;
  /** 角色自己的开关；undefined=跟随全局。 */
  mode: RoleTtsMode;
}

export function resolvedRoleTts(roleId?: string): ResolvedRoleTts {
  const s = useAppStore.getState();
  const role = roleId ? s.roles.find((item) => item.id === roleId) : undefined;
  const profile = selectedTtsProfile(s, role?.ttsProfileId);
  const languageId = String(role?.ttsLanguage || '').trim();
  // 下发给服务端的是语种码（zh/en/ja/ko…）；方言没有通用语种码，只能靠指令句，因此不发 language 键。
  const languageCode = TTS_LANGUAGE_OPTIONS.find((item) => item.id === languageId)?.code || '';
  return {
    profile,
    voice: String(role?.ttsVoice || profile.voice || s.ttsVoice || '').trim(),
    speed: Math.max(0.5, Math.min(2, role?.ttsSpeed || s.ttsSpeed || 1)),
    instruct: composeTtsInstruction(languageId, role?.ttsStyle),
    language: languageCode,
    mode: role?.ttsMode === 'on' || role?.ttsMode === 'off' ? role.ttsMode : undefined,
  };
}

// 1106·通话模式：句子队列等待「这一句播完/出错/被停」；ttsStop 必须把它结束掉，队列才不会挂死。
let settleActivePlayback: (() => void) | null = null;
function settlePlayback(): void {
  const settle = settleActivePlayback; settleActivePlayback = null;
  if (settle) settle();
}

export function ttsStop(): void {
  playbackGeneration += 1;
  // 外部传入的常驻播放器（通话）只暂停：元素由 callAudio 单例持有，解锁状态保留；这里只放掉自己的引用。
  if (audioEl) { audioEl.pause(); audioEl = null; }
  if (playingId) { emit(playingId, 'idle'); playingId = null; }
  settlePlayback();
}

export type TtsSpeakResult = { ok: boolean; msg?: string; done?: Promise<void>; blocked?: boolean };

/**
 * 1106·通话模式播放：在调用方已解锁的常驻播放器上播（不 new Audio、不 toggle），
 * 角色设置/缓存/指纹/计费口径与 ttsSpeak 完全相同；返回 done 供句子队列串行等待。
 */
export async function ttsSpeakOn(player: HTMLAudioElement, id: string, rawText: string, roleId?: string): Promise<TtsSpeakResult> {
  const s = useAppStore.getState();
  const config = resolvedRoleTts(roleId);
  if (config.mode === 'off') return { ok: false, msg: '这个角色的语音已关闭（角色→编辑→角色声音 可改）' };
  return playTts(id, rawText, config, roleTtsAllowed(config.mode, s.ttsEnabled), false, player);
}

/** 1106·只取音频不播放（为通话「提前合成下一句」预留）：同一套缓存/指纹，不改 tts-state。 */
export async function fetchTtsClip(id: string, rawText: string, roleId?: string): Promise<{ ok: boolean; url?: string; msg?: string }> {
  const s = useAppStore.getState();
  const config = resolvedRoleTts(roleId);
  if (config.mode === 'off') return { ok: false, msg: '这个角色的语音已关闭（角色→编辑→角色声音 可改）' };
  const blocked = ttsConfigProblem(config, roleTtsAllowed(config.mode, s.ttsEnabled));
  if (blocked) return { ok: false, msg: blocked };
  const text = speakableText(rawText);
  if (!text) return { ok: false, msg: '这条没有可以念的文字' };
  try {
    return { ok: true, url: await resolveClipUrl(ttsCacheKey(id, text, config), text, config) };
  } catch (e: any) {
    return { ok: false, msg: `语音未合成：${e?.message || e}` };
  }
}

type PlayConfig = { profile: TtsProfile; voice: string; speed: number; instruct?: string; language?: string };

function ttsConfigProblem(config: PlayConfig, enabled: boolean): string | null {
  const { profile, voice } = config;
  if (!enabled) return '先到 设置→图片与语音→角色语音 开启 TTS';
  if (!profile.apiKey) return `声音线路「${profile.name}」还没填 API 密钥`;
  if (!profile.baseUrl || !profile.model) return `声音线路「${profile.name}」还缺服务地址或模型`;
  if (!voice) return `声音线路「${profile.name}」还没填默认音色/voice ID`;
  return null;
}

// 只念看得见的话：去掉代码块/链接/markdown 记号/多余空白
function speakableText(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#>`~\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

function ttsCacheKey(id: string, text: string, config: PlayConfig): string {
  const { profile, voice, speed } = config;
  const instruct = String(config.instruct || '');
  const language = String(config.language || '');
  // 指令/语种也进指纹：同一句话换了方言或语气是另一份音频，不能复用旧缓存；都为空时指纹与旧版相同。
  const routeFingerprint = `${profile.provider}\u0000${profile.baseUrl}\u0000${profile.model}\u0000${voice}\u0000${speed}${instruct || language ? `\u0000${instruct}\u0000${language}` : ''}`;
  return `${id.slice(0, 96)}-${fingerprint(`${text}\u0000${routeFingerprint}`)}`;
}

// 取音频：内存指纹缓存 → 设备持久缓存 → /api/tts（同指纹并发只发一次请求）
async function resolveClipUrl(cacheKey: string, text: string, config: PlayConfig): Promise<string> {
  const { profile, voice, speed } = config;
  const instruct = String(config.instruct || '');
  const language = String(config.language || '');
  let url = blobCache.get(cacheKey);
  if (url) return url;
  let pending = pendingAudio.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      let blob = await readPersistentAudio(cacheKey);
      if (!blob) {
        const r = await fetch('/api/tts', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(ttsProfileRequest(profile, voice, speed, text, instruct || language ? { instruct, language } : undefined)),
        });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error((j as any).error || `语音服务出错(${r.status})`);
        }
        blob = await r.blob();
        if (blob.size === 0) throw new Error('语音服务返回空音频');
        const write = writePersistentAudio(cacheKey, blob);
        pendingAudioWrites.set(cacheKey, write);
        void write.finally(() => { if (pendingAudioWrites.get(cacheKey) === write) pendingAudioWrites.delete(cacheKey); });
      }
      const value = URL.createObjectURL(blob);
      blobCache.set(cacheKey, value);
      return value;
    })();
    pendingAudio.set(cacheKey, pending);
    void pending.finally(() => { if (pendingAudio.get(cacheKey) === pending) pendingAudio.delete(cacheKey); }).catch(() => {});
  }
  url = await pending;
  return url;
}

// 念一条消息：正在念同一条=停（点第二下当停止键）；正在念别条=切歌。
export async function ttsSpeak(id: string, rawText: string, roleId?: string): Promise<{ ok: boolean; msg?: string }> {
  const s = useAppStore.getState();
  const config = resolvedRoleTts(roleId);
  // 角色自己关掉的语音在任何入口都不合成：不发请求、不扣费，提示去哪里改。
  if (config.mode === 'off') return { ok: false, msg: '这个角色的语音已关闭（角色→编辑→角色声音 可改）' };
  return playTts(id, rawText, config, roleTtsAllowed(config.mode, s.ttsEnabled));
}

/** Explicit settings audition uses the same cache/player without enabling role speech. */
export async function ttsPreview(profile: TtsProfile, speed: number): Promise<{ ok: boolean; msg?: string }> {
  return playTts('tts-settings-preview', '你好呀，今天过得怎么样？', {
    profile, voice: profile.voice, speed: Math.max(0.5, Math.min(2, speed || 1)),
  }, true, false);
}

async function playTts(id: string, rawText: string, config: PlayConfig, enabled: boolean, toggleSame = true, external?: HTMLAudioElement): Promise<TtsSpeakResult> {
  if (toggleSame && playingId === id) { ttsStop(); return { ok: true }; }
  ttsStop();
  const blocked = ttsConfigProblem(config, enabled);
  if (blocked) return { ok: false, msg: blocked };
  const text = speakableText(rawText);
  if (!text) return { ok: false, msg: '这条没有可以念的文字' };

  const cacheKey = ttsCacheKey(id, text, config);
  const generation = playbackGeneration;
  playingId = id; emit(id, 'loading');
  // Create the media element in the click's gesture. A blocked play can be retried from cache.
  // 1106·通话模式：调用方传入手势里已解锁的常驻播放器，这里不再 new Audio，只换 src 复用。
  const player = external ?? new Audio(); audioEl = player;
  // done：这一句播完/出错/被停都会结束（只在通话模式返回）；ttsStop 通过 settlePlayback 结束它。
  let settled = false;
  let settle: () => void = () => {};
  const done = external ? new Promise<void>((resolve) => { settle = () => { if (!settled) { settled = true; resolve(); } }; }) : undefined;
  if (external) settleActivePlayback = settle;
  const finish = (result: TtsSpeakResult): TtsSpeakResult => { settle(); return external ? { ...result, done } : result; };
  let url: string;
  try {
    url = await resolveClipUrl(cacheKey, text, config);
  } catch (e: any) {
    if (generation !== playbackGeneration) return finish({ ok: true });
    emit(id, 'idle'); playingId = null; audioEl = null;
    return finish({ ok: false, msg: `语音未播放：${e?.message || e}` });
  }
  // Stopping playback does not start another paid request: keep the existing synthesis/cache,
  // but only the currently selected generation may touch the player or its state.
  if (generation !== playbackGeneration) return finish({ ok: true });
  if (blobCache.size > 20) {
    const oldest = blobCache.keys().next().value as string;
    URL.revokeObjectURL(blobCache.get(oldest)!);
    blobCache.delete(oldest);
  }
  playingId = id;
  player.src = url;
  if (external) player.playbackRate = 1;
  emit(id, 'playing');
  player.onended = () => { if (generation === playbackGeneration) { playingId = null; emit(id, 'idle'); } settle(); };
  // 通话模式：上一句被 ttsStop 暂停的 pause 事件是异步派发的，可能在这一句装好 handler 之后才到；
  // 所以 onpause 要等 play() 真正开始之后再装（见下），这里先清掉旧的。
  if (external) player.onpause = null;
  const decoderFailed = () => player.error?.code === 3 || player.error?.code === 4;
  player.onerror = () => {
    if (generation !== playbackGeneration) return;
    if (decoderFailed()) discardFailedAudio(cacheKey, player.src);
    playingId = null; emit(id, 'idle');
    settle();
  };
  try {
    await player.play();
    if (generation === playbackGeneration && blobCache.get(cacheKey) === player.src) rejectedAudioCache.delete(cacheKey);
    // 通话模式：系统级中断（来电/Siri/控制中心）只会给常驻播放器一个 pause，不会 ended；不结束 done 句子队列会挂死。
    // 装在 play() 成功之后：之前任何陈旧 pause 事件此时都已派发完毕，不会误伤这一句。
    if (external && generation === playbackGeneration) {
      player.onpause = () => { if (generation === playbackGeneration && !player.ended) { playingId = null; emit(id, 'idle'); } settle(); };
    }
  } catch (e: any) {
    if (generation !== playbackGeneration) return finish({ ok: true });
    if (e?.name === 'NotSupportedError' || decoderFailed()) {
      discardFailedAudio(cacheKey, player.src);
      playingId = null; emit(id, 'idle');
      return finish({ ok: false, msg: '这条音频无法播放，再点一次会重新合成' });
    }
    // blocked：浏览器/系统不让播（NotAllowedError 等）。通话模式据此暂停整条队列，而不是把后面每句都「秒念完」。
    playingId = null; emit(id, 'idle'); return finish({ ok: false, msg: '播放被浏览器拦了，再点一次试试（已合成音频会复用）', blocked: true });
  }
  return external ? { ok: true, done } : { ok: true };
}
