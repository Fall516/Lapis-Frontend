// 1106·实时语音通话 · 半双工状态机（无框架依赖，vm 可实跑）
//
// idle → connecting → listening ⇄ thinking → speaking → listening …（paused 可从任何活动态进入，需手势恢复）
//
// 每一轮：录一段（recorder）→ 转写（transcribe）→ 发送闸（turnGate）→ onSend（= ChatWindow.handleSend，
// 唯一发送入口，普通消息、同价）→ 观察流槽切句朗读（speak = tts.ttsSpeakOn）→ 流结束补尾句 → 等 400ms → 再听。
// 不读写 outbox/pending/streams，不调 sendMessage/runHiddenContinuation/interrupt；打断只 stopSpeaking。

import { classifyTranscript, createTurnGate, type TranscriptDecision } from './turnGate.ts';
import { createSpokenLedger, takeSentences } from './sentences.ts';
import type { CallSegment } from './recorder.ts';
import type { CallTurnPart } from './callVoiceLine.ts';

/**
 * 1111：转写可以只回字符串（旧行为：发纯转写），也可以连同原样转写与本机声学特征一起回；
 * text 用于字幕/发送闸，spoken+acoustics 只用来给这一轮生成声音描述（composeTurn）。
 */
export type CallHeard = string | { text: string; spoken: string; acoustics?: CallTurnPart['acoustics']; decoded?: CallTurnPart['decoded'] };

export type CallPhase = 'idle' | 'incoming' | 'connecting' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'paused' | 'ended';

export interface CallStreamView {
  /** 流槽可见正文（已 stripDisplayProtocols 之前的原文，由本机清洗）；无槽为 null */
  streaming: string | null;
  /** 槽是否算「TA 在说/想」：recovering/recoveryPaused/只有 statusText 的槽不算 */
  busy: boolean;
  rotationPending: boolean;
  /**
   * 槽被按住等待（非 recovering 的 recoveryPaused：同窗压缩等待/用量证据不完整，原请求已保留）。
   * 不算「在说」、不念，但这一轮仍在途：不兜底回听、不发第二件（与 flushOutbox 忙判同口径）。
   */
  held?: boolean;
  /** 已落地的最近一条角色消息（已排除系统小注/找回提示/截断/群聊/他人），无则 null */
  settled: { id: string; content: string } | null;
  /** 同角色 outbox 里已有待发件 */
  queued: boolean;
}

export interface CallSessionDeps {
  onSend: (text: string) => void;
  /** 录一段；onSpeech 只在「守窗」调用时传入：一检测到人声就回调（可多次），用于尾句合并窗 */
  listen: (pauseMs: number, onSpeech?: () => void) => Promise<CallSegment>;
  stopListening: () => void;
  /** 用户主动点「说完立发」：把当前在录段立即按 pause 结清送转写，不等尾部静音窗 */
  flushListening?: () => void;
  /** 当前在录的这一段，录音机 monitor 是否已判定听到人声（只用于提示，不参与判停/发送） */
  heardSpeech?: () => boolean;
  transcribe: (blob: Blob) => Promise<CallHeard>;
  /** 1111：把这一轮的纯转写和各段证据合成要发的正文（同一协议行）；不传或返回 null 时发纯转写。必须同步、零网络。 */
  composeTurn?: (text: string, parts: ReadonlyArray<CallTurnPart>) => string | null;
  speak: (sentenceId: string, text: string) => Promise<{ ok: boolean; msg?: string; done?: Promise<void>; blocked?: boolean }>;
  /** 可选前瞻预取下一句音频（复用 tts 共享缓存，零重复扣费），消除句间合成空白 */
  prefetch?: (sentenceId: string, text: string) => void;
  stopSpeaking: () => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  onChange?: (snapshot: CallSnapshot) => void;
  /** 1202 双向语音通话静默关怀回调：stage=1 为默认2分钟首次轻声开口；stage=2 为约3分45秒二次轻唤；之后进入零额度静默陪睡挂机。 */
  onProactiveSilence?: (stage: 1 | 2, idleSec: number) => void;
}

export interface CallSettings {
  pauseMs: number;
  mergeMs: number;
  minSegmentMs: number;
  postSpeechGapMs: number;
  junkBreaker: number;
  idleReplyTimeoutMs: number;
  /** 默认 0（单测关闭）；实机默认传 120_000（2 分钟）触发第一次角色主动开口 */
  companionFirstIdleMs: number;
  /** 第二次轻唤间隔（默认 225_000 = 3 分 45 秒），之后自动转入零额度静默陪睡 */
  companionSecondIdleMs: number;
}

export const CALL_DEFAULTS: CallSettings = {
  pauseMs: 2000,
  mergeMs: 1200,
  minSegmentMs: 450,
  postSpeechGapMs: 400,
  junkBreaker: 3,
  idleReplyTimeoutMs: 10_000,
  companionFirstIdleMs: 0,
  companionSecondIdleMs: 225_000,
};

// 录音机连续交回「几乎零时长的空段」（真实录音机的 silent≥8s、pause≥1.5s，做不到）即视为坏掉：
// 第 3 次进 paused 等手势，而不是立刻再听形成忙循环。
const FAST_EMPTY_SEGMENT_MS = 100;
const FAST_EMPTY_LIMIT = 3;
const HELD_NOTICE = 'TA 那边在整理上下文，回复会接着到';

export interface CallSnapshot {
  phase: CallPhase;
  turns: number;           // 已发出的用户轮数
  ttsChars: number;        // 本次通话已合成字数
  youSaid: string;         // 最近一次转写（字幕）
  heard: string;           // 角色当前字幕（流式/终态）
  notice: string;          // 一句话提示（没听清/回声已忽略/TA 在换窗口…）
  pendingFiller: { turnId: string; text: string } | null; // 填充词待用户点「发送」
  lastError: string;
}

export function createCallSession(deps: CallSessionDeps, settings: Partial<CallSettings> = {}) {
  const cfg: CallSettings = { ...CALL_DEFAULTS, ...settings };
  const now = deps.now || (() => Date.now());
  const setTimer = deps.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer || ((h) => clearTimeout(h as any));
  const recentTts: string[] = [];
  const ledger = createSpokenLedger();
  const snap: CallSnapshot = { phase: 'idle', turns: 0, ttsChars: 0, youSaid: '', heard: '', notice: '', pendingFiller: null, lastError: '' };
  let view: CallStreamView = { streaming: null, busy: false, rotationPending: false, settled: null, queued: false };
  let generation = 0;              // 挂断/暂停后旧的异步分支全部失效
  let mergeBuffer = '';            // 尾句合并窗里攒的话
  let mergeParts: CallTurnPart[] = []; // 与 mergeBuffer 同步攒的分段证据（只用于声音描述）
  let sendingParts: CallTurnPart[] = []; // 发送闸放行那一刻这一轮的分段证据
  let fillerParts: CallTurnPart[] = [];  // 填充词待用户点「发送」时那一轮的分段证据
  let mergeTimer: unknown = null;
  let replyTimer: unknown = null;
  let companionTimer: unknown = null;
  let silenceStage: 0 | 1 | 2 | 3 = 0;
  let sentAt = 0;                  // 本轮 onSend 时间
  let settledIdSeen: string | null = null;
  let speakQueue: Promise<void> = Promise.resolve();
  let speakingNow = 0;
  const pendingSpeak: Array<{ id: string; text: string; prefetched: boolean }> = [];
  let turnSeq = 0;
  let fastEmpty = 0;               // 连续零时长空段计数（坏录音机的退避上限）
  const gate = createTurnGate({
    onSend: (text) => {
      sentAt = now();
      snap.turns += 1;
      const parts = sendingParts;
      sendingParts = [];
      let line: string | null = null;
      try { line = parts.length && deps.composeTurn ? deps.composeTurn(text, parts) : null; } catch { line = null; }
      deps.onSend(line || text);
    },
    recentTts: () => recentTts,
  });

  const emit = () => { deps.onChange?.({ ...snap }); };
  const setPhase = (phase: CallPhase) => { if (snap.phase !== phase) { snap.phase = phase; emit(); } };
  const notice = (text: string) => { snap.notice = text; emit(); };
  // 这一轮还没结束：在说/在想（busy）或被按住等压缩（held）。只有 busy 的正文才念。
  const waiting = () => view.busy || !!view.held;

  const invalidate = () => {
    // 旧代际的朗读/录音/定时器全部作废：队列清空、计数归零（旧闭包里的 finally 见 gen 不同不会再改计数）
    generation += 1;
    speakQueue = Promise.resolve();
    speakingNow = 0;
    pendingSpeak.length = 0;
  };
  const prefetchAhead = () => {
    if (!deps.prefetch) return;
    // 队列首位正在播放或即将播放，滚动提前合成紧后最多 2 句，既消除句间卡顿又避免打断时多耗 TTS 额度。
    for (let i = 1; i <= 2 && i < pendingSpeak.length; i += 1) {
      const item = pendingSpeak[i];
      if (!item.prefetched) {
        item.prefetched = true;
        try { deps.prefetch(item.id, item.text); } catch { /* 预取失败不阻断正式朗读 */ }
      }
    }
  };
  const clearCompanion = () => {
    if (companionTimer) { clearTimer(companionTimer); companionTimer = null; }
  };
  const armCompanion = () => {
    clearCompanion();
    if (!(cfg.companionFirstIdleMs > 0) || silenceStage >= 2) return;
    if (snap.phase !== 'listening' || waiting() || view.queued || view.rotationPending) return;
    const delayMs = silenceStage === 0 ? cfg.companionFirstIdleMs : cfg.companionSecondIdleMs;
    const gen = generation;
    companionTimer = setTimer(() => {
      companionTimer = null;
      if (gen !== generation || snap.phase !== 'listening') return;
      if (waiting() || view.queued || view.rotationPending || mergeBuffer || deps.heardSpeech?.()) {
        armCompanion();
        return;
      }
      const nextStage: 1 | 2 = silenceStage === 0 ? 1 : 2;
      silenceStage = nextStage;
      invalidate();
      deps.stopListening();
      if (deps.onProactiveSilence) {
        awaitReply();
        notice(nextStage === 1 ? '见你安静了一会儿，TA 准备开口…' : 'TA 正轻声确认你是不是困了…');
        deps.onProactiveSilence(nextStage, Math.max(1, Math.round(delayMs / 1000)));
      } else {
        void listenLoop();
      }
    }, delayMs);
  };
  const stopAll = () => {
    invalidate();
    if (mergeTimer) { clearTimer(mergeTimer); mergeTimer = null; }
    if (replyTimer) { clearTimer(replyTimer); replyTimer = null; }
    clearCompanion();
    deps.stopListening();
    deps.stopSpeaking();
  };

  // ── 听 ──
  // 录音机的同步异常 / 死流（轨道 ended 后复用）不能变成「立刻再听」的微任务死循环：
  // 进 paused 要求手势恢复（Overlay 的「继续」会重新申请麦克风）。
  const safeListen = (pauseMs: number, onSpeech?: () => void): Promise<CallSegment> => {
    const failed = (e: any): CallSegment => ({ blob: null, durationMs: 0, reason: 'error', error: String(e?.message || e) });
    try {
      // 返回 rejected Promise 也按 error 段处理，不让 listenLoop 未处理拒绝、停在 listening 无人在听
      return Promise.resolve(deps.listen(pauseMs, onSpeech)).catch(failed);
    } catch (e: any) {
      return Promise.resolve({ blob: null, durationMs: 0, reason: 'error' as const, error: String(e?.message || e) });
    }
  };
  const micFailed = (detail?: string) => {
    stopAll();
    snap.lastError = detail || '';
    setPhase('paused');
    notice('麦克风断开了，点一下继续');
  };
  const listenLoop = async () => {
    const gen = generation;
    setPhase('listening');
    if (silenceStage === 2 && !waiting()) {
      silenceStage = 3;
      notice('静默陪睡守候中 · 不再耗额度，你一开口我就在');
    }
    if (!companionTimer && silenceStage < 2 && cfg.companionFirstIdleMs > 0) armCompanion();
    const segment = await safeListen(cfg.pauseMs);
    if (gen !== generation) return;
    if (segment.reason === 'error') { micFailed(segment.error); return; }
    if (segment.reason === 'stopped') return; // 谁叫停谁负责下一步（暂停/挂断/发送），不自己再听
    const transcribable = segment.reason !== 'silent' && !!segment.blob && segment.durationMs >= cfg.minSegmentMs;
    fastEmpty = !transcribable && segment.durationMs < FAST_EMPTY_SEGMENT_MS ? fastEmpty + 1 : 0;
    if (fastEmpty >= FAST_EMPTY_LIMIT) { micFailed('录音机连续交回空段'); return; }
    if (segment.reason === 'silent' || !segment.blob) {
      if (snap.phase === 'listening') { if (silenceStage < 3) notice('我在听，你说'); void listenLoop(); }
      return;
    }
    if (segment.durationMs < cfg.minSegmentMs) { void listenLoop(); return; }
    // 尾句合并窗（主控 P2-F）：这一段说完的 mergeMs 内用户又开口 → 追加到同一条再发（一句话一轮）。
    // 监听从段结束的瞬间就开始、与转写并行，所以典型情况下不额外增加等待。
    // 「又开口」由录音机里既有的自适应 monitor 判定（heardSpeech：自适应阈值 + 320ms 起算），与判停同口径；
    // 误触（关门/咳嗽不足 320ms）不会触发；触发后这一段仍由 monitor 的 2s 安静判完，不另设保险定时器。
    const segmentEndedAt = now();
    let spoke = false;
    let wake: () => void = () => {};
    const onSpeech = () => { if (!spoke) { spoke = true; wake(); } };
    let watch = safeListen(cfg.pauseMs, onSpeech);
    setPhase('transcribing');
    let text = '';
    const parts: CallTurnPart[] = [];
    try {
      const heard = readHeard(await deps.transcribe(segment.blob), segment);
      text = heard.text;
      if (heard.part) parts.push(heard.part);
    } catch (e: any) {
      if (gen !== generation) return;
      deps.stopListening();
      snap.lastError = String(e?.message || e || '转写失败');
      notice('没听清（转写失败），再说一次');
      void listenLoop();
      return;
    }
    if (gen !== generation) return;
    let windowStart = segmentEndedAt;
    while (classifyTranscript(text, recentTts) === 'send') {
      const remaining = Math.max(0, cfg.mergeMs - (now() - windowStart));
      if (!spoke && remaining > 0) {
        await new Promise<void>((resolve) => { wake = resolve; mergeTimer = setTimer(resolve, remaining); });
        if (mergeTimer) { clearTimer(mergeTimer); mergeTimer = null; }
      }
      if (gen !== generation) return;
      if (!spoke) break;
      // 窗内又开口：等这段说完，转写后拼到同一条，再开下一个窗
      setPhase('listening');
      notice('继续说…');
      const more = await watch;
      if (gen !== generation) return;
      if (more.reason === 'error') { micFailed(more.error); return; }
      const moreEndedAt = now();
      spoke = false;
      watch = safeListen(cfg.pauseMs, onSpeech);
      if (more.blob && more.durationMs >= cfg.minSegmentMs) {
        setPhase('transcribing');
        let extra: { text: string; part: CallTurnPart | null } = { text: '', part: null };
        try { extra = readHeard(await deps.transcribe(more.blob), more); } catch { extra = { text: '', part: null }; }
        if (gen !== generation) return;
        if (extra.text.trim()) {
          text = `${text} ${extra.text.trim()}`;
          if (extra.part) parts.push(extra.part);
        }
      }
      windowStart = moreEndedAt;
    }
    deps.stopListening(); // 停掉仍在守窗的那次 listen（它会以 stopped 结束，不再被处理）
    void watch.catch(() => {});
    handleTranscript(text, parts);
  };

  // 转写结果统一成「纯转写 + 这一段的证据」；只回字符串的旧实现照样可用（证据里没有声学特征）。
  const readHeard = (heard: CallHeard, segment: CallSegment): { text: string; part: CallTurnPart | null } => {
    const speechMs = segment.reason === 'pause' ? Math.max(0, segment.durationMs - cfg.pauseMs) : segment.durationMs;
    if (typeof heard === 'string') return { text: heard, part: heard.trim() ? { spoken: heard, speechMs, acoustics: null } : null };
    const text = String(heard?.text || '');
    const decoded = heard.decoded === undefined ? {} : { decoded: heard.decoded };
    return { text, part: text.trim() ? { spoken: String(heard.spoken || text), speechMs, acoustics: heard.acoustics || null, ...decoded } : null };
  };

  const handleTranscript = (text: string, parts: CallTurnPart[] = []) => {
    const turnId = `t${++turnSeq}`;
    snap.youSaid = text;
    // 在途/排队：不发，本地合并到下一句（主控 P2-A/B）
    if (waiting() || view.queued || view.rotationPending) {
      mergeBuffer = mergeBuffer ? `${mergeBuffer} ${text}` : text;
      mergeParts = [...mergeParts, ...parts];
      notice(view.rotationPending ? 'TA 在换窗口，稍等' : 'TA 还在说，等一下一起发');
      setPhase(view.busy ? 'speaking' : 'listening');
      if (!view.busy) void listenLoop();
      return;
    }
    const merged = mergeBuffer ? `${mergeBuffer} ${text}` : text;
    const turnParts = [...mergeParts, ...parts];
    mergeBuffer = '';
    mergeParts = [];
    sendingParts = turnParts;
    const result = gate.offer(turnId, merged);
    sendingParts = [];
    const decision = result.decision as TranscriptDecision | 'duplicate';
    if (decision === 'send') {
      silenceStage = 0;
      clearCompanion();
      snap.notice = '';
      snap.pendingFiller = null;
      fillerParts = [];
      awaitReply();
      return;
    }
    if (decision === 'filler') {
      fillerParts = turnParts;
      snap.pendingFiller = { turnId, text: result.text };
      notice('只听到一声「' + result.text + '」，要发就点一下');
    } else if (decision === 'echo') {
      notice('回声已忽略');
    } else {
      notice('没听清，再说一次');
    }
    if (gate.junkStreak() >= cfg.junkBreaker) {
      deps.stopListening();
      setPhase('paused');
      notice('连续几次没听清，点一下继续');
      return;
    }
    void listenLoop();
  };

  // ── 等回复 / 念 ──
  const armReplyFallback = (ms: number) => {
    if (replyTimer) clearTimer(replyTimer);
    const gen = generation;
    replyTimer = setTimer(() => {
      replyTimer = null;
      if (gen !== generation) return;
      // 槽在途、被按住等压缩、或本角色 outbox 里还排着这一件：回复还会来，不假报「没有回话」
      if (snap.phase === 'thinking' && !waiting() && !view.queued && speakingNow === 0) { notice('TA 暂时没有回话，你可以继续说'); void listenLoop(); }
    }, ms);
  };

  const awaitReply = () => {
    clearCompanion();
    setPhase('thinking');
    // 以发送当下已落地的最近一条角色消息为基线：只有比它更新的落地消息才算本轮回复（上一轮的回复不会被再当成新回复）
    settledIdSeen = view.settled?.id ?? null;
    armReplyFallback(cfg.idleReplyTimeoutMs);
    consumeView();
  };

  const enqueueSpeak = (text: string) => {
    if (!ledger.claim(text)) return;
    const gen = generation;
    const sentenceId = `call:${snap.turns}:${ledger.size()}`;
    speakingNow += 1;
    pendingSpeak.push({ id: sentenceId, text, prefetched: false });
    prefetchAhead();
    speakQueue = speakQueue.then(async () => {
      if (gen !== generation) return;
      setPhase('speaking');
      snap.heard = text; emit();
      const result = await deps.speak(sentenceId, text);
      if (gen !== generation) return;
      if (result.ok) {
        snap.ttsChars += text.length;
        recentTts.push(text); if (recentTts.length > 3) recentTts.shift();
        emit();
        if (result.done) await result.done;
      } else if (result.blocked) {
        // iOS 系统中断/音频会话被收回：后面每句 play() 都会被拒，与其「秒念完」整条回复，不如停下等手势
        stopAll();
        snap.lastError = result.msg || '';
        setPhase('paused');
        notice('播放被打断了，点一下继续');
      } else if (result.msg) { snap.lastError = result.msg; emit(); }
    }).catch(() => {}).finally(() => {
      if (gen !== generation) return; // 已被打断/暂停/挂断：计数已归零，不再动
      if (pendingSpeak[0]?.id === sentenceId) pendingSpeak.shift();
      speakingNow -= 1;
      prefetchAhead();
      if (speakingNow === 0 && !waiting() && snap.phase === 'speaking') afterSpeaking();
    });
  };

  const afterSpeaking = () => {
    const gen = generation;
    setTimer(() => {
      if (gen !== generation) return;
      if (speakingNow === 0 && !waiting() && (snap.phase === 'speaking' || snap.phase === 'thinking')) {
        if (mergeBuffer) { const text = mergeBuffer; const parts = mergeParts; mergeBuffer = ''; mergeParts = []; handleTranscript(text, parts); return; }
        void listenLoop();
      }
    }, cfg.postSpeechGapMs);
  };

  const consumeView = () => {
    if (snap.phase !== 'thinking' && snap.phase !== 'speaking') return;
    if (view.streaming != null && view.busy) {
      if (replyTimer) { clearTimer(replyTimer); replyTimer = null; }
      const { sentences } = takeSentences(view.streaming, false);
      if (snap.notice === HELD_NOTICE) snap.notice = '';
      snap.heard = view.streaming;
      for (const sentence of sentences) enqueueSpeak(sentence);
      if (!sentences.length) emit();
      return;
    }
    // 槽没了：看最近一条落地消息是不是本轮之后的新消息
    const settled = view.settled;
    if (settled && settled.id !== settledIdSeen) {
      settledIdSeen = settled.id;
      if (replyTimer) { clearTimer(replyTimer); replyTimer = null; }
      const { sentences } = takeSentences(settled.content, true);
      if (snap.notice === HELD_NOTICE) snap.notice = '';
      snap.heard = settled.content;
      for (const sentence of sentences) enqueueSpeak(sentence);
      if (speakingNow === 0) { setPhase('speaking'); afterSpeaking(); }
      return;
    }
    // 被按住等压缩：原请求保留、回复还会来——停在「TA 在想」，不念、不兜底、不发第二件
    if (view.held && !view.busy) {
      if (snap.phase === 'thinking' && snap.notice !== HELD_NOTICE) notice(HELD_NOTICE);
      return;
    }
    if (snap.phase === 'speaking' && speakingNow === 0 && !view.busy) { afterSpeaking(); return; }
    // 流开始过又没了、也没有新落地消息（出错/取消/剥空）：短超时回到听，不补发
    if (snap.phase === 'thinking' && !view.busy && !view.queued && speakingNow === 0 && !replyTimer) armReplyFallback(4000);
  };

  return {
    snapshot: () => ({ ...snap }),
    /** 由 UI 把只读的流槽/消息/排队状态喂进来 */
    updateView(next: CallStreamView) {
      const wasWaiting = waiting();
      view = next;
      if (snap.phase === 'thinking' || snap.phase === 'speaking') consumeView();
      else if (snap.phase === 'listening' && mergeBuffer && wasWaiting && !waiting() && !next.queued) {
        // 先停掉 listening 态那次还在录的 listen（与 sendPendingFiller 同口径），否则它与念完后再起的那段并录，下一句发两次
        const cut = !!deps.heardSpeech?.(); // 用户正说着的下一句会随这一段停掉（不补发），提示重说
        const turns = snap.turns;
        invalidate(); deps.stopListening();
        const text = mergeBuffer; const parts = mergeParts; mergeBuffer = ''; mergeParts = []; handleTranscript(text, parts);
        if (cut && snap.turns > turns) notice('刚才那句没听全，请再说一遍');
      }
    },
    /** 接通（手势内已完成解锁/录音权限后调用） */
    start() {
      if (snap.phase !== 'idle' && snap.phase !== 'connecting' && snap.phase !== 'paused' && snap.phase !== 'incoming') return;
      invalidate();
      gate.resetJunk();
      fastEmpty = 0;
      snap.notice = ''; snap.lastError = '';
      void listenLoop();
    },
    /** 轻触打断：只停本地朗读，不碰服务器；回到听 */
    interruptSpeaking() {
      if (snap.phase !== 'speaking' && snap.phase !== 'thinking') return;
      invalidate();
      if (replyTimer) { clearTimer(replyTimer); replyTimer = null; }
      deps.stopSpeaking();
      notice('');
      void listenLoop();
    },
    /** 后台/来电/轨道丢失：全停，需手势 resume */
    pause(reason: string) {
      // incoming 未接听：切后台不能把它变成 paused（否则「继续」会绕过接听 CAS 直接开听）
      if (snap.phase === 'idle' || snap.phase === 'ended' || snap.phase === 'incoming') return;
      stopAll();
      setPhase('paused');
      notice(reason);
    },
    resume() { if (snap.phase === 'paused') { invalidate(); gate.resetJunk(); fastEmpty = 0; snap.notice = ''; void listenLoop(); } },
    /** 聆听态用户点「说完立发」：零等待截断当前录音段送往转写与发送 */
    finishCurrentSpeech() { if (snap.phase === 'listening') deps.flushListening?.(); },
    /** 用户点了「发送」把填充词发出去 */
    sendPendingFiller() {
      const pending = snap.pendingFiller;
      if (!pending) return false;
      silenceStage = 0;
      clearCompanion();
      snap.pendingFiller = null;
      sendingParts = fillerParts;
      fillerParts = [];
      const sent = gate.forceSend(pending.turnId);
      sendingParts = [];
      if (!sent) return false;
      invalidate(); deps.stopListening();
      awaitReply();
      return true;
    },
    hangUp() {
      stopAll();
      mergeBuffer = '';
      mergeParts = [];
      fillerParts = [];
      setPhase('ended');
    },
    setIncoming() { setPhase('incoming'); },
    setConnecting() { setPhase('connecting'); },
    /** 来电接听后先朗读角色的开场白，读完自动转入正常倾听与静默关怀计时 */
    speakOpening(openingText: string) {
      const clean = String(openingText || '').trim();
      if (!clean) { this.start(); return; }
      invalidate();
      gate.resetJunk();
      fastEmpty = 0;
      silenceStage = 0;
      snap.notice = ''; snap.lastError = '';
      const { sentences } = takeSentences(clean, true);
      if (!sentences.length) { this.start(); return; }
      setPhase('speaking');
      for (const sentence of sentences) enqueueSpeak(sentence);
    },
    setCompanionIdleMs(firstIdleMs: number, secondIdleMs?: number) {
      cfg.companionFirstIdleMs = Math.max(0, Math.round(Number(firstIdleMs) || 0));
      if (secondIdleMs !== undefined) cfg.companionSecondIdleMs = Math.max(30_000, Math.round(Number(secondIdleMs) || 225_000));
      if (silenceStage === 3 && cfg.companionFirstIdleMs > 0) silenceStage = 0;
      if (snap.phase === 'listening') armCompanion(); else clearCompanion();
    },
    companionStage: () => silenceStage,
    settings: () => ({ ...cfg }),
    sentAt: () => sentAt,
  };
}
