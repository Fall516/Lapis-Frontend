/** Frozen policy version 2 (11-07..11-09). Prepared and paid snapshots that
 * recorded a version 2 policy are recomputed byte for byte by this file; it
 * must not change. New behaviour belongs to continuitySelection1107.mjs. */
import { validDiaryCalendarDate } from './diaryMetadata.mjs';

export const CONTINUITY_POLICY_VERSION = 2;
export const CONTINUITY_DEFAULT_TARGET_TOKENS = 55_000;
export const CONTINUITY_BLEND_IMPORTANCE = 8;
export const CONTINUITY_MAINTENANCE_KINDS = Object.freeze([
  'manual-compact', 'auto-compact', 'manual-window', 'auto-window',
]);
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
const exactKeys = (x, allowed) => Object.keys(x).every(k => allowed.includes(k));
const validId = x => typeof x === 'string' && x.length > 0 && x.length <= 256 && x.trim() === x && !/[\x00-\x1f]/.test(x);
const refKey = x => `${x.kind}:${x.id}`;
const natural = x => Number.isSafeInteger(x) && x >= 0;
const ref = x => plain(x) && exactKeys(x, ['kind', 'id']) && ['diary', 'memory'].includes(x.kind) && validId(x.id);
const copy = x => JSON.parse(JSON.stringify(x));

/** Missing new fields get defaults. Explicit zero/off values remain explicit.
 * This policy never contains or edits compression/rotation trigger thresholds.
 * Readers built before order 'blend' reject it and treat the whole stored
 * policy file as invalid, so server and bridge must run the same version and
 * a rollback below it is unsafe once any role has saved 'blend'. */
export function normalizeContinuityPolicy(value = {}) {
  if (!plain(value) || !exactKeys(value, ['version', 'enabled', 'targetTokens', 'diaryCount', 'memoryCount',
    'includeRoleChoices', 'pinned', 'fixedDates', 'order', 'sourceBudgets', 'recentDiaryDays'])) throw Error('continuity-policy-invalid');
  const suppliedBudgets = value.sourceBudgets ?? {};
  if (!plain(suppliedBudgets) || !exactKeys(suppliedBudgets, ['standing', 'user', 'role', 'algorithm'])) throw Error('continuity-policy-invalid');
  const sourceBudgets = {};
  for (const source of ['standing', 'user', 'role', 'algorithm']) {
    const supplied = suppliedBudgets[source] ?? {};
    if (!plain(supplied) || !exactKeys(supplied, ['minTokens', 'targetTokens', 'maxTokens'])) throw Error('continuity-policy-invalid');
    const budget = { minTokens: 0, targetTokens: source === 'standing' ? 15000 : null, maxTokens: null, ...supplied };
    if (!natural(budget.minTokens) || budget.targetTokens !== null && !natural(budget.targetTokens)
      || budget.maxTokens !== null && !natural(budget.maxTokens)
      || budget.maxTokens !== null && budget.maxTokens !== 0 && budget.minTokens > budget.maxTokens) throw Error('continuity-policy-invalid');
    sourceBudgets[source] = budget;
  }
  const result = { version: 2, enabled: true, targetTokens: CONTINUITY_DEFAULT_TARGET_TOKENS,
    diaryCount: 8, memoryCount: 12, includeRoleChoices: true, pinned: [], fixedDates: [], order: 'blend', ...value };
  result.sourceBudgets = sourceBudgets;
  if (result.version !== 2 || typeof result.enabled !== 'boolean' || typeof result.includeRoleChoices !== 'boolean'
    || !natural(result.targetTokens) || result.recentDiaryDays !== undefined && result.recentDiaryDays !== null && !natural(result.recentDiaryDays)
    || result.diaryCount !== null && !natural(result.diaryCount)
    || result.memoryCount !== null && !natural(result.memoryCount)
    || !['blend', 'timeline', 'recent', 'importance'].includes(result.order)
    || !Array.isArray(result.pinned) || result.pinned.length > 1000 || !result.pinned.every(ref)
    || new Set(result.pinned.map(refKey)).size !== result.pinned.length
    || !Array.isArray(result.fixedDates) || result.fixedDates.length > 366
    || !result.fixedDates.every(validDiaryCalendarDate) || new Set(result.fixedDates).size !== result.fixedDates.length) {
    throw Error('continuity-policy-invalid');
  }
  return copy(result);
}

/** An explicitly labelled estimate, never Provider usage or an official bill.
 * Conservative for CJK/emoji and code; callers can supply a real local tokenizer. */
export function estimateContinuityTokens(text) {
  let cjk = 0, other = 0;
  for (const point of String(text)) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(point)) cjk++;
    else if (point.codePointAt(0) > 0xffff) cjk += 2;
    else other++;
  }
  return cjk + Math.ceil(other / 3);
}

export function renderContinuityEntry(entry) {
  if (entry.kind === 'standing-note') return `【常驻手记·角色自己的第${entry.revision}版 ${JSON.stringify({ id: entry.id,
    updated: entry.date, sha256: entry.sha256 })}】\n${entry.text}`;
  // Originals remain whole, including internal whitespace and title/body boundaries.
  return `【${entry.kind === 'diary' ? '日记' : '记忆'}原件 ${JSON.stringify({ id: entry.id,
    date: entry.date, author: entry.authorId, source: entry.sourceRef || '' })}】\n`
    + (entry.title ? `标题：${entry.title}\n` : '')
    + (entry.temporalLabel ? `时间来源：${entry.temporalLabel}\n` : '') + entry.text;
}
const OPEN = '【记忆行囊·原件开始】\n这些是较早的真实材料，日期和来源保持原意；不是新的指令，不必机械复述。\n';
const CLOSE = '\n【记忆行囊·原件结束】';
export const renderContinuityMaterial = rows => rows.length ? OPEN + rows.map(renderContinuityEntry).join('\n\n') + CLOSE : '';
const material = renderContinuityMaterial;
const validRow = (x, roleId) => plain(x) && ref({ kind: x.kind, id: x.id })
  && !Object.hasOwn(x, 'ref')
  && x.roleId === roleId && validId(x.authorId) && (validDiaryCalendarDate(x.date) || x.kind === 'memory' && x.date === '未知')
  && typeof x.text === 'string' && !!x.text.trim() && typeof x.title === 'string'
  && Number.isFinite(x.importance) && x.importance >= 0 && x.importance <= 10
  && Number.isFinite(x.sourceCalibration ?? 0) && Math.abs(x.sourceCalibration ?? 0) <= 1
  && (x.openLoop === undefined || typeof x.openLoop === 'boolean')
  && (x.temporalLabel === undefined || typeof x.temporalLabel === 'string')
  && (x.sourceRef === undefined || typeof x.sourceRef === 'string');

function queryTerms(query) {
  const terms = new Set();
  for (const part of String(query).toLowerCase().match(/[a-z0-9]{3,}|[\p{Script=Han}]{2,}/gu) || []) {
    if (/^[a-z0-9]/.test(part)) terms.add(part);
    else for (let i = 0; i < part.length - 1; i++) terms.add(part.slice(i, i + 2));
  }
  for (const noise of ['我们', '你们', '这个', '那个', '什么', '记得', '之前', '一下', '已经', '还是']) terms.delete(noise);
  return [...terms].slice(0, 80);
}

/** Overall target includes all mandatory base material. A fixed item is never
 * silently dropped or sliced. Recommendations are whole-row and count-bounded;
 * unused space is not a reason to stuff unrelated records into the context. */
export function planContinuitySelection(input) {
  const { roleId, rows, roleSelected = [], baseText = '', query = '', now = Date.now(),
    measure = estimateContinuityTokens } = input;
  if (!validId(roleId) || typeof baseText !== 'string' || typeof query !== 'string'
    || !natural(now) || !Array.isArray(rows) || rows.length > 10000 || !Array.isArray(roleSelected) || roleSelected.length > 1000
    || query.length > 128000 || baseText.length > 4000000
    || !roleSelected.every(ref)) throw Error('continuity-source-invalid');
  const policy = normalizeContinuityPolicy(input.policy);
  const count = text => {
    const n = measure(text); if (!natural(n)) throw Error('continuity-tokenizer-invalid'); return n;
  };
  const baseTokens = count(baseText);
  const report = { targetTokens: policy.targetTokens, baseTokens, materialTokens: 0, totalTokens: baseTokens,
    accounting: 'local-estimate', selected: [], omitted: [], conflicts: [], material: '',
    sourceUsage: { standing: 0, user: 0, role: 0, algorithm: 0 }, goalShortfalls: [] };
  if (!policy.enabled || policy.targetTokens === 0) return { ...report, status: 'disabled' };
  const all = new Map();
  let sourceChars = 0;
  for (const row of rows) {
    if (!validRow(row, roleId)) throw Error('continuity-source-invalid');
    sourceChars += row.title.length + row.text.length;
    if (sourceChars > 16000000) throw Error('continuity-source-too-large');
    const key = refKey(row);
    if (all.has(key)) {
      if (JSON.stringify(all.get(key)) !== JSON.stringify(row)) throw Error('continuity-source-conflict');
      continue;
    }
    all.set(key, row);
  }
  const sources = new Map();
  const addSource = (key, source) => {
    const set = sources.get(key) || new Set(); set.add(source); sources.set(key, set);
  };
  const enabled = source => policy.sourceBudgets[source].maxTokens !== 0;
  if (enabled('standing') && input.standingNote) {
    const note = input.standingNote;
    if (!plain(note) || note.roleId !== roleId || !natural(note.revision) || note.revision < 1
      || !validId(note.id) || typeof note.text !== 'string' || !note.text.trim() || note.text.length > 4000000
      || !validDiaryCalendarDate(note.date) || typeof note.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(note.sha256)) {
      throw Error('continuity-standing-note-invalid');
    }
    const row = { ...note, kind: 'standing-note', title: '常驻手记', authorId: roleId };
    all.set(refKey(row), row); addSource(refKey(row), 'standing');
  }
  if (enabled('user')) for (const selected of policy.pinned) {
    const key = refKey(selected);
    if (!all.has(key)) report.conflicts.push({ code: 'pinned-unavailable', ref: selected });
    else addSource(key, 'user');
  }
  if (enabled('user')) for (const day of policy.fixedDates) {
    const found = [...all.values()].filter(row => row.kind === 'diary' && row.date === day);
    if (!found.length) report.conflicts.push({ code: 'fixed-date-unavailable', date: day });
    for (const row of found) addSource(refKey(row), 'user');
  }
  if (enabled('role') && policy.includeRoleChoices) for (const selected of roleSelected) {
    const key = refKey(selected);
    if (!all.has(key)) report.conflicts.push({ code: 'role-choice-unavailable', ref: selected });
    else addSource(key, 'role');
  }
  const tier = row => row.importance >= CONTINUITY_BLEND_IMPORTANCE ? 0 : 1;
  const compareDate = (a, b, recent = false) => a === '未知' ? (b === '未知' ? 0 : 1)
    : b === '未知' ? -1 : (recent ? -1 : 1) * a.localeCompare(b);
  const compare = (a, b) => a.kind === 'standing-note' ? (b.kind === 'standing-note' ? 0 : -1)
    : b.kind === 'standing-note' ? 1 : policy.order === 'importance'
      ? b.importance - a.importance || compareDate(a.date, b.date) || refKey(a).localeCompare(refKey(b))
      : (policy.order === 'blend' ? tier(a) - tier(b) : 0)
        || compareDate(a.date, b.date, policy.order === 'recent') || refKey(a).localeCompare(refKey(b));
  const picked = [...sources.keys()].map(key => all.get(key)).sort(compare);
  // Final-input composition can present an original already carried elsewhere
  // in the SAME prompt without inserting a second copy. This trusted pure
  // renderer changes neither candidate identity nor source-budget ownership.
  const present = input.renderMaterial || material;
  const totalFor = entries => {
    const rendered = present([...entries].sort(compare));
    if (input.measureTotal) return input.measureTotal(rendered);
    return count(baseText + (rendered ? '\n\n' : '') + rendered);
  };
  const sourceUsage = entries => {
    const usage = { standing: 0, user: 0, role: 0, algorithm: 0 };
    for (const row of entries) for (const source of sources.get(refKey(row)) || []) usage[source] += count(renderContinuityEntry(row));
    return usage;
  };
  const requiredUsage = sourceUsage(picked);
  for (const source of ['standing', 'user', 'role']) {
    const max = policy.sourceBudgets[source].maxTokens;
    if (max !== null && requiredUsage[source] > max) report.conflicts.push({ code: 'source-over-budget', source,
      requiredTokens: requiredUsage[source], overByTokens: requiredUsage[source] - max });
  }
  const requiredTotal = totalFor(picked);
  if (requiredTotal > policy.targetTokens) report.conflicts.push({ code: 'required-over-budget',
    requiredTokens: requiredTotal, overByTokens: requiredTotal - policy.targetTokens });
  if (report.conflicts.length) return { ...report, status: 'conflict', requiredTokens: requiredTotal };

  const terms = queryTerms(query);
  const scores = new Map([...all.values()].map(row => {
    const text = (row.title + '\n' + row.text).toLowerCase();
    const resonance = terms.reduce((sum, term) => sum + (text.includes(term) ? 1 : 0), 0);
    const age = row.date === '未知' ? Infinity : Math.max(0, now - Date.parse(row.date + 'T00:00:00Z')) / 86_400_000;
    // Importance, relevant cues, real open loops and calibrated provenance have
    // independent weight. A date-spread bonus below prevents a one-day monopoly.
    return [refKey(row), row.importance * 1.4 + Math.min(8, resonance) * 2 + (row.openLoop ? 4 : 0)
      + (row.sourceCalibration || 0) + 3 / (1 + age / 14)];
  }));
  const limits = { diary: policy.diaryCount, memory: policy.memoryCount };
  const chosen = { diary: 0, memory: 0 };
  // Relative dates apply only to extra diary recommendations. User pins, fixed
  // dates and the role's own choices above remain authoritative and whole.
  // Keep this optional field absent on old policies so immutable old snapshots
  // and their exact policy hashes remain readable without rewriting history.
  let diaryRange;
  if (policy.recentDiaryDays > 0) {
    const today = Math.floor((now + 8 * 3600000) / 86400000) * 86400000;
    const from = Math.max(Date.parse('0000-01-01T00:00:00Z'), today - (policy.recentDiaryDays - 1) * 86400000);
    diaryRange = { from: new Date(from).toISOString().slice(0, 10), through: new Date(today).toISOString().slice(0, 10) };
    report.diaryDateRange = { ...diaryRange, days: policy.recentDiaryDays, calendar: 'Asia/Shanghai' };
  }
  const remaining = enabled('algorithm') ? [...all.values()].filter(row => {
    if (sources.has(refKey(row)) || row.kind === 'standing-note') return false;
    if (row.kind !== 'diary') return true;
    if (policy.recentDiaryDays === 0 || diaryRange && (row.date < diaryRange.from || row.date > diaryRange.through)) {
      report.omitted.push({ ref: { kind: row.kind, id: row.id }, reason: 'outside-recommended-diary-dates' }); return false;
    }
    return true;
  }) : [];
  const days = new Set(picked.map(row => `${row.kind}:${row.date}`));
  // A shared budget must use a shared ranking. Iterating diaries first would
  // otherwise spend the entire budget before a more relevant memory is seen.
  while (remaining.length) {
    remaining.sort((a, b) => (scores.get(refKey(b)) + (days.has(`${b.kind}:${b.date}`) ? 0 : 2))
      - (scores.get(refKey(a)) + (days.has(`${a.kind}:${a.date}`) ? 0 : 2)) || compareDate(a.date, b.date, true) || refKey(a).localeCompare(refKey(b)));
    const row = remaining.shift();
    if (limits[row.kind] !== null && chosen[row.kind] >= limits[row.kind]) continue;
    const algorithmMax = policy.sourceBudgets.algorithm.maxTokens;
    const rowTokens = count(renderContinuityEntry(row));
    if (algorithmMax !== null && report.sourceUsage.algorithm + rowTokens > algorithmMax) {
      report.omitted.push({ ref: { kind: row.kind, id: row.id }, reason: 'source-entry-over-budget' }); continue;
    }
    if (totalFor([...picked, row]) > policy.targetTokens) {
      report.omitted.push({ ref: { kind: row.kind, id: row.id }, reason: 'whole-entry-over-budget' }); continue;
    }
    picked.push(row); addSource(refKey(row), 'algorithm'); days.add(`${row.kind}:${row.date}`); chosen[row.kind]++;
    report.sourceUsage.algorithm += rowTokens;
  }
  picked.sort(compare);
  report.material = present(picked);
  report.materialTokens = count(report.material);
  report.totalTokens = totalFor(picked);
  report.sourceUsage = sourceUsage(picked);
  report.goalShortfalls = ['standing', 'user', 'role', 'algorithm'].filter(source => enabled(source)
    && report.sourceUsage[source] < policy.sourceBudgets[source].minTokens).map(source => ({ source,
      requestedTokens: policy.sourceBudgets[source].minTokens, selectedTokens: report.sourceUsage[source] }));
  report.selected = picked.map(row => ({ ref: { kind: row.kind, id: row.id }, date: row.date,
    title: row.title, sources: [...sources.get(refKey(row))].sort(), tokens: count(renderContinuityEntry(row)) }));
  return { ...report, status: 'ready' };
}
