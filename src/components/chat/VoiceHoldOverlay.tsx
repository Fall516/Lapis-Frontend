import type { Ref } from 'react';
import { X } from 'lucide-react';
import { holdClock, holdCountdown, holdReleaseLabel, holdTargets, type HoldZone } from '../../utils/voiceHold';

// 1111·按住说话浮层：只负责呈现。手势判定在 utils/voiceHold.ts，录音/发送仍在 MessageInput 的同一条链上。
// 整层 pointer-events:none——手指事件由麦克风键的 setPointerCapture 独占，浮层不抢触点。
export function VoiceHoldOverlay({ zone, recordedMs, recording, start, viewport, bars, waveRef }: {
  zone: HoldZone;
  recordedMs: number;
  recording: boolean;
  start: { x: number; y: number };
  viewport: { width: number; height: number };
  bars: number;
  waveRef?: Ref<HTMLDivElement>;
}) {
  const targets = holdTargets(start, viewport);
  const countdown = holdCountdown(recordedMs);
  return (
    <div className={`pgy-voicehold pgy-voicehold-${zone}`} aria-live="polite">
      <div className="pgy-voicehold-card">
        <div ref={waveRef} className="pgy-voicehold-wave" aria-hidden="true">
          {Array.from({ length: bars }, (_, i) => <i key={i} />)}
        </div>
        <div className="pgy-voicehold-clock">
          {countdown !== null ? `还能说 ${countdown} 秒` : recording ? holdClock(recordedMs) : '准备麦克风…'}
        </div>
      </div>
      <span className={`pgy-voicehold-target ${zone === 'cancel' ? 'is-active' : ''}`} style={{ left: targets.cancel.x, top: targets.cancel.y }}>
        <X size={22} aria-hidden="true" />
        <em>取消</em>
      </span>
      <span className={`pgy-voicehold-target ${zone === 'text' ? 'is-active' : ''}`} style={{ left: targets.text.x, top: targets.text.y }}>
        <b aria-hidden="true">文</b>
        <em>转文字</em>
      </span>
      <div className="pgy-voicehold-hint">
        <strong>{holdReleaseLabel(zone)}</strong>
        <span>上滑取消 · 横滑转文字</span>
      </div>
    </div>
  );
}
