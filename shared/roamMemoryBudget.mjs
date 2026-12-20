import { memoryTemporalLabel } from './memoryTime.mjs';

// One explicit explanation replaces per-row copies. Labels refer to provenance,
// never promote storage/derivation time to the time an event actually happened.
export const ROAM_MEMORY_TIME_LEGEND = '【记忆时间标记】时间均为UTC+8；原话=原始对话材料时间，生=记忆生成时间，存=记忆保存时间，原记=原始记录时间，记=记忆记录时间，事=事件发生时间。未列“事”的条目，其事件发生时间未知，以原文明确记载为准；原话、保存、生成和记录时间不能当作事件发生时间。';
const TIME_FIELDS = new Map([
  ['原始对话材料时间', '原话'], ['记忆生成时间', '生'], ['记忆保存时间', '存'],
  ['原始记录时间', '原记'], ['记忆记录时间', '记'], ['事件发生时间', '事'],
]);
const UNKNOWN_EVENT = '事件发生时间：未知（以原文明确记载为准）';

export function resolveRoamMemoryChars(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') continue;
    const number = Math.floor(Number(value));
    if (Number.isSafeInteger(number) && number >= 0) return number;
  }
  return 4000;
}

/** Plain existing rows with their caller-owned framing; no content rewriting. */
export function packWholeMemoryText(lines, maxChars, { prefix = '', suffix = '', separator = '\n' } = {}) {
  const limit = resolveRoamMemoryChars(maxChars);
  if (limit === 0) return '';
  const selected = [];
  for (const line of lines) {
    if (typeof line !== 'string' || !line.trim()) continue;
    const trial = `${prefix}${[...selected, line].join(separator)}${suffix}`;
    if (trial.length <= limit) selected.push(line);
  }
  return selected.length ? `${prefix}${selected.join(separator)}${suffix}` : '';
}

/** Only the generated provenance label is transformed; content is never parsed. */
export function compactRoamMemoryTime(row) {
  const original = memoryTemporalLabel(row);
  const parts = [];
  for (const part of original.split('；')) {
    if (part === UNKNOWN_EVENT) continue;
    const separator = part.indexOf('：');
    const name = TIME_FIELDS.get(part.slice(0, separator));
    if (!name) return original; // New metadata fields must remain fully visible.
    parts.push(`${name}=${part.slice(separator + 1).replaceAll(' UTC+8', '')}`);
  }
  return parts.join('；');
}

const PENDING = /下次|回头|等[你我]|等到|之后再|还没|没做完|没说完|没聊完|到时候|说好|约好|答应|记得要|提醒我|过几天|改天/;
export function toBudgetRoamMemoryCandidate(row = {}) {
  const content = String(row.content ?? '');
  const category = String(row.category ?? row.kind ?? 'fact');
  const time = compactRoamMemoryTime(row);
  return {
    content,
    line: `[${category}|i${row.importance ?? 0}${time ? `|${time}` : ''}] ${content}`,
    pending: category === '约定' || category === 'promise' || PENDING.test(content),
  };
}

const SECTION_TITLES = [
  '【悬着的话头（约好的/没说完的，想提就自然接起，别催促腔、别每次都提）】',
  '【长期记得的】', '【最近的】',
];
const contentKey = value => String(value || '').replace(/\s+/g, ' ').trim();
function dedupRows(rows) {
  const seen = new Set();
  return rows.filter(row => {
    const key = contentKey(row.content);
    if (!key || seen.has(key)) return false;
    seen.add(key); return true;
  });
}
function render(lanes, entrySpans) {
  let text = '';
  for (let lane = 0; lane < lanes.length; lane++) {
    const rows = lanes[lane];
    if (!rows.length) continue;
    text += text ? '\n\n' : `${ROAM_MEMORY_TIME_LEGEND}\n`;
    text += SECTION_TITLES[lane];
    for (const row of rows) {
      text += '\n';
      // Capture the selected object at assembly time. Never rediscover an entry
      // by parsing a heading or newline that may also occur in its raw body.
      entrySpans?.push({ start: text.length, chars: row.line.length });
      text += row.line;
    }
  }
  return text;
}

/** Same pending/core/recent priority as the old packer, now charging all final
 * labels, headings and separators against the user-selected character limit.
 * Full records stay in storage. A record that cannot fit is never sliced. */
export function packRoamMemoryBudgetReport(coreRows, recentRows, maxChars = 4000, pendingPool) {
  const limit = resolveRoamMemoryChars(maxChars);
  const all = dedupRows([...coreRows, ...recentRows]);
  const report = (text, selectedCount, reason, sourceCount = all.length, entrySpans = []) => ({ text, maxChars: limit, appliedChars: text.length, sourceCount, selectedCount, reason, entrySpans });
  if (limit === 0) return report('', 0, 'disabled');
  if (!all.length) return report('', 0, 'empty');
  const coreKeys = new Set(coreRows.map(row => contentKey(row.content)));
  const pendingRows = pendingPool?.length ? dedupRows(pendingPool) : all;
  const pending = pendingRows.filter(row => row.pending).slice(0, 6);
  const pendingKeys = new Set(pending.map(row => contentKey(row.content)));
  const core = all.filter(row => !pendingKeys.has(contentKey(row.content)) && coreKeys.has(contentKey(row.content)));
  const recent = all.filter(row => !pendingKeys.has(contentKey(row.content)) && !coreKeys.has(contentKey(row.content)));
  const sources = [pending, core, recent], picked = [[], [], []], cursor = [0, 0, 0];
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const lane of [0, 1, 2, 1, 2]) {
      const row = sources[lane][cursor[lane]];
      if (!row) continue;
      const trial = picked.map((items, i) => i === lane ? [...items, row] : items);
      if (render(trial).length <= limit) {
        picked[lane].push(row); cursor[lane] += 1; progressed = true;
      } else cursor[lane] = sources[lane].length;
    }
  }
  const selectedCount = picked.reduce((sum, rows) => sum + rows.length, 0);
  const sourceCount = sources.reduce((sum, rows) => sum + rows.length, 0);
  const entrySpans = [];
  return report(render(picked, entrySpans), selectedCount, selectedCount < sourceCount ? 'budget' : 'complete', sourceCount, entrySpans);
}

export function packRoamMemoryBudget(coreRows, recentRows, maxChars = 4000, pendingPool) {
  return packRoamMemoryBudgetReport(coreRows, recentRows, maxChars, pendingPool).text;
}
