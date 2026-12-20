// 角色发言「微信化」拆泡 —— 纯显示层的拆分函数（不碰存储：一条消息在库里仍是一条）。
// 目标：像真人用微信，一次回复拆成几条短消息连发，而不是一大段挤在一个气泡里。
// 规则（比旧版更积极，因为模型经常一整段不打空行）：
//   ① 先按换行拆行——空行(\n\n)和单个换行(\n)都算边界，每行先当一个气泡候选；
//   ② 代码块(``` 围栏)内的换行不算边界，整块代码永远是一个气泡、也不做句子级再拆；
//   ③ 单行仍然偏长(> PARA_LONG 字)且内部有句号级分界(。！？!?，引号「」“”（）内的不算)，
//      再按句子边界拆：目标每泡 ~CHUNK_TARGET 字、把很短的相邻句(<CHUNK_MIN)并回上一泡，不产生碎泡；
//   ④ 全程过滤纯空白行——协议剥离(stripDisplayProtocols)后留下的空行不会产生空气泡。
// 流式期用 splitBubblesStreaming：已经打完的行正常全拆、逐条固化成泡；
// 最后一行是正在长的尾巴，保持一个气泡继续长(不做句子级再拆，避免边流边重排抖动)。

const PARA_LONG = 46;    // 单行超过这个长度才考虑句子级再拆(旧版120太保守，一段长话拆不开)
const CHUNK_TARGET = 38; // 句子级再拆时，每泡的目标长度(≈微信一两句)
const CHUNK_MIN = 14;    // 不产生比这更短的碎泡；更短的相邻句并回上一泡

const OPEN_Q = '「『（(“‘';
const CLOSE_Q = '」』）)”’';
const SENT_END = '。！？!?';

export type RoleBubbleMode = 'short' | 'long';

/**
 * A complete parenthesized line in an assistant reply is stage direction, not
 * something the character said. Keep this deliberately presentation-only:
 * storage/history retain the original text, while MessageBubble can render it
 * as a quiet notebook caption instead of a speech bubble.
 *
 * Both Chinese and ASCII parentheses are accepted because models freely mix
 * them. Inline asides (for example `今天（真的）很冷`) are not matched.
 */
export function unwrapStageDirection(text: string): string | null {
  const value = String(text || '').trim();
  if (!value || value.startsWith('```')) return null;
  const chinese = /^（([^（）\r\n]{1,240})）$/u.exec(value);
  if (chinese) return chinese[1].trim() || null;
  const ascii = /^\(([^()\r\n]{1,240})\)$/u.exec(value);
  if (ascii) return ascii[1].trim() || null;
  return null;
}

// 按换行拆成一行一段(空行和单换行都算边界)，``` 围栏内不算边界。返回每段文本 + 是否代码段。
function splitLines(text: string): { text: string; isCode: boolean }[] {
  const lines = text.split('\n');
  const paras: { text: string; isCode: boolean }[] = [];
  let codeBuf: string[] = [];
  let inFence = false;
  const flushCode = () => {
    if (codeBuf.length) { paras.push({ text: codeBuf.join('\n'), isCode: true }); codeBuf = []; }
  };
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      // 进入围栏：先收掉之前攒的代码块(理论上不会有)；退出围栏：把整块代码作为一个气泡。
      if (inFence) { codeBuf.push(line); flushCode(); inFence = false; }
      else { flushCode(); inFence = true; codeBuf.push(line); }
      continue;
    }
    if (inFence) { codeBuf.push(line); continue; }
    if (line.trim() === '') continue;        // 空行/纯空白行：只当边界，不产生气泡
    paras.push({ text: line, isCode: false }); // 每一行独立成段(单换行也拆)
  }
  flushCode(); // 围栏没闭合(流式期常见)也把已收到的代码吐出来
  return paras;
}

// 句子切分：只认引号/括号外的 。！？!?，并把紧跟的收尾标点(”」』…等)吸进当前句。
function splitSentences(p: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (OPEN_Q.includes(ch)) depth++;
    else if (CLOSE_Q.includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && SENT_END.includes(ch)) {
      let j = i;
      while (j + 1 < p.length && (SENT_END + '”」』’…').includes(p[j + 1])) j++;
      out.push(p.slice(start, j + 1));
      start = j + 1;
      i = j;
    }
  }
  if (start < p.length) out.push(p.slice(start));
  return out;
}

// 把句子温和合并成泡：攒到 ~CHUNK_TARGET 就断，很短的小尾巴并回上一泡。
function mergeGently(sents: string[]): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const s of sents) {
    if (cur && cur.length >= CHUNK_MIN && cur.length + s.length > CHUNK_TARGET) { chunks.push(cur); cur = s; }
    else cur += s;
  }
  if (cur) {
    if (cur.trim().length < CHUNK_MIN && chunks.length) chunks[chunks.length - 1] += cur;
    else chunks.push(cur);
  }
  return chunks;
}

function splitLongLine(p: string): string[] {
  if (p.trim().length <= PARA_LONG) return [p];
  const sents = splitSentences(p);
  if (sents.length <= 1) return [p]; // 没有句号级分界：整行一个泡，绝不硬切一句话
  return mergeGently(sents);
}

/** 完整消息的拆泡（非流式/已定型消息用）。返回的每段都非空白。 */
export function splitBubbles(text: string): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const p of splitLines(text.replace(/\r\n/g, '\n'))) {
    if (p.isCode) { if (p.text.trim()) out.push(p.text); continue; }
    for (const c of splitLongLine(p.text)) if (c.trim()) out.push(c);
  }
  return out;
}

/** 流式期的拆泡：已打完的行正常全拆；最后一行是正在长的尾巴→保持整行继续长。 */
export function splitBubblesStreaming(text: string): string[] {
  if (!text) return [];
  const paras = splitLines(text.replace(/\r\n/g, '\n'));
  if (paras.length === 0) return [];
  const out: string[] = [];
  for (let i = 0; i < paras.length - 1; i++) {
    const p = paras[i];
    if (p.isCode) { if (p.text.trim()) out.push(p.text); continue; }
    for (const c of splitLongLine(p.text)) if (c.trim()) out.push(c);
  }
  const tail = paras[paras.length - 1];
  if (tail.text.trim()) out.push(tail.text); // 尾行不做句子级再拆，等消息定型后再统一拆
  return out;
}

/**
 * 按角色自己的显示偏好决定本轮回复是一只长气泡还是微信式多只短气泡。
 * 仍然只影响显示层：消息正文、引用、记忆与导出都继续保存为原来的一条消息。
 */
export function splitRoleBubbles(text: string, mode: RoleBubbleMode = 'short', streaming = false): string[] {
  if (!text) return [];
  if (mode === 'long') {
    const whole = text.replace(/\r\n/g, '\n').trim();
    return whole ? [whole] : [];
  }
  return streaming ? splitBubblesStreaming(text) : splitBubbles(text);
}
