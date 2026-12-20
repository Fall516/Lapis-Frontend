/**
 * Shared parser for the role-authored memory envelope.
 *
 * The normal form is `[记住:内容]` (with the existing aliases `记下来` and
 * `记下`).  Providers occasionally emit the same explicit envelope with a
 * `记住了` label, a line break instead of a colon, or a nested parenthetical
 * aside.  A regular expression cannot tell the outer `]` from that aside's
 * `)`; this small balanced-delimiter scanner can, while still requiring an
 * explicit memory marker and a closed boundary.
 *
 * A missing opening bracket is accepted only with an explicit label/colon
 * and closing square bracket. Ordinary dialogue such as a “记住了” line must
 * never become a memory marker, even when more dialogue follows it.
 */

export type MemoryProtocolConfidence = 'explicit' | 'orphan';

export interface MemoryProtocolBlock {
  label: string;
  content: string;
  raw: string;
  confidence: MemoryProtocolConfidence;
  start: number;
  end: number;
}

const OPEN_TO_CLOSE: Record<string, string> = {
  '[': ']',
  '【': '】',
  '(': ')',
  '（': '）',
};
const CLOSE_TO_OPEN: Record<string, string> = Object.fromEntries(
  Object.entries(OPEN_TO_CLOSE).map(([open, close]) => [close, open]),
);
const MEMORY_LABEL = /^(记下来|记住|记下)(了)?/u;

/** Shared outer-boundary scanner for display and protocol settlement. */
function protocolEnd(source: string, start: number, bodyAt: number, allowMixedOuter = false): number {
  const stack = [source[start]];
  for (let at = bodyAt; at < source.length; at += 1) {
    const ch = source[at];
    if (OPEN_TO_CLOSE[ch]) stack.push(ch);
    else if (CLOSE_TO_OPEN[ch]) {
      if (stack.length === 1 && allowMixedOuter) return at; // legacy mixed-width outer closers
      if (stack[stack.length - 1] === CLOSE_TO_OPEN[ch]) {
        stack.pop();
        if (!stack.length) return at;
      }
    }
  }
  return -1;
}

/**
 * RegExp-compatible matcher: exec/replace/test share the same balanced payload.
 * Do not reconstruct it from .source: that is only the opening-marker pattern.
 */
export function createProtocolRegExp(labelSource: string, allowEmpty = false, hideIncomplete = false): RegExp {
  const separator = allowEmpty ? '(?:\\s*[:：=]\\s*|\\s*)' : '(?:\\s*[:：=]\\s*|\\s+)';
  const re = new RegExp(`[\\[【(（]\\s*(?:${labelSource})${separator}`, 'g');
  re.exec = function (source: string): RegExpExecArray | null {
    const marker = RegExp.prototype.exec.call(this, source);
    if (!marker) return null;
    const bodyAt = this.lastIndex;
    const closeAt = protocolEnd(source, marker.index, bodyAt, true);
    if (closeAt < 0 && !hideIncomplete) { this.lastIndex = 0; return null; }
    const content = source.slice(bodyAt, closeAt < 0 ? source.length : closeAt);
    let end = closeAt < 0 ? source.length : closeAt + 1;
    if (closeAt >= 0) {
      const extra = /^(?:\s*[\]】)）])+/.exec(source.slice(end));
      if (extra) end += extra[0].length;
    }
    this.lastIndex = end;
    if (!content && !allowEmpty && closeAt >= 0) return this.exec(source);
    const match: [string, string] = [source.slice(marker.index, end), content];
    return Object.assign(match, { index: marker.index, input: source });
  };
  return re;
}

function skipWhitespace(source: string, start: number): number {
  let at = start;
  while (at < source.length && /\s/u.test(source[at])) at += 1;
  return at;
}

function parseExplicitAt(source: string, start: number): MemoryProtocolBlock | null {
  const open = source[start];
  if (!OPEN_TO_CLOSE[open]) return null;

  let at = skipWhitespace(source, start + 1);
  const labelMatch = MEMORY_LABEL.exec(source.slice(at));
  if (!labelMatch) return null;
  const baseLabel = labelMatch[1];
  const hasLe = !!labelMatch[2];
  at += labelMatch[0].length;

  // A label must be followed by the protocol separator.  For the known
  // malformed alias `记住了` a line break/space is a valid separator too.
  const separatorStart = at;
  if (source[at] === ':' || source[at] === '：' || source[at] === '=') {
    at = skipWhitespace(source, at + 1);
  } else if (/\s/u.test(source[at] || '')) {
    at = skipWhitespace(source, at);
  } else {
    return null;
  }
  if (at <= separatorStart && !hasLe) return null;

  const cursor = protocolEnd(source, start, at);
  if (cursor < 0) return null;
  const content = source.slice(at, cursor).trim();
  if (content.length < 3) return null;
  // Match the existing protocol contract: providers sometimes append one
  // or more redundant closing brackets (`]]`, `】 】`). Consume that run as
  // part of the envelope so a stray closer cannot become visible prose.
  let end = cursor + 1;
  while (end < source.length) {
    let probe = end;
    while (probe < source.length && /\s/u.test(source[probe])) probe += 1;
    if (!CLOSE_TO_OPEN[source[probe]]) break;
    end = probe + 1;
  }
  return {
    label: baseLabel,
    content,
    raw: source.slice(start, end),
    confidence: 'explicit',
    start,
    end,
  };
}

function parseOrphan(source: string): MemoryProtocolBlock | null {
  // This deliberately only accepts a marker at the beginning of the entire
  // response.  A normal role sentence followed by a bracket is never folded
  // into memory by this compatibility path.
  const match = /^\s*(记下来|记住|记下)(?:了)?[ \t]*[:：=][ \t]*([\s\S]{3,})[\]】]\s*$/u.exec(source);
  if (!match) return null;
  const marker = match[1];
  const content = match[2].trim();
  if (content.length < 3 || !content.includes('\n')) return null;
  const start = source.search(/\S/u);
  const end = source.length;
  return {
    label: marker.startsWith('记下') ? '记下' : '记住',
    content,
    raw: source.slice(start < 0 ? 0 : start, end),
    confidence: 'orphan',
    start: start < 0 ? 0 : start,
    end,
  };
}

function parseOrphanAfter(source: string, start: number): MemoryProtocolBlock | null {
  const at = skipWhitespace(source, start);
  const tail = source.slice(at);
  const block = parseOrphan(tail);
  if (!block) return null;
  return { ...block, start: at + block.start, end: at + block.end, raw: source.slice(at + block.start, at + block.end) };
}

/** Return every complete, explicitly marked memory block in source order. */
export function extractMemoryProtocolBlocks(value: unknown): MemoryProtocolBlock[] {
  const source = String(value || '');
  if (!source) return [];
  const blocks: MemoryProtocolBlock[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const open = source[cursor];
    if (OPEN_TO_CLOSE[open]) {
      const block = parseExplicitAt(source, cursor);
      if (block) {
        blocks.push(block);
        cursor = block.end;
        continue;
      }
    }
    // If a response already contains one explicit memory envelope, a later
    // provider-emitted orphan envelope is safe to recognize at a line
    // boundary.  Without that prior explicit signal we keep the orphan rule
    // anchored to the whole response, so normal prose is never inferred.
    if (blocks.length && (cursor === 0 || /\s/u.test(source[cursor - 1]))) {
      const orphan = parseOrphanAfter(source, cursor);
      if (orphan) {
        blocks.push(orphan);
        cursor = orphan.end;
        continue;
      }
    }
    cursor += 1;
  }
  if (blocks.length) return blocks;
  const orphan = parseOrphan(source);
  return orphan ? [orphan] : [];
}

/** Remove complete memory envelopes without changing any other text. */
function removeMemoryProtocolBlocks(source: string, blocks: MemoryProtocolBlock[]): string {
  let out = source;
  for (const block of blocks.slice().sort((a, b) => b.start - a.start)) {
    out = out.slice(0, block.start) + out.slice(block.end);
  }
  return out.replace(/\n{3,}/g, '\n\n');
}

export function stripMemoryProtocolBlocks(value: unknown): string {
  const source = String(value || '');
  const blocks = extractMemoryProtocolBlocks(source);
  if (!blocks.length) return source;
  return removeMemoryProtocolBlocks(source, blocks).trim();
}

/**
 * Display-only variant.  While a provider is still streaming, a complete
 * closing bracket has not arrived yet; hide the explicit marker and its tail
 * until settlement, just like the existing known-protocol trailing guard.
 */
export function stripMemoryProtocolDisplay(value: unknown): string {
  const source = String(value || '');
  if (!source) return source;
  const blocks = extractMemoryProtocolBlocks(source);
  let out = blocks.length ? removeMemoryProtocolBlocks(source, blocks) : source;
  // Explicit opening marker with an unfinished body at the end.
  out = out.replace(createProtocolRegExp('(?:记下来|记住|记下)(?:了)?', false, true), '');
  // Do not hide an unmarked “记住了” reply while waiting for more text.
  return out.replace(/\n{3,}/g, '\n\n');
}
