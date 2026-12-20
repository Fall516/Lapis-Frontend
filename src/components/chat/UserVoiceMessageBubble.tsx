import { useEffect, useRef, useState } from 'react';
import { Loader2, Phone, Square, Volume2 } from 'lucide-react';
import { isCallVoiceLine, userVoiceClipKey, type UserVoiceLine } from '../../utils/userVoiceMessage';
import { loadUserVoiceClip, peekUserVoiceClip } from '../../utils/userVoiceClipStore';

type ClipAvailability = 'checking' | 'available' | 'missing';

// 同一时间只放一条本机语音；切到另一条或播完即释放 object URL。
const PLAYBACK_EVENT = 'pgy-user-voice-playback';
let current: { key: string; audio: HTMLAudioElement; url: string } | null = null;
function stopCurrentPlayback(): void {
  const playing = current;
  if (!playing) return;
  current = null;
  try { playing.audio.pause(); } catch { /* already stopped */ }
  URL.revokeObjectURL(playing.url);
  window.dispatchEvent(new CustomEvent(PLAYBACK_EVENT, { detail: { key: playing.key, playing: false } }));
}
async function startPlayback(key: string, blob: Blob): Promise<void> {
  stopCurrentPlayback();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  current = { key, audio, url };
  const finish = () => { if (current?.audio === audio) stopCurrentPlayback(); };
  audio.onended = finish;
  audio.onerror = finish;
  window.dispatchEvent(new CustomEvent(PLAYBACK_EVENT, { detail: { key, playing: true } }));
  try { await audio.play(); } catch { finish(); }
}

export function UserVoiceBubbleView({ voice, audio, playing, expanded, onTogglePlay, onToggleExpanded }: {
  voice: UserVoiceLine;
  audio: ClipAvailability;
  playing: boolean;
  expanded: boolean;
  onTogglePlay: () => void;
  onToggleExpanded: () => void;
}) {
  const bars = Math.max(5, Math.min(10, Math.round(voice.seconds / 2)));
  const missing = audio === 'missing';
  const showText = expanded || missing;
  const playLabel = playing ? '停止播放我的语音' : '播放我的语音';
  return (
    <div className="flex flex-col items-end">
      <div className="role-voice-glass flex flex-row-reverse items-center gap-2 rounded-2xl rounded-tr-sm px-3 py-2.5 text-brown dark:text-[#e4ddd4]">
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={audio !== 'available'}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-45 ${playing ? 'border-accent/30 bg-accent/12 text-accent' : 'border-accent/15 bg-accent/[0.06] text-accent'}`}
          aria-label={playLabel}
          title={missing ? '这台设备上没有这段录音' : playing ? '停止' : '播放'}
        >
          {audio === 'checking' ? <Loader2 size={14} className="animate-spin opacity-60" /> : playing ? <Square size={11} /> : <Volume2 size={15} />}
        </button>
        <button type="button" onClick={onTogglePlay} disabled={audio !== 'available'} className="flex h-8 min-w-20 flex-1 flex-row-reverse items-center gap-[3px]" aria-hidden="true" tabIndex={-1}>
          {Array.from({ length: bars }, (_, index) => {
            const center = (bars - 1) / 2;
            const height = Math.max(6, Math.round(16 - Math.abs(index - center) * 2.2));
            return <span key={index} className={`w-[3px] rounded-full ${playing ? 'bg-accent/75' : 'bg-brown-light/35'}`} style={{ height }} />;
          })}
        </button>
        <span className="shrink-0 font-mono text-[9px] tabular-nums text-brown-light/45">{voice.seconds}s</span>
        {!missing && (
          <button type="button" onClick={onToggleExpanded} className="shrink-0 text-[9px] text-accent/65" aria-expanded={expanded}>文字</button>
        )}
      </div>
      {showText && (
        <div className="role-voice-glass mt-1 max-w-full rounded-xl px-3 py-2 text-[10.5px] leading-relaxed text-brown-light/85">
          <div className="whitespace-pre-wrap">{voice.transcript}</div>
          {voice.cues.length > 0 && <div className="mt-0.5 text-[9.5px] text-brown-light/60">声音：{voice.cues.join('、')}</div>}
          {missing && <div className="mt-0.5 text-[9px] text-brown-light/45">这台设备上没有这段录音，只能看文字</div>}
        </div>
      )}
    </div>
  );
}

// 1111：语音通话里说的一轮。通话录音不存本机，气泡照旧是文字（显示转写），声音描述小字跟在下面。
export function UserCallTurnBubbleView({ voice }: { voice: UserVoiceLine }) {
  const cues = voice.cues.slice(1);
  return (
    <div className="role-voice-glass rounded-2xl rounded-tr-sm px-3 py-2 text-brown dark:text-[#e4ddd4]">
      <div className="whitespace-pre-wrap text-[14px] leading-relaxed">{voice.transcript}</div>
      <div className="mt-1 flex items-center justify-end gap-1 text-[9.5px] text-brown-light/55">
        <Phone size={10} aria-hidden="true" />
        <span>通话 {voice.seconds}s{cues.length ? ` · ${cues.join('、')}` : ''}</span>
      </div>
    </div>
  );
}

export function UserVoiceMessageBubble({ line, voice, onLongPress }: {
  line: string;
  voice: UserVoiceLine;
  onLongPress?: (excerpt: string) => void;
}) {
  const key = userVoiceClipKey(line);
  const callTurn = isCallVoiceLine(voice);
  const [audio, setAudio] = useState<ClipAvailability>(() => (peekUserVoiceClip(key) ? 'available' : 'checking'));
  const [playing, setPlaying] = useState(() => current?.key === key);
  const [expanded, setExpanded] = useState(false);
  const press = useRef<{ timer?: number; x: number; y: number; fired: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    if (callTurn) return () => { alive = false; };
    if (peekUserVoiceClip(key)) { setAudio('available'); return () => { alive = false; }; }
    setAudio('checking');
    loadUserVoiceClip(key).then(
      (blob) => { if (alive) setAudio(blob ? 'available' : 'missing'); },
      () => { if (alive) setAudio('missing'); },
    );
    return () => { alive = false; };
  }, [key, callTurn]);

  useEffect(() => {
    const onPlayback = (event: Event) => {
      const detail = (event as CustomEvent).detail as { key?: string; playing?: boolean };
      if (detail?.key === key) setPlaying(!!detail.playing);
    };
    window.addEventListener(PLAYBACK_EVENT, onPlayback);
    return () => window.removeEventListener(PLAYBACK_EVENT, onPlayback);
  }, [key]);

  const clearPress = () => { if (press.current?.timer) window.clearTimeout(press.current.timer); if (press.current) press.current.timer = undefined; };
  useEffect(() => () => { clearPress(); press.current = null; }, [line]);

  const togglePlay = async () => {
    if (current?.key === key) { stopCurrentPlayback(); return; }
    const blob = peekUserVoiceClip(key) || await loadUserVoiceClip(key).catch(() => null);
    if (!blob) { setAudio('missing'); return; }
    await startPlayback(key, blob);
  };

  return (
    <div
      className="max-w-[min(70vw,292px)] select-none"
      onPointerDown={(event) => {
        clearPress();
        press.current = null;
        if (!onLongPress || event.button !== 0 || event.isPrimary === false) return;
        const owner = { x: event.clientX, y: event.clientY, fired: false, timer: undefined as number | undefined };
        press.current = owner;
        owner.timer = window.setTimeout(() => {
          if (press.current !== owner || document.visibilityState === 'hidden') return;
          owner.timer = undefined; owner.fired = true; onLongPress(line);
        }, 500);
      }}
      onPointerUp={clearPress}
      onPointerLeave={clearPress}
      onPointerCancel={() => { clearPress(); press.current = null; }}
      onPointerMove={(event) => {
        const owner = press.current;
        if (owner && (event.clientX - owner.x) ** 2 + (event.clientY - owner.y) ** 2 > 100) clearPress();
      }}
      onClickCapture={(event) => {
        if (press.current?.fired) { event.preventDefault(); event.stopPropagation(); press.current.fired = false; }
      }}
      onContextMenu={(event) => {
        if (!onLongPress) return;
        event.preventDefault(); clearPress();
        if (!press.current?.fired) onLongPress(line);
        press.current = { x: 0, y: 0, fired: true };
      }}
    >
      {callTurn ? <UserCallTurnBubbleView voice={voice} /> : (
        <UserVoiceBubbleView
          voice={voice}
          audio={audio}
          playing={playing}
          expanded={expanded}
          onTogglePlay={() => { void togglePlay(); }}
          onToggleExpanded={() => setExpanded((open) => !open)}
        />
      )}
    </div>
  );
}
