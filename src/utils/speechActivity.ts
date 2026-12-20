// Monitor real microphone energy from the first frame. Initial speech must not
// become the noise floor, otherwise a user speaking immediately never finishes.
// 1106·通话：可选 onHeardSpeech 在「真的听到人声」（同一自适应阈值、同样 320ms 起算）那一刻回调一次；
// 输入框原调用不传，判定与返回值逐字不变。
export function createSpeechActivityMonitor(startedAt: number, onHeardSpeech?: () => void) {
  let noiseFloor = 0.0012;
  let voicedMs = 0;
  let lastAt = startedAt;
  let lastVoiceAt = startedAt;
  let heardSpeech = false;
  return (energy: number, now: number): 'listening' | 'pause' | 'silent' => {
    const dt = Math.max(0, Math.min(100, now - lastAt));
    lastAt = now;
    const threshold = Math.max(0.003, Math.min(0.012, noiseFloor * 2.5));
    if (energy >= threshold) {
      voicedMs += dt;
      lastVoiceAt = now;
      if (voicedMs >= 320) { if (!heardSpeech) onHeardSpeech?.(); heardSpeech = true; }
    } else {
      noiseFloor = Math.min(0.0048, noiseFloor * 0.95 + energy * 0.05);
      if (!heardSpeech && now - lastVoiceAt > 200) voicedMs = 0;
    }
    if (heardSpeech && now - lastVoiceAt >= 1500) return 'pause';
    if (!heardSpeech && now - startedAt >= 8000 && now - lastVoiceAt >= 320) return 'silent';
    return 'listening';
  };
}

export function createDictationDraftMerger(initialDraft: string) {
  let previousDraft = initialDraft;
  let previousSpoken = '';
  let inserted = '';
  let protectedPrefix = '';
  return (current: string, spoken: string): string => {
    let base: string;
    if (current === previousDraft) {
      base = inserted ? current.slice(0, -inserted.length) : current;
    } else {
      // Manual edits belong to the user; never remove their characters on later results.
      base = current;
      protectedPrefix = previousSpoken;
    }
    if (!spoken.startsWith(protectedPrefix)) protectedPrefix = spoken;
    const suffix = spoken.slice(protectedPrefix.length).trim();
    inserted = suffix ? `${base && !/\s$/.test(base) ? ' ' : ''}${suffix}` : '';
    previousDraft = base + inserted;
    previousSpoken = spoken;
    return previousDraft;
  };
}
