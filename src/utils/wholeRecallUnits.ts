// 召回材料只按完整单元取舍：一条记忆、一行原文、一句话要么整段送达，要么整段不送。
// 不在单元中间截断——关键事实常在后半段（问“A 是什么”却只送出 A 的背景）。

export interface WholeRecallUnit { text: string; joinBefore: string; line: number }

const SENTENCE_RE = /[^。！？!?；;]*(?:[。！？!?；;]+[”’」』）)\]】]*|$)/gu;

function structuredOriginal(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false;
  try {
    const value: unknown = JSON.parse(trimmed);
    return value !== null && typeof value === 'object';
  } catch { return false; }
}

/** 先按行，再把超出预算的长行按句切成单元；拼回后与原文逐字相同。 */
export function splitWholeRecallUnits(content: string, maxChars: number): WholeRecallUnit[] {
  // Structured originals carry source identity and text in the same object.
  // Punctuation inside a JSON string never creates a standalone source unit.
  // A whole JSON document (including pretty-printed originals) stays atomic;
  // NDJSON is handled row by row below.
  if (structuredOriginal(String(content || ''))) return [{ text: String(content), line: 0, joinBefore: '\n' }];
  const units: WholeRecallUnit[] = [];
  String(content || '').split('\n').forEach((lineText, line) => {
    const sentences = lineText.length > maxChars && !structuredOriginal(lineText)
      ? [...lineText.matchAll(SENTENCE_RE)].map((m) => m[0]).filter(Boolean)
      : [lineText];
    sentences.forEach((text, index) => {
      if (!text.trim()) return;
      units.push({ text, line, joinBefore: index === 0 ? '\n' : '' });
    });
  });
  return units;
}

function unitScore(text: string, terms: string[]): number {
  const hay = text.normalize('NFKC').toLowerCase();
  return terms.reduce((sum, term) => sum + (hay.includes(term) ? term.length : 0), 0);
}

/**
 * 预算内取完整单元：放得下就整段；否则命中词最多的单元必定整段保留（即使单独超出预算），
 * 再依次整段补入开头单元（来源/日期标签所在）、其余命中单元、离首要命中最近的单元，放不下就整段跳过。
 * 找不到字面命中（语义/别名召回）时无法定位答案，整段交付，绝不盲目截头。
 * `noHit: 'lead'` 只给没有查询词的原话回读：从开头取完整单元直到预算，至少一个单元。
 */
export function wholeRecallExcerpt(
  content: string,
  terms: string[],
  maxChars: number,
  opts?: { noHit?: 'whole' | 'lead' },
): string {
  const value = String(content || '').trim();
  const cap = Math.max(24, Math.floor(Number(maxChars) || 0));
  if (value.length <= cap) return value;
  const cleanTerms = [...new Set(terms.map((t) => String(t || '').normalize('NFKC').toLowerCase().trim())
    .filter((t) => t.length >= 2))];
  const units = splitWholeRecallUnits(value, cap);
  if (units.length <= 1) return value;
  const scores = units.map((unit) => unitScore(unit.text, cleanTerms));
  const ranked = scores.map((score, index) => ({ score, index })).filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  if (!ranked.length && opts?.noHit !== 'lead') return value;
  const anchor = ranked.length ? ranked[0].index : 0;
  const keep = new Set<number>([anchor]);
  let used = units[anchor].text.length;
  const tryAdd = (index: number) => {
    if (keep.has(index) || index < 0 || index >= units.length) return;
    const cost = units[index].text.length + 1;
    if (used + cost > cap) return;
    keep.add(index);
    used += cost;
  };
  tryAdd(0);
  for (const row of ranked.slice(1)) tryAdd(row.index);
  for (let d = 1; d < units.length; d++) { tryAdd(anchor - d); tryAdd(anchor + d); }
  let out = '';
  let previous = -1;
  for (let index = 0; index < units.length; index++) {
    if (!keep.has(index)) continue;
    const unit = units[index];
    if (previous < 0) out = index > 0 ? `…${unit.text.trimStart()}` : unit.text;
    else if (index === previous + 1) out += `${unit.joinBefore}${unit.text}`;
    else out += `${unit.line === units[previous].line ? '' : '\n'}…${unit.text.trimStart()}`;
    previous = index;
  }
  return previous < units.length - 1 ? `${out.trimEnd()}…` : out;
}

/**
 * 有总预算时整行取舍：按给定排名逐行装入，放不下的整行跳过；排名第一的一行必定保留。
 * 返回值保持原排名顺序，调用方自行决定展示顺序。
 */
export function packWholeRecallLines(lines: string[], maxChars: number, reserved = 0): string[] {
  const picked: string[] = [];
  let used = Math.max(0, reserved);
  for (const line of lines) {
    if (!line) continue;
    const cost = line.length + (picked.length ? 1 : 0);
    if (picked.length && used + cost > maxChars) continue;
    picked.push(line);
    used += cost;
  }
  return picked;
}
