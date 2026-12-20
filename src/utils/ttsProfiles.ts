export type TtsProviderKind = 'siliconflow' | 'openai-compatible' | 'elevenlabs';

export interface TtsProfile {
  id: string;
  name: string;
  provider: TtsProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  voice: string;
}

export interface LegacyTtsSettings {
  ttsApiKey?: string;
  ttsVoice?: string;
  ttsProfiles?: TtsProfile[];
  ttsProfileId?: string;
}

export const LEGACY_TTS_PROFILE_ID = 'tts-siliconflow-legacy';

export const TTS_PROVIDER_OPTIONS: Array<{ id: TtsProviderKind; name: string; hint: string }> = [
  { id: 'siliconflow', name: '硅基流动 CosyVoice', hint: '原有线路，支持 anna 等预置音色' },
  { id: 'openai-compatible', name: 'OpenAI 兼容 TTS', hint: '可填任意兼容 /audio/speech 的地址、模型与音色 ID' },
  { id: 'elevenlabs', name: 'ElevenLabs', hint: '支持账号里的预置、设计或克隆 voice_id' },
];

function cleanProfile(profile: Partial<TtsProfile>): TtsProfile | null {
  const id = String(profile.id || '').trim();
  if (!id) return null;
  const provider: TtsProviderKind = profile.provider === 'elevenlabs'
    ? 'elevenlabs'
    : profile.provider === 'openai-compatible'
      ? 'openai-compatible'
      : 'siliconflow';
  return {
    id,
    name: String(profile.name || '').trim() || '声音线路',
    provider,
    baseUrl: String(profile.baseUrl || '').trim(),
    apiKey: String(profile.apiKey || '').trim(),
    model: String(profile.model || '').trim(),
    voice: String(profile.voice || '').trim(),
  };
}

export function legacySiliconFlowProfile(settings: LegacyTtsSettings): TtsProfile {
  return {
    id: LEGACY_TTS_PROFILE_ID,
    name: '硅基流动（原设置）',
    provider: 'siliconflow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: String(settings.ttsApiKey || '').trim(),
    model: 'FunAudioLLM/CosyVoice2-0.5B',
    voice: String(settings.ttsVoice || 'anna').trim() || 'anna',
  };
}

/** 老档无 profiles 时用旧字段生成一条运行时线路，不升 persist 版本、不覆盖用户设置。 */
export function effectiveTtsProfiles(settings: LegacyTtsSettings): TtsProfile[] {
  const profiles = Array.isArray(settings.ttsProfiles)
    ? settings.ttsProfiles.map(cleanProfile).filter((item): item is TtsProfile => !!item).slice(0, 12)
    : [];
  return profiles.length ? profiles : [legacySiliconFlowProfile(settings)];
}

export function selectedTtsProfile(settings: LegacyTtsSettings, requestedId?: string): TtsProfile {
  const profiles = effectiveTtsProfiles(settings);
  const id = String(requestedId || settings.ttsProfileId || '').trim();
  return profiles.find((profile) => profile.id === id) || profiles[0];
}

export function createTtsProfile(provider: TtsProviderKind, sequence = Date.now()): TtsProfile {
  const id = `tts-${provider}-${String(sequence).replace(/\D/g, '').slice(-12) || 'new'}`;
  if (provider === 'elevenlabs') {
    return {
      id,
      name: 'ElevenLabs',
      provider,
      baseUrl: 'https://api.elevenlabs.io/v1',
      apiKey: '',
      model: 'eleven_multilingual_v2',
      voice: '',
    };
  }
  if (provider === 'openai-compatible') {
    return {
      id,
      name: '自定义 TTS',
      provider,
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'tts-1',
      voice: 'alloy',
    };
  }
  return {
    id,
    name: '硅基流动 CosyVoice',
    provider,
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: '',
    model: 'FunAudioLLM/CosyVoice2-0.5B',
    voice: 'anna',
  };
}

export function profileProviderLabel(provider: TtsProviderKind): string {
  return TTS_PROVIDER_OPTIONS.find((item) => item.id === provider)?.name || provider;
}

/** 角色级朗读指令：instruct=语种/方言+语气风格合成的一句自然语言；language=语种代码。都为空时不多发字段，请求体与旧版一致。 */
export interface TtsRequestExtras {
  instruct?: string;
  language?: string;
}

export function ttsProfileRequest(profile: TtsProfile, voice: string, speed: number, input: string, extras?: TtsRequestExtras) {
  const instruct = String(extras?.instruct || '').trim();
  const language = String(extras?.language || '').trim();
  return {
    provider: profile.provider,
    baseUrl: profile.baseUrl,
    apiKey: profile.apiKey,
    model: profile.model,
    voice,
    speed,
    input,
    ...(instruct ? { instruct } : {}),
    ...(language ? { language } : {}),
  };
}
