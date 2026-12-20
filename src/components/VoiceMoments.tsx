import { useState, useEffect, useRef } from 'react';
import { Mic, Square, Play, Pause, X } from 'lucide-react';
import { saveVoice, listVoices, deleteVoice, type VoiceNote } from '../utils/voiceStore';
import { bjShift } from '../utils/bjTime.ts';

// 声音瞬间（时间线页）：小录音钮 → MediaRecorder 录短音频 → 存 IndexedDB（纯本地零API，标注"仅本机"）。
// 设备不支持录音(无 MediaRecorder/无麦克风权限) → 整块优雅降级(只在有录音数据或支持录音时显示)。

const MAX_SEC = 60; // 一条最长 60 秒，自动收尾防误录

function fmtTime(ts: number): string {
  const d = bjShift(ts); // 二九三〇批：北京钟
  return `${d.getUTCMonth() + 1}.${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function VoiceMoments({ aiId }: { aiId: string }) {
  const supported = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const [notes, setNotes] = useState<VoiceNote[]>([]);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTsRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string>('');

  useEffect(() => { listVoices().then(setNotes); }, []);
  // 卸载时停播 + 停录，释放 objectURL/麦克风
  useEffect(() => () => {
    try { audioRef.current?.pause(); } catch {}
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    try { recRef.current?.stream.getTracks().forEach((t) => t.stop()); } catch {}
    if (timerRef.current != null) window.clearInterval(timerRef.current);
  }, []);

  const startRec = async () => {
    if (recording) return;
    setErr('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      startTsRef.current = Date.now();
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const dur = Math.round((Date.now() - startTsRef.current) / 1000);
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (blob.size > 0 && dur >= 1) {
          const note: VoiceNote = { key: `voice-${Date.now()}`, aiId, mime: blob.type, blob, duration: dur, createdAt: Date.now() };
          try { await saveVoice(note); setNotes(await listVoices()); } catch { setErr('保存失败'); }
        }
        setRecording(false); setRecSec(0);
        if (timerRef.current != null) { window.clearInterval(timerRef.current); timerRef.current = null; }
      };
      recRef.current = rec;
      rec.start();
      setRecording(true); setRecSec(0);
      timerRef.current = window.setInterval(() => {
        setRecSec((s) => {
          if (s + 1 >= MAX_SEC) { try { recRef.current?.stop(); } catch {} }
          return s + 1;
        });
      }, 1000);
    } catch {
      setErr('没拿到麦克风权限');
      setTimeout(() => setErr(''), 3500);
    }
  };

  const stopRec = () => { try { recRef.current?.stop(); } catch {} };

  const togglePlay = (n: VoiceNote) => {
    if (playingKey === n.key) {
      audioRef.current?.pause();
      setPlayingKey(null);
      return;
    }
    try { audioRef.current?.pause(); } catch {}
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(n.blob);
    urlRef.current = url;
    const a = new Audio(url);
    audioRef.current = a;
    a.onended = () => setPlayingKey(null);
    a.onerror = () => setPlayingKey(null);
    a.play().then(() => setPlayingKey(n.key)).catch(() => setPlayingKey(null));
  };

  const remove = async (key: string) => {
    if (playingKey === key) { try { audioRef.current?.pause(); } catch {} setPlayingKey(null); }
    await deleteVoice(key).catch(() => {});
    setNotes(await listVoices());
  };

  if (!supported && notes.length === 0) return null; // 设备不支持且没有历史录音 → 整块不显示

  return (
    // 一〇二六批：录音中的片段只活在内存 blobs 里，刷新即丢——挂静默换版在途标记。
    <div data-pgy-user-inflight={recording ? '1' : undefined}>
      <div className="flex items-center gap-2 mb-2">
        <Mic size={12} className="text-brown-light/40" strokeWidth={1.6} />
        <span className="text-[10px] text-brown-light/50 tracking-[0.2em] uppercase font-display">声音瞬间</span>
        <span className="text-[8px] text-brown-light/30 px-1.5 py-[2px] rounded-full border border-cream-dark/30 dark:border-accent/15">仅本机</span>
        <div className="flex-1 h-[0.5px] bg-gradient-to-r from-accent/15 to-transparent" />
        {supported && (
          recording ? (
            <button onClick={stopRec} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-warm/12 text-rose-warm text-[10px] active:scale-95 transition-all" title="停止录音">
              <Square size={9} fill="currentColor" /> {recSec}s
            </button>
          ) : (
            <button onClick={startRec} className="p-1.5 rounded-full text-brown-light/35 hover:text-accent hover:bg-accent/8 active:scale-95 transition-all" title="录一段此刻的声音（只存在这台设备上）">
              <Mic size={13} strokeWidth={1.6} />
            </button>
          )
        )}
      </div>
      {err && <div className="text-[10px] text-rose-warm/80 mb-2">{err}</div>}
      {notes.length > 0 && (
        <div className="space-y-1.5 mb-1">
          {notes.slice(0, 8).map((n) => (
            <div key={n.key} className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-cream-dark/25 dark:border-accent/10 bg-white/40 dark:bg-[#252220]/40">
              <button onClick={() => togglePlay(n)} className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${playingKey === n.key ? 'bg-accent text-white' : 'bg-accent/10 text-accent'}`}>
                {playingKey === n.key ? <Pause size={11} /> : <Play size={11} className="ml-[1px]" />}
              </button>
              {/* 简易声波纹（装饰，不是真频谱） */}
              <div className="flex-1 flex items-center gap-[2px] h-4 overflow-hidden opacity-60">
                {Array.from({ length: 24 }, (_, i) => (
                  <span key={i} className="w-[2px] rounded-full bg-accent/50" style={{ height: `${4 + ((i * 37 + n.createdAt) % 9)}px` }} />
                ))}
              </div>
              <span className="text-[9px] text-brown-light/40 shrink-0">{n.duration ? `${n.duration}s · ` : ''}{fmtTime(n.createdAt)}</span>
              <button onClick={() => remove(n.key)} className="p-1 -m-1 text-brown-light/30 hover:text-rose-warm transition-colors shrink-0" title="删除这条录音">
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
