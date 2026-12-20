// Diagnostic characters only. Never use this ledger to construct a model prompt,
// estimate category tokens, mark delivery, or make cache/rotation decisions.
// dynamic measures the newly assembled last-user context (excluding raw and
// historical messages); system measures the assembled stable system text.
// A later provider resume/dedup may send fewer characters: that receipt is a
// separate ledger. Missing light/background/history metadata stays unknown.
export const COMPOSITION_CATEGORIES = Object.freeze([
  'memory', 'worldbook', 'persona', 'continuity', 'sticker', 'smartHome',
  'skill', 'role', 'rules', 'state', 'activity', 'link', 'other', 'separators',
]);
const categorySet = new Set(COMPOSITION_CATEGORIES);
const count = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const id = (v) => typeof v === 'string' && /^[a-zA-Z0-9:_-]{1,64}$/.test(v) ? v : 'other';

export function compositionSection(items, totalChars) {
  const chars = Object.fromEntries(COMPOSITION_CATEGORIES.map((key) => [key, 0]));
  const measured = items.map((item) => ({
    id: id(item.id), source: id(item.source),
    category: categorySet.has(item.category) ? item.category : 'other',
    chars: count(item.chars) ? item.chars : 0,
  }));
  for (const item of measured) chars[item.category] += item.chars;
  const sum = Object.values(chars).reduce((a, b) => a + b, 0);
  return { complete: count(totalChars) && sum === totalChars, totalChars, chars, items: measured };
}

export function normalizePromptComposition(value) {
  if (!value || value.v !== 1 || value.unit !== 'utf16' || value.stage !== 'assembled') return undefined;
  const section = (raw) => {
    if (!raw || !count(raw.totalChars)) return undefined;
    const chars = {};
    for (const key of COMPOSITION_CATEGORIES) if (count(raw.chars?.[key])) chars[key] = raw.chars[key];
    const sum = Object.values(chars).reduce((a, b) => a + b, 0);
    // A contradictory layer cannot claim measured leaves. Do not clamp totals
    // or synthesize zeros for old/malformed producers.
    if (sum > raw.totalChars) return { complete: false, totalChars: raw.totalChars, chars: {}, items: [] };
    const items = Array.isArray(raw.items) ? raw.items.slice(0, 128).filter((item) =>
      item && categorySet.has(item.category) && count(item.chars),
    ).map((item) => ({ id: id(item.id), source: id(item.source), category: item.category, chars: item.chars })) : [];
    return {
      complete: raw.complete === true && Object.keys(chars).length === COMPOSITION_CATEGORIES.length && sum === raw.totalChars,
      totalChars: raw.totalChars, chars, items,
    };
  };
  const out = { v: 1, unit: 'utf16', stage: 'assembled' };
  if (count(value.rawUserChars)) out.rawUserChars = value.rawUserChars;
  for (const key of ['dynamic', 'system']) {
    const measured = section(value[key]);
    if (measured) out[key] = measured;
  }
  return out;
}

// Keep an existing measured prefix only when the final text is provably an
// extension. Otherwise retain the observed total and leave its leaves unknown.
export function extendCompositionSection(section, totalChars, category = 'other', itemId = 'additional-context') {
  if (!count(totalChars)) return undefined;
  if (!section?.complete || totalChars < section.totalChars) {
    return { complete: false, totalChars, chars: {}, items: [] };
  }
  return compositionSection([...section.items, {
    id: itemId, source: category, category, chars: totalChars - section.totalChars,
  }], totalChars);
}
