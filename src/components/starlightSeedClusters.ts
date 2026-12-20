type SeedRecord = { label: string; item?: { value: number } };

/** Small, navigable groups preserve ranked order and real record indices. */
export function buildSeedClusters(records: SeedRecord[]): number[][] {
  if (records.length <= 2) return records.length ? [records.map((_, index) => index)] : [];
  const groups: number[][] = [];
  const remaining = new Set(records.map((_, index) => index));
  const terms = (label: string) => new Set(Array.from({ length: Math.max(0, label.length - 1) }, (_, i) => label.slice(i, i + 2))
    .filter((term) => /^[\p{L}\p{N}]{2}$/u.test(term) && !/一起|一个|时候|我们|什么|自己|那次|那天/.test(term)));
  records.forEach((record, index) => {
    if (!remaining.has(index)) return;
    const group = [index];
    remaining.delete(index);
    const words = terms(record.label);
    for (const candidate of remaining) {
      const overlap = [...terms(records[candidate].label)].some((term) => words.has(term));
      if (overlap && group.length < 4) { group.push(candidate); remaining.delete(candidate); }
    }
    groups.push(group);
  });
  // Unrelated singletons remain ordered by their actual importance/frequency.
  // Do not invent dates, topics or importance scores for records without them.
  const singletons = groups.filter((group) => group.length === 1).flat();
  const related = groups.filter((group) => group.length > 1);
  for (let i = 0; i < singletons.length; i += 3) related.push(singletons.slice(i, i + 3));
  return related.sort((a, b) => a[0] - b[0]);
}
