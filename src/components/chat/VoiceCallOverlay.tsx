import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Settings2, Send } from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import { hasQueuedOutbox, streamKey, useChatStore } from '../../stores/chatStore';
import { RoleAvatar } from '../RoleAvatar';
import { isReplyRecoveryNotice } from '../../utils/replyRecoveryNotice';
import { fetchTtsClip, ttsSpeakOn, ttsStop } from '../../utils/tts';
import { callAudioContext, callPlayer, ensureCallAudioContext, unlockCallPlayer } from '../../utils/voiceCall/callAudio';
import { CALL_SILENCE_MAX_MS, CALL_SILENCE_MIN_MS, callMediaSupported, clampCallSilence, openCallRecorder, type CallRecorder } from '../../utils/voiceCall/recorder';
import { pickSpeechConnection, transcribeCallSegment } from '../../utils/voiceCall/transcribe';
import { createCallSession, type CallPhase, type CallSnapshot, type CallStreamView } from '../../utils/voiceCall/callSession';
import { cleanForSpeech } from '../../utils/voiceCall/sentences';
import { analyzeCallSegment, buildCallTurnLine, CALL_ACOUSTICS_GRACE_MS, callTranscriptText, callTurnCueNote, settleWithin } from '../../utils/voiceCall/callVoiceLine';
import { reportVoiceCueDiagnostic, reportVoiceInputTiming } from '../../utils/clientErrorReport';
import { normalizeVoiceBaseline, type VoiceBaseline } from '../../utils/voiceAcoustics';
import { readUserVoiceBaseline } from '../../utils/userVoiceClipStore';

// 1106·实时语音通话（包①，半双工）。设计与额度审计：test-artifacts/voice-call-1106-cursor-c/DESIGN-AND-QUOTA-AUDIT.md §11
// - 每一轮 = 一条普通用户消息：唯一发送入口是 ChatWindow.handleSend（onSend），不读写 outbox/pending/streams，不调 sendMessage/interrupt。
// - 打断只停本地朗读（ttsStop），不碰服务器与别人的流槽；真正让 TA 停下仍用输入框的停止键。
// - 转写走 /api/relay-transcribe（零模型），音频只在内存；通话态不持久化；不碰 pwa*/首帧/恢复页。
// - 播放器在「语音通话/接听」手势里已解锁（callAudio.unlockCallPlayer），这里只复用，不 new Audio。

export type CallInvite = { id: string; fromAiId: string; text?: string; createdAt: number; ringUntil: number; revision: number };

export interface VoiceCallOverlayProps {
  aiId: string;
  onSend: (text: string) => void;
  onClose: () => void;
  mode?: 'caller' | 'callee';
  invite?: CallInvite;
  onAccept?: (invite: CallInvite) => Promise<'accepted' | 'conflict' | 'late'>;
  onDecline?: (invite: CallInvite) => void;
}

let preferredSilenceMs = 1200; // 本次运行内记住的停顿阈值（默认1.2s快节奏连麦，通话态不持久化，用户偏好留在内存即可）
let preferredCompanionIdleMs = 120_000; // 默认 2 分钟用户未开口时角色主动轻声搭话一次 -> 3分45秒二次轻唤 -> 零额度静默陪睡
const PHASE_LABEL: Record<CallPhase, string> = {
  idle: '准备中', incoming: '来电', connecting: '接通中…', listening: '我在听', transcribing: '听清楚了，整理中…',
  thinking: 'TA 在想…', speaking: 'TA 在说（轻触可打断）', paused: '已暂停', ended: '已挂断',
};

function lastSettledReply(messages: ReadonlyArray<any>, aiId: string, sinceTs: number): { id: string; content: string } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (!m || m.role !== 'assistant' || m.aiId !== aiId || m.roomId) continue;
    if (m.timestamp && sinceTs && m.timestamp < sinceTs) return null;
    if (m.isSystem || m.truncated) continue;
    const id = String(m.id || '');
    if (id.startsWith('stuck-note-') || id.startsWith('note-')) continue;
    const content = String(m.content || '');
    if (!content || content.startsWith('⚠️') || isReplyRecoveryNotice(content)) continue;
    return { id, content };
  }
  return null;
}

export function VoiceCallOverlay({ aiId, onSend, onClose, mode = 'caller', invite, onAccept, onDecline }: VoiceCallOverlayProps) {
  const role = useAppStore((s) => s.roles.find((r) => r.id === aiId));
  const uiShellMode = useAppStore((s) => s.uiShellMode);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const slot = useChatStore((s) => s.streams[streamKey(aiId)]);
  const messages = useChatStore((s) => s.messages);
  const [snap, setSnap] = useState<CallSnapshot>({ phase: mode === 'callee' ? 'incoming' : 'connecting', turns: 0, ttsChars: 0, youSaid: '', heard: '', notice: '', pendingFiller: null, lastError: '' });
  const [micError, setMicError] = useState('');
  const [energy, setEnergy] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [silenceMs, setSilenceMs] = useState(preferredSilenceMs);
  const [companionIdleMs, setCompanionIdleMs] = useState(preferredCompanionIdleMs);
  const recorderRef = useRef<CallRecorder | null>(null);
  const energyRef = useRef(0);
  const energyAtRef = useRef(0);
  const heardRef = useRef(false);
  const silenceRef = useRef(silenceMs);
  silenceRef.current = silenceMs;
  const onSendRef = useRef(onSend); onSendRef.current = onSend;
  const connectionsRef = useRef(apiConnections); connectionsRef.current = apiConnections;
  const roleRef = useRef(role); roleRef.current = role;
  const startedAtRef = useRef(Date.now());
  // 1111：用户自己平时的声音尺度（输入框语音条攒下的基线），只读；通话不往库里写任何东西。
  const baselineRef = useRef<VoiceBaseline | null>(null);

  const session = useMemo(() => createCallSession({
    onSend: (text) => onSendRef.current(text),
    listen: (pauseMs, onSpeech) => {
      const recorder = recorderRef.current;
      if (!recorder || recorder.dead) return Promise.resolve({ blob: null, durationMs: 0, reason: 'error' as const });
      heardRef.current = false;
      return recorder.listen({
        pauseMs: silenceRef.current || pauseMs,
        // 光环只需要约 12 帧/秒：rAF 每帧 setState 会让整屏 60 次/秒重渲
        onEnergy: (value) => {
          const at = performance.now();
          if (at - energyAtRef.current < 80 && Math.abs(value - energyRef.current) < 0.01) return;
          energyAtRef.current = at; energyRef.current = value;
          setEnergy(value);
        },
        // 由录音机里既有的自适应 monitor 判定（与判停同口径），不再用固定能量门；每段都记一下，供「被截断提示重说」
        onSpeech: () => { heardRef.current = true; onSpeech?.(); },
      });
    },
    stopListening: () => recorderRef.current?.stop(),
    flushListening: () => recorderRef.current?.flush(),
    heardSpeech: () => heardRef.current,
    transcribe: async (blob) => {
      const current = roleRef.current;
      const currentConnection = current?.transportMode === 'B' ? connectionsRef.current.find((c) => c.id === current.connectionId) : undefined;
      // 1111：本机声学分析与转写并行（零网络）；字幕/发送闸只看去掉标签的转写，原样转写+声学只用来写这一轮的声音描述。
      const measure = analyzeCallSegment(blob, callAudioContext());
      const spoken = await transcribeCallSegment(
        blob,
        pickSpeechConnection(connectionsRef.current, currentConnection),
        undefined,
        (meta) => {
          reportVoiceInputTiming({
            permissionMs: 0,
            recordingMs: 0,
            finishMs: 0,
            prepareMs: 0,
            requestMs: meta.requestMs,
            responseMs: meta.responseMs,
            totalMs: meta.requestMs + meta.responseMs,
            stop: 'pause',
            interrupted: false,
          }, meta.sttTiming, meta.via);
        },
      );
      const measured = await settleWithin(measure, CALL_ACOUSTICS_GRACE_MS, null);
      return { text: callTranscriptText(spoken), spoken, acoustics: measured?.acoustics ?? null, decoded: measured ? measured.decoded : null };
    },
    composeTurn: (text, parts) => {
      const line = buildCallTurnLine(text, parts, baselineRef.current);
      reportVoiceCueDiagnostic(callTurnCueNote(parts, line));
      return line;
    },
    speak: (sentenceId, text) => {
      const player = callPlayer();
      if (!player) return Promise.resolve({ ok: false, msg: '播放器未解锁，点一下继续' });
      return ttsSpeakOn(player, sentenceId, text, aiId);
    },
    prefetch: (sentenceId, text) => {
      void fetchTtsClip(sentenceId, text, aiId);
    },
    stopSpeaking: () => ttsStop(),
    onChange: (next) => setSnap(next),
    onProactiveSilence: (stage, idleSec) => {
      const prompt = stage === 1
        ? `（语音通话连麦中：ta已经安静了约${Math.max(1, Math.round(idleSec / 60))}分钟没有说话。请像真实打语音电话那样，用你自己的语气自然轻声开口搭一句话——可以温柔问问ta在忙什么、是不是累了，或随口聊一件贴心小事，1~2句自然口语即可。）`
        : '（语音通话连麦中：你刚才轻声唤过ta一次，又过了近4分钟ta还是安安静静没有回应，可能睡着了或在专心忙事。请极轻柔地低语一句“是不是睡着啦，那我不吵你，就在电话这头安静陪着你”之类的话，简短1句即可，说完后就会进入静默陪睡。）';
      const st = useChatStore.getState(); if (st.isConnected) st.sendSilent(prompt, undefined, aiId);
    },
  }, { pauseMs: preferredSilenceMs, mergeMs: 220, companionFirstIdleMs: preferredCompanionIdleMs, companionSecondIdleMs: 225_000 }), [aiId]);

  // 只读地把流槽/落地消息/排队状态喂给状态机（主控 P2-A/B/G：recovering/recoveryPaused/statusText 槽不算在说，不念）
  useEffect(() => {
    // 「TA 在说/想」与 flushOutbox 的忙判同口径：非 recovering/recoveryPaused 的槽，只要 3 分钟内有活动
    // （含只流 thinking / 只有 statusText 的准备期）就算在途；正文为空时不切句、不念，但也绝不触发「没有回话」兜底
    const slotAlive = !!slot && !slot.recovering && !slot.recoveryPaused;
    const busy = slotAlive && (!!slot!.content || !!slot!.thinking || !!slot!.statusText || Date.now() - (slot!.updatedAt || 0) < 3 * 60_000);
    const view: CallStreamView = {
      streaming: busy && slot!.content ? slot!.content : null,
      busy,
      rotationPending: !!slot?.rotationPending,
      // 同窗压缩等待/用量证据不完整（recovering:false + recoveryPaused:true）：flushOutbox 照样按住新件，通话也按在途等，不假报不回听
      held: !!slot && !slot.recovering && !!slot.recoveryPaused,
      settled: lastSettledReply(messages, aiId, startedAtRef.current),
      queued: hasQueuedOutbox(aiId),
    };
    session.updateView(view);
  }, [slot, messages, aiId, session]);

  useEffect(() => {
    let alive = true;
    void settleWithin(readUserVoiceBaseline(), 1500, null).then((stored) => { if (alive && stored) baselineRef.current = normalizeVoiceBaseline(stored); });
    return () => { alive = false; };
  }, []);

  const openMic = useCallback(async () => {
    if (!callMediaSupported()) { setMicError('这个浏览器或地址不支持通话录音（需要 https 与麦克风权限）'); return false; }
    try {
      // 授权返回时已挂断或页面已在后台（接通/继续/接听三条路径同一处）：新流就地释放，回前台由用户再点「继续」
      const recorder = await openCallRecorder(callAudioContext() || ensureCallAudioContext(), () => {
        // 轨道 ended/mute：这条流已经死了，释放并丢掉引用；「继续」会重新 getUserMedia，而不是在死流上 MediaRecorder.start()
        recorderRef.current?.release();
        recorderRef.current = null;
        session.pause('麦克风被系统占用了，点一下继续');
      }, () => session.snapshot().phase === 'ended' || document.visibilityState === 'hidden');
      if (!recorder) return false; // 等授权期间已挂断/卸载/切后台：新流已就地释放
      recorderRef.current?.release();
      recorderRef.current = recorder;
      setMicError('');
      return true;
    } catch (e: any) {
      setMicError(e?.name === 'NotAllowedError' ? '麦克风被拒绝了：请在系统设置里允许，然后点「重试」' : `麦克风打不开：${String(e?.message || e).slice(0, 80)}`);
      return false;
    }
  }, [session]);

  // caller：挂载即接通（仍在打开手势的同一任务里）；callee：等用户点接听
  useLayoutEffect(() => {
    if (mode !== 'caller') { session.setIncoming(); return; } // callee：状态机与界面同处 incoming，接听前零模型零 TTS
    session.setConnecting();
    void openMic().then((ok) => {
      if (!ok) return;
      const phase = session.snapshot().phase;
      if (phase === 'connecting') { session.start(); return; }
      // 授权返回前已切后台被暂停：保持暂停、流不留在后台，「继续」走 resume 重新申请
      if (phase === 'paused') { recorderRef.current?.release(); recorderRef.current = null; }
    });
  }, [mode, openMic, session]);

  // 后台/隐藏：停录停播并释放麦克风轨道（不在后台留采集），回前台点「继续」重新申请；挂断/卸载同样释放
  useEffect(() => {
    const toBackground = () => { session.pause('回到前台后点一下继续'); recorderRef.current?.release(); recorderRef.current = null; };
    const onHide = () => { if (document.visibilityState === 'hidden') toBackground(); };
    const onPageHide = () => toBackground();
    // 系统级音频中断（来电/Siri）：常驻播放器只收到 pause；tts.ts 通话模式会据此结束当前句的 done，队列不会挂死
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      session.hangUp();
      recorderRef.current?.release();
      recorderRef.current = null;
    };
  }, [session]);

  // 切角色/切群聊/离开聊天页 → 自动挂断
  const currentAiId = useAppStore((s) => s.currentAiId);
  const currentRoomId = useAppStore((s) => s.currentRoomId);
  const currentPage = useAppStore((s) => s.currentPage);
  useEffect(() => {
    if (currentAiId !== aiId || currentRoomId || currentPage !== 'chat') { session.hangUp(); onClose(); }
  }, [currentAiId, currentRoomId, currentPage, aiId, session, onClose]);

  const hangUp = () => { session.hangUp(); recorderRef.current?.release(); recorderRef.current = null; onClose(); };
  const resume = async () => {
    unlockCallPlayer(); ensureCallAudioContext();
    // 没收到 ended/mute 但流已不活（或录音机已标死）：同样丢掉重开，不在死流上再 listen
    const stale = recorderRef.current;
    if (stale && (stale.dead || !stale.stream.active)) { stale.release(); recorderRef.current = null; }
    if (!recorderRef.current) { const ok = await openMic(); if (!ok) return; }
    if (snap.phase === 'connecting' || snap.phase === 'idle') session.start(); else session.resume();
  };
  const accept = async () => {
    if (!invite || !onAccept) return;
    // 接听手势里先解锁，再 await 服务端 CAS（主控 P2-I）
    unlockCallPlayer(); ensureCallAudioContext();
    session.setConnecting();
    let verdict: 'accepted' | 'conflict' | 'late' = 'late';
    try { verdict = await onAccept(invite); } catch { verdict = 'late'; }
    if (verdict !== 'accepted') { setMicError(verdict === 'conflict' ? '已经在别的设备接听了' : '这通来电已经过期'); setTimeout(hangUp, 1600); return; }
    if (invite.text && invite.text.trim()) {
      useChatStore.getState().pushAssistantMessage(aiId, invite.text.trim(), undefined, true, false, undefined, invite.createdAt || Date.now(), `call-opening-${invite.id}`);
    }
    const ok = await openMic();
    if (ok) {
      if (invite.text && invite.text.trim()) session.speakOpening(invite.text.trim());
      else session.start();
    }
  };

  const phase = snap.phase;
  const active = phase !== 'idle' && phase !== 'ended' && phase !== 'incoming';
  const heard = useMemo(() => cleanForSpeech(snap.heard).slice(-160), [snap.heard]);
  const isAbyssal = uiShellMode === 'abyssal_v2';
  const accent = isAbyssal ? '#3b44b3' : (role?.color || '#bf8568');
  const halo = phase === 'speaking' ? 1 : phase === 'listening' ? Math.min(1, energy * 18) : phase === 'thinking' ? 0.5 : 0.15;

  return (
    <div
      className="fixed inset-0 z-[9000] flex flex-col text-white select-none"
      data-pgy-user-inflight={active ? 'voice-call' : undefined}
      onPointerDown={() => { ensureCallAudioContext(); }}
      style={{ background: isAbyssal ? 'radial-gradient(110% 70% at 50% 0%, rgba(36,46,125,0.42) 0%, #050811 52%, #03050a 100%)' : `radial-gradient(120% 80% at 50% 0%, ${accent}55 0%, #171412 55%, #0e0c0b 100%)`, paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      role="dialog" aria-label={`与${role?.name || '角色'}语音通话`}
    >
      <style>{`@keyframes pgy-call-breathe{0%,100%{transform:scale(1);opacity:.55}50%{transform:scale(1.08);opacity:.9}}@keyframes pgy-call-ring{0%{transform:scale(.9);opacity:.6}100%{transform:scale(1.6);opacity:0}}`}</style>
      <div className="flex items-center justify-between px-5 pt-4 text-[12px] text-white/60">
        <span>{PHASE_LABEL[phase]}</span>
        <span className="font-mono tabular-nums">{snap.turns} 轮 · 已念 {snap.ttsChars} 字</span>
      </div>

      <button type="button" onClick={() => { ensureCallAudioContext(); if (phase === 'speaking' || phase === 'thinking') session.interruptSpeaking(); else if (phase === 'listening') session.finishCurrentSpeech(); }} className="flex-1 flex flex-col items-center justify-center gap-5 px-8" aria-label={phase === 'speaking' ? '轻触打断 TA 的朗读' : phase === 'listening' ? '说完轻触立即发送' : undefined}>
        <div className="relative grid place-items-center" style={{ width: 168, height: 168 }}>
          <span className="absolute inset-0 rounded-full" style={{ background: accent, opacity: 0.18 * halo + 0.06, filter: 'blur(14px)', animation: phase === 'speaking' || phase === 'listening' ? 'pgy-call-breathe 2.6s ease-in-out infinite' : undefined, transform: `scale(${0.9 + halo * 0.25})`, transition: 'transform .18s ease-out, opacity .18s ease-out' }} />
          {phase === 'incoming' && <span className="absolute inset-4 rounded-full border-2" style={{ borderColor: accent, animation: 'pgy-call-ring 1.6s ease-out infinite' }} />}
          <span className="absolute inset-5 rounded-full border" style={{ borderColor: `${accent}66` }} />
          <RoleAvatar name={role?.name} color={role?.color} avatar={role?.avatar} size={112} className="relative shadow-2xl" />
        </div>
        <div className="text-center space-y-1">
          <div className="text-[20px] font-medium tracking-wide">{role?.name || '角色'}</div>
          <div className="text-[12px] text-white/55">{phase === 'incoming' ? (invite?.text ? cleanForSpeech(invite.text).slice(0, 60) : 'TA 想和你通话') : snap.notice || (phase === 'listening' ? '说吧，停顿自动发 · 或说完轻触立发' : '')}</div>
        </div>
        <div className="w-full max-w-sm min-h-[88px] space-y-2 text-left">
          {snap.youSaid && <p className="text-[13px] leading-relaxed text-white/60"><span className="text-white/35 mr-1">你</span>{snap.youSaid}</p>}
          {heard && <p className="text-[15px] leading-relaxed text-white/90 font-serif">{heard}</p>}
          {micError && <p className="text-[12px] text-rose-300/90">{micError}</p>}
          {!micError && snap.lastError && <p className="text-[11px] text-white/40">{snap.lastError}</p>}
        </div>
      </button>

      {phase === 'listening' && !snap.pendingFiller && (
        <div className="px-6 pb-2 flex justify-center">
          <button type="button" onClick={() => { unlockCallPlayer(); ensureCallAudioContext(); session.finishCurrentSpeech(); }} className={`inline-flex items-center gap-1.5 px-4 py-2 text-[12px] active:scale-95 transition ${isAbyssal ? 'border-b border-[#4558d8] bg-[#242e7d]/35 text-[#eef4ff]' : 'rounded-full bg-white/12 text-white/90'}`}><Send size={13} /> 说完立发</button>
        </div>
      )}

      {snap.pendingFiller && (
        <div className="px-6 pb-2 flex justify-center">
          <button type="button" onClick={() => session.sendPendingFiller()} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-[12px] active:scale-95"><Send size={13} /> 把「{snap.pendingFiller.text}」发出去</button>
        </div>
      )}

      {showSettings && (
        <div className={`mx-6 mb-3 p-3 text-[12px] text-white/75 space-y-2.5 ${isAbyssal ? 'border-t border-b border-[#9eb4dc]/20 bg-[#070b16]/85' : 'rounded-2xl bg-white/8'}`}>
          <div className="flex items-center justify-between"><span>停多久算说完</span><span className="font-mono">{(silenceMs / 1000).toFixed(1)}s</span></div>
          <input type="range" min={CALL_SILENCE_MIN_MS} max={CALL_SILENCE_MAX_MS} step={100} value={silenceMs} onChange={(e) => { const v = clampCallSilence(Number(e.target.value)); setSilenceMs(v); preferredSilenceMs = v; }} className="w-full" aria-label="停顿多久算说完" />
          <div className="space-y-1.5 pt-1 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span>我不说话时 TA 主动开口</span>
              <span className="font-mono text-[11px] text-white/60">{companionIdleMs === 0 ? '已关闭' : `${(companionIdleMs / 60_000).toFixed(companionIdleMs % 60_000 === 0 ? 0 : 1)} 分钟`}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {([
                [0, '关闭'],
                [90_000, '1.5分'],
                [120_000, '2分·默认'],
                [180_000, '3分'],
              ] as const).map(([ms, label]) => (
                <button
                  key={ms}
                  type="button"
                  onClick={() => { setCompanionIdleMs(ms); preferredCompanionIdleMs = ms; session.setCompanionIdleMs(ms); }}
                  className={`py-1 text-[11px] transition ${companionIdleMs === ms ? (isAbyssal ? 'border-b border-[#4558d8] text-[#eef4ff] bg-[#242e7d]/35' : 'rounded-lg bg-white/25 text-white') : 'text-white/50 hover:text-white/80'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[10px] text-white/45 leading-relaxed">双向通话节奏：默认安静满 2 分钟 TA 温柔搭话一次；若仍未回应，约 3 分 45 秒后再轻声确认一次并转入「零额度静默陪睡」，整晚不再耗费额度，你一开口立即唤醒。</p>
        </div>
      )}

      <div className="flex items-center justify-center gap-7 pb-8 pt-2">
        {phase === 'incoming' ? (
          <>
            <button type="button" onClick={() => { onDecline?.(invite!); hangUp(); }} className="grid h-14 w-14 place-items-center rounded-full bg-rose-500/90 active:scale-95" aria-label="拒绝来电"><PhoneOff size={22} /></button>
            <button type="button" onClick={() => { void accept(); }} className="grid h-16 w-16 place-items-center rounded-full bg-emerald-500/90 active:scale-95 shadow-lg" aria-label="接听"><Mic size={24} /></button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setShowSettings((v) => !v)} className="grid h-12 w-12 place-items-center rounded-full bg-white/10 active:scale-95" aria-label="通话设置"><Settings2 size={18} /></button>
            {phase === 'paused' || phase === 'connecting' || !!micError ? (
              <button type="button" onClick={() => { void resume(); }} className="grid h-16 w-16 place-items-center rounded-full bg-emerald-500/90 active:scale-95 shadow-lg" aria-label={micError ? '重试' : '继续'}><Mic size={24} /></button>
            ) : (
              <button type="button" onClick={() => session.pause('已暂停，点一下继续')} className="grid h-16 w-16 place-items-center rounded-full bg-white/15 active:scale-95" aria-label="暂停"><MicOff size={22} /></button>
            )}
            <button type="button" onClick={hangUp} className="grid h-12 w-12 place-items-center rounded-full bg-rose-500/90 active:scale-95" aria-label="挂断"><PhoneOff size={18} /></button>
          </>
        )}
      </div>
    </div>
  );
}
