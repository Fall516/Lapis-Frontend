export const MEMORY_BRAIN_TABLES = [
  'memory_events',
  'memory_items_v2',
  'memory_sources_v2',
  'memory_links_v2',
  'memory_continuity_cards',
] as const;

/** 折叠/演变/旧事件的 source_ref 内嵌 legacy 数字；换库后必须跟着新主键一起改。 */
export function remapLegacyReference(ref: any, legacyIdMap: Map<string, string>): string | null {
  if (ref == null || ref === '') return ref == null ? null : '';
  const source = String(ref);
  const remapList = (raw: string, delimiter = ',') => raw.split(delimiter).map((part) => {
    const token = part.trim();
    return legacyIdMap.get(token) || token;
  }).join(delimiter);

  let m = source.match(/^(fold|srvfold|lightfold|evolve):([0-9,]+)$/);
  if (m) return `${m[1]}:${remapList(m[2])}`;
  m = source.match(/^(age:[^:]+:)([0-9,]+)$/);
  if (m) return `${m[1]}${remapList(m[2])}`;
  m = source.match(/^(cluster:)([0-9-]+)$/);
  if (m) return `${m[1]}${remapList(m[2], '-')}`;
  m = source.match(/^legacy-memory:(\d+)$/);
  if (m) return `legacy-memory:${legacyIdMap.get(m[1]) || m[1]}`;
  return source;
}
