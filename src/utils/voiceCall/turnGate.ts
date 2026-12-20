// 1106·实时语音通话 · 发送闸（主控设计审查 P1-2 / P2-F）
//
// 通话里每一轮转写都会变成一条普通用户消息（ChatWindow.handleSend → queueSend），与打字同价。
// 这里只消掉「不是用户本意」的轮次：空/纯标点、单独的填充词、外放尾音被录回来的回声。
// 不设硬上限、不限制用户说话；填充词不是禁止，只是不替用户决定（界面给「发送」按钮）。
// 特别地：handleSend('') 会走 sendSilent(pickNudge) 变成一次付费催促轮——这条路在壳层永远不可达。

export type TranscriptDecision = 'send' | 'empty' | 'filler' | 'echo';

const FILLERS = new Set(['嗯', '啊', '哦', '呃', '唔', '嗯哼', '呵', '哈', '嘿', '诶', '欸', 'uh', 'um', 'hmm', 'mm', 'ah', 'oh', 'eh', 'hm', 'mhm']);

/** 小写、去标点/空白/符号，只留汉字、字母、数字。 */
export function normalizeSpeech(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{Script=Han}\p{L}\p{N}]+/gu, '');
}

/** 相同字符连写折叠（嗯嗯嗯 → 嗯，hmmm → hm），用来识别拖长的填充词。 */
function collapseRepeats(text: string): string {
  return text.replace(/(.)\1+/gu, '$1');
}

export function isFillerOnly(text: string): boolean {
  const normalized = normalizeSpeech(text);
  if (!normalized) return false;
  if (FILLERS.has(normalized)) return true;
  const collapsed = collapseRepeats(normalized);
  if (FILLERS.has(collapsed)) return true;
  // 「嗯嗯」「啊啊啊」这类同一个填充字重复
  return collapsed.length === 1 && FILLERS.has(collapsed);
}

/** 转写与已朗读文本的字符二元组包含度（0–1）；短句退化为整句包含。 */
export function echoScore(normalizedTranscript: string, normalizedSaid: string): number {
  const a = normalizedTranscript; const b = normalizedSaid;
  if (!a || !b) return 0;
  if (a.length < 4) return b.includes(a) ? 1 : 0;
  const grams = new Set<string>();
  for (let i = 0; i < b.length - 1; i += 1) grams.add(b.slice(i, i + 2));
  let hit = 0; let total = 0;
  for (let i = 0; i < a.length - 1; i += 1) { total += 1; if (grams.has(a.slice(i, i + 2))) hit += 1; }
  return total ? hit / total : 0;
}

export const ECHO_THRESHOLD = 0.8;
export const ECHO_WINDOW = 3;

export function classifyTranscript(text: string, recentTtsTexts: ReadonlyArray<string>): TranscriptDecision {
  const normalized = normalizeSpeech(text);
  if (!normalized) return 'empty';
  if (isFillerOnly(text)) return 'filler';
  const recent = recentTtsTexts.slice(-ECHO_WINDOW);
  for (const said of recent) {
    if (echoScore(normalized, normalizeSpeech(said)) >= ECHO_THRESHOLD) return 'echo';
  }
  return 'send';
}

export type TurnOffer = { decision: TranscriptDecision | 'duplicate'; text: string };

/**
 * 发送闸：同一段录音（turnId）只能产生一次 onSend；只有 send 分支自动调用；
 * filler 留给用户点「发送」（forceSend）；连续 empty/echo/filler 计数供熔断。
 */
export function createTurnGate(options: { onSend: (text: string) => void; recentTts: () => ReadonlyArray<string> }) {
  const offered = new Map<string, { decision: TranscriptDecision; text: string; sent: boolean }>();
  let junk = 0;
  const deliver = (entry: { text: string; sent: boolean }) => {
    const text = entry.text.trim();
    if (!text || entry.sent) return false;
    entry.sent = true;
    junk = 0;
    options.onSend(text);
    return true;
  };
  return {
    offer(turnId: string, text: string): TurnOffer {
      const existing = offered.get(turnId);
      if (existing) return { decision: 'duplicate', text: existing.text };
      const decision = classifyTranscript(text, options.recentTts());
      const entry = { decision, text: String(text || '').trim(), sent: false };
      offered.set(turnId, entry);
      if (offered.size > 64) offered.delete(offered.keys().next().value as string);
      if (decision === 'send') deliver(entry);
      else junk += 1;
      return { decision, text: entry.text };
    },
    /** 用户点了「发送」：只对 filler 放行，仍然只发一次。 */
    forceSend(turnId: string): boolean {
      const entry = offered.get(turnId);
      if (!entry || entry.decision !== 'filler') return false;
      return deliver(entry);
    },
    junkStreak: () => junk,
    resetJunk() { junk = 0; },
  };
}
