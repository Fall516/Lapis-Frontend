import { supabase } from './supabase';
import { remapLegacyReference } from './memoryRestoreIds';
import { chunkRowsByJsonBytes, retryTransientResult, runWithConcurrency } from './importBatch';
export { MEMORY_BRAIN_TABLES, remapLegacyReference } from './memoryRestoreIds';

export interface MemoryBrainRestoreResult {
  restored: number;
  restoredTables: number;
  errors: string[];
  unmappedLegacy: number;
  droppedReferences: number;
}

interface RestoreOptions {
  roleMap?: Record<string, string>;
  targetRoleId?: string;
  sourceRoleId?: string;
  /** 导入开始前目标库已经存在的 legacy id；这些行只补缺失关系，绝不被旧备份倒灌生命周期。 */
  preexistingLegacyIds?: Set<string>;
  onProgress?: (stage: string) => void;
}

const helperFields = new Set(['_roleName', '_roleColor', '_roleId', '_sourceFile']);
const asText = (v: any) => String(v ?? '');
const stamp = (v: any) => {
  const ms = new Date(v || 0).getTime();
  return Number.isFinite(ms) ? String(ms) : asText(v);
};
const stableUuid = (seed: string) => {
  const words = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  for (let w = 0; w < words.length; w++) {
    let hash = words[w] >>> 0;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i) + w * 131;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= hash >>> 13;
    }
    words[w] = hash >>> 0;
  }
  const hex = words.map((word) => word.toString(16).padStart(8, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

function cleanRow(row: any): any {
  const out: any = {};
  for (const [key, value] of Object.entries(row || {})) {
    if (!helperFields.has(key)) out[key] = value;
  }
  return out;
}

function roleOf(aiId: any, options: RestoreOptions): string {
  if (options.targetRoleId) return options.targetRoleId;
  const source = asText(aiId);
  return options.roleMap?.[source] || source;
}

function legacyExactKey(row: any, aiId: string): string {
  return [
    aiId, asText(row?.category), asText(row?.source_id), asText(row?.content), stamp(row?.created_at),
  ].join('\u001f');
}

function legacySourceKey(row: any, aiId: string): string {
  return [aiId, asText(row?.source_id), asText(row?.content)].join('\u001f');
}

function legacyContentKey(row: any, aiId: string): string {
  return [aiId, asText(row?.content)].join('\u001f');
}

function v2ExactKey(row: any, aiId: string): string {
  return [
    aiId, asText(row?.source_ref), asText(row?.derived_kind), asText(row?.content), stamp(row?.event_at || row?.created_at),
  ].join('\u001f');
}

function pushIndex(index: Map<string, any[]>, key: string, row: any): void {
  const list = index.get(key);
  if (list) list.push(row);
  else index.set(key, [row]);
}

function pickIndexed(index: Map<string, any[]>, key: string, used: Set<string>): any | null {
  const list = index.get(key) || [];
  const fresh = list.find((row) => !used.has(asText(row.id)));
  const picked = fresh || list[0] || null;
  if (picked?.id != null) used.add(asText(picked.id));
  return picked;
}

async function fetchRoleRows(table: string, columns: string, roleIds: string[]): Promise<any[]> {
  const uniqueRoles = [...new Set(roleIds.filter(Boolean))];
  const parts = await runWithConcurrency(uniqueRoles, 3, async (aiId) => {
    const rows: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await retryTransientResult(
        () => supabase.from(table).select(columns).eq('ai_id', aiId).range(from, from + 999),
        (result: any) => result?.error,
      );
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return rows;
  });
  return parts.flat();
}

async function upsertChunks(
  table: string,
  rows: any[],
  onConflict: string,
  onProgress?: (stage: string) => void,
): Promise<any[]> {
  const chunks = chunkRowsByJsonBytes(rows);
  let finished = 0;
  const returned = await runWithConcurrency(chunks, 4, async (chunk) => {
    const { data, error } = await retryTransientResult(
      () => supabase.from(table).upsert(chunk, { onConflict, ignoreDuplicates: false }).select('*'),
      (result: any) => result?.error,
    );
    if (error) throw error;
    finished++;
    onProgress?.(`正在恢复完整记忆关系：${table} ${finished}/${chunks.length} 批…`);
    return data || [];
  });
  return returned.flat();
}

async function insertMissingChunks(
  table: string,
  rows: any[],
  onConflict: string,
  onProgress?: (stage: string) => void,
): Promise<void> {
  const chunks = chunkRowsByJsonBytes(rows);
  let finished = 0;
  await runWithConcurrency(chunks, 4, async (chunk) => {
    const { error } = await retryTransientResult(
      () => supabase.from(table).upsert(chunk, { onConflict, ignoreDuplicates: true }),
      (result: any) => result?.error,
    );
    if (error) throw error;
    finished++;
    onProgress?.(`正在恢复完整记忆关系：${table} ${finished}/${chunks.length} 批…`);
  });
}

/** 必须在写入备份行之前调用，用来区分“本次新恢复”与“目标角色原本就在用”的记忆。 */
export async function captureExistingLegacyIds(roleIds: string[]): Promise<Set<string>> {
  const rows = await fetchRoleRows('companion_memory', 'id', roleIds);
  return new Set(rows.map((row) => asText(row.id)).filter(Boolean));
}

function uniqueBy<T>(rows: T[], keyOf: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = keyOf(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * 在 companion_memory 已先恢复后，按引用依赖恢复完整 V2 大脑。
 * 每步幂等；任一上游步骤失败即停止下游，错误会交给导入界面显示，不把半恢复冒充成功。
 */
export async function restoreMemoryBrain(
  tables: Record<string, any[]>,
  options: RestoreOptions = {},
): Promise<MemoryBrainRestoreResult> {
  const result: MemoryBrainRestoreResult = {
    restored: 0, restoredTables: 0, errors: [], unmappedLegacy: 0, droppedReferences: 0,
  };
  const scope = (rows: any[]): any[] => !options.sourceRoleId
    ? rows
    : rows.filter((row) => !row?.ai_id || asText(row.ai_id) === options.sourceRoleId);
  const oldLegacy = scope(Array.isArray(tables.companion_memory) ? tables.companion_memory : []);
  const oldEvents = scope(Array.isArray(tables.memory_events) ? tables.memory_events : []);
  const oldItems = scope(Array.isArray(tables.memory_items_v2) ? tables.memory_items_v2 : []);
  const oldSources = scope(Array.isArray(tables.memory_sources_v2) ? tables.memory_sources_v2 : []);
  const oldLinks = scope(Array.isArray(tables.memory_links_v2) ? tables.memory_links_v2 : []);
  const oldCards = scope(Array.isArray(tables.memory_continuity_cards) ? tables.memory_continuity_cards : []);
  if (![oldEvents, oldItems, oldSources, oldLinks, oldCards].some((rows) => rows.length)) return result;

  const targetRoles = [...new Set([
    ...oldLegacy.map((row) => roleOf(row.ai_id, options)),
    ...oldItems.map((row) => roleOf(row.ai_id, options)),
    ...oldEvents.map((row) => roleOf(row.ai_id, options)),
  ].filter(Boolean))];
  const legacyIdMap = new Map<string, string>();
  const legacyMatchQuality = new Map<string, 'exact' | 'source' | 'content'>();

  try {
    // ① 旧 legacy id → 目标库新 legacy id。精确行优先；并入已有角色时才退到来源/正文。
    const targetLegacy = oldLegacy.length
      ? await fetchRoleRows('companion_memory', 'id,ai_id,category,content,source_id,created_at,archived', targetRoles)
      : [];
    const exact = new Map<string, any[]>(), bySource = new Map<string, any[]>(), byContent = new Map<string, any[]>();
    for (const row of targetLegacy) {
      pushIndex(exact, legacyExactKey(row, asText(row.ai_id)), row);
      pushIndex(bySource, legacySourceKey(row, asText(row.ai_id)), row);
      pushIndex(byContent, legacyContentKey(row, asText(row.ai_id)), row);
    }
    const used = new Set<string>();
    for (const row of oldLegacy) {
      if (row?.id == null) continue;
      const aiId = roleOf(row.ai_id, options);
      let hit = pickIndexed(exact, legacyExactKey(row, aiId), used);
      let quality: 'exact' | 'source' | 'content' = 'exact';
      if (!hit) { hit = pickIndexed(bySource, legacySourceKey(row, aiId), used); quality = 'source'; }
      if (!hit) { hit = pickIndexed(byContent, legacyContentKey(row, aiId), used); quality = 'content'; }
      if (!hit) { result.unmappedLegacy++; continue; }
      legacyIdMap.set(asText(row.id), asText(hit.id));
      legacyMatchQuality.set(asText(row.id), quality);
    }

    // 精确匹配到本次恢复行时，把 source_id 内的旧 legacy 数字改成目标数字；模糊命中不改已有行。
    for (const row of oldLegacy) {
      const oldId = asText(row?.id);
      const newId = legacyIdMap.get(oldId);
      if (!newId || legacyMatchQuality.get(oldId) !== 'exact'
        || options.preexistingLegacyIds?.has(newId)) continue;
      const remapped = remapLegacyReference(row?.source_id, legacyIdMap);
      if (remapped === row?.source_id) continue;
      const { error } = await retryTransientResult(
        () => supabase.from('companion_memory').update({ source_id: remapped }).eq('id', newId),
        (response: any) => response?.error,
      );
      if (error) throw error;
    }

    // ② 共同事件先恢复并取得目标 UUID；legacy-memory:<id> 和 payload 同步改号。
    const eventIdMap = new Map<string, string>();
    if (oldEvents.length) {
      const naturalGroups = new Map<string, { row: any; oldIds: string[] }>();
      const anonymous: { row: any; oldId: string }[] = [];
      for (const raw of oldEvents) {
        const row = cleanRow(raw);
        const oldId = asText(row.id);
        delete row.id;
        row.ai_id = roleOf(row.ai_id, options);
        row.source_ref = remapLegacyReference(row.source_ref, legacyIdMap);
        if (row.payload?.legacy_memory_id != null) {
          const mapped = legacyIdMap.get(asText(row.payload.legacy_memory_id));
          if (mapped) row.payload = { ...row.payload, legacy_memory_id: Number(mapped) };
        }
        if (row.source_ref) {
          const key = [row.ai_id, row.source_kind, row.source_ref].join('\u001f');
          const group = naturalGroups.get(key);
          if (group) group.oldIds.push(oldId);
          else naturalGroups.set(key, { row, oldIds: [oldId] });
        } else {
          row.id = stableUuid(`${row.ai_id}|event|${oldId || JSON.stringify(row)}`);
          anonymous.push({ row, oldId });
        }
      }
      const natural = [...naturalGroups.values()];
      // 恢复包可以比目标库旧；同一自然身份只补缺口，不拿旧summary/payload覆盖仍在使用的新事件。
      await insertMissingChunks('memory_events', natural.map((x) => x.row), 'ai_id,source_kind,source_ref', options.onProgress);
      const targetEvents = await fetchRoleRows('memory_events', 'id,ai_id,source_kind,source_ref', targetRoles);
      const returnedByKey = new Map(targetEvents.map((row) => [
        [row.ai_id, row.source_kind, row.source_ref].join('\u001f'), asText(row.id),
      ]));
      for (const group of natural) {
        const key = [group.row.ai_id, group.row.source_kind, group.row.source_ref].join('\u001f');
        const newId = returnedByKey.get(key);
        if (newId) for (const oldId of group.oldIds) eventIdMap.set(oldId, newId);
      }
      if (anonymous.length) {
        await insertMissingChunks('memory_events', anonymous.map((x) => x.row), 'id', options.onProgress);
        for (const x of anonymous) eventIdMap.set(x.oldId, asText(x.row.id));
      }
      result.restored += natural.length + anonymous.length;
      result.restoredTables++;
    }

    // ③ legacy触发器已经生成目标V2身份；没有legacy的修订/上层认识则分配新UUID。
    const targetV2 = await fetchRoleRows(
      'memory_items_v2',
      'id,legacy_id,ai_id,content,source_ref,derived_kind,event_at,created_at',
      targetRoles,
    );
    const byLegacy = new Map(targetV2.filter((row) => row.legacy_id != null).map((row) => [asText(row.legacy_id), asText(row.id)]));
    const byV2Exact = new Map<string, any[]>();
    for (const row of targetV2) pushIndex(byV2Exact, v2ExactKey(row, asText(row.ai_id)), row);
    const itemIdMap = new Map<string, string>();
    const mappedLegacyForItem = new Map<string, string | null>();
    const itemMappedToExisting = new Map<string, boolean>();
    const usedV2 = new Set<string>();
    for (const old of oldItems) {
      const oldId = asText(old.id);
      let targetLegacyId: string | null = null;
      let newId = '';
      if (old.legacy_id != null) {
        targetLegacyId = legacyIdMap.get(asText(old.legacy_id)) || null;
        if (targetLegacyId) newId = byLegacy.get(targetLegacyId) || '';
      }
      if (!newId) {
        const hit = pickIndexed(byV2Exact, v2ExactKey({
          ...old,
          source_ref: remapLegacyReference(old.source_ref, legacyIdMap),
        }, roleOf(old.ai_id, options)), usedV2);
        if (hit) newId = asText(hit.id);
      }
      itemMappedToExisting.set(oldId, !!newId);
      if (!newId) newId = stableUuid(`${roleOf(old.ai_id, options)}|memory|${oldId || JSON.stringify(old)}`);
      itemIdMap.set(oldId, newId);
      mappedLegacyForItem.set(oldId, targetLegacyId);
    }
    const remapItemReference = (ref: any): string | null => {
      const legacyRemapped = remapLegacyReference(ref, legacyIdMap);
      if (!legacyRemapped) return legacyRemapped;
      const exact = itemIdMap.get(legacyRemapped);
      if (exact) return exact;
      const revision = legacyRemapped.match(/^revision:([0-9a-f-]{36})$/i);
      return revision ? `revision:${itemIdMap.get(revision[1]) || revision[1]}` : legacyRemapped;
    };

    if (oldItems.length) {
      const itemRows = oldItems.flatMap((raw) => {
        const row = cleanRow(raw);
        const oldId = asText(row.id);
        const legacyQuality = row.legacy_id == null ? null : legacyMatchQuality.get(asText(row.legacy_id));
        // 并入已有角色时若只按“正文相同”勉强命中，不用旧包生命周期覆盖对方现有状态；只复用身份接证据。
        const mappedLegacy = mappedLegacyForItem.get(oldId);
        const belongedToTargetBeforeImport = !!mappedLegacy && options.preexistingLegacyIds?.has(mappedLegacy);
        // 旧备份并入正在使用的角色时，只复用已有身份来接缺失证据，绝不倒灌旧生命周期。
        // 无legacy的上层认识若已按自然特征命中目标V2，同样视为目标现有数据。
        if (itemMappedToExisting.get(oldId)
          && (belongedToTargetBeforeImport || legacyQuality !== 'exact' || row.legacy_id == null)) return [];
        row.id = itemIdMap.get(oldId);
        row.ai_id = roleOf(row.ai_id, options);
        row.legacy_id = mappedLegacyForItem.get(oldId) || null;
        row.source_ref = remapItemReference(row.source_ref);
        const oldDerived = Array.isArray(row.derived_from) ? row.derived_from : [];
        row.derived_from = oldDerived.map((id: any) => itemIdMap.get(asText(id))).filter(Boolean);
        result.droppedReferences += oldDerived.length - row.derived_from.length;
        if (raw.supersedes_id) {
          row.supersedes_id = itemIdMap.get(asText(raw.supersedes_id)) || null;
          if (!row.supersedes_id) result.droppedReferences++;
        } else row.supersedes_id = null;
        return [row];
      });
      const uniqueItems = uniqueBy(itemRows, (row) => asText(row.id));
      await upsertChunks('memory_items_v2', uniqueItems, 'id', options.onProgress);
      result.restored += uniqueItems.length;
      result.restoredTables++;
    }

    // ④ 证据链只在目标memory UUID存在时写；事件找不到时保留证据正文但event_id置空。
    if (oldSources.length) {
      const sourceRows: any[] = [];
      for (const raw of oldSources) {
        const memoryId = itemIdMap.get(asText(raw.memory_id));
        if (!memoryId) { result.droppedReferences++; continue; }
        const row = cleanRow(raw);
        delete row.id;
        row.ai_id = roleOf(row.ai_id, options);
        row.memory_id = memoryId;
        row.event_id = raw.event_id ? (eventIdMap.get(asText(raw.event_id)) || null) : null;
        if (raw.event_id && !row.event_id) result.droppedReferences++;
        row.source_ref = remapItemReference(row.source_ref);
        // PostgreSQL UNIQUE 对 null 不去重；给无source_ref的老证据补稳定恢复身份，重复恢复不会无限增殖。
        if (!row.source_ref) row.source_ref = `restore-source:${asText(raw.id) || stableUuid(JSON.stringify(raw))}`;
        sourceRows.push(row);
      }
      const uniqueSources = uniqueBy(sourceRows, (row) =>
        [row.memory_id, row.source_kind, row.source_ref].join('\u001f'));
      await insertMissingChunks('memory_sources_v2', uniqueSources, 'memory_id,source_kind,source_ref', options.onProgress);
      result.restored += uniqueSources.length;
      result.restoredTables++;
    }

    // ⑤ 关系边最后恢复，旧UUID两端都必须成功映射；折叠后合并成同一记忆的自环直接丢弃。
    if (oldLinks.length) {
      const linkRows: any[] = [];
      for (const raw of oldLinks) {
        const from = itemIdMap.get(asText(raw.from_memory_id));
        const to = itemIdMap.get(asText(raw.to_memory_id));
        if (!from || !to || from === to) { result.droppedReferences++; continue; }
        const row = cleanRow(raw);
        delete row.id;
        row.ai_id = roleOf(row.ai_id, options);
        row.from_memory_id = from;
        row.to_memory_id = to;
        linkRows.push(row);
      }
      const uniqueLinks = uniqueBy(linkRows, (row) =>
        [row.from_memory_id, row.to_memory_id, row.relation].join('\u001f'));
      await insertMissingChunks('memory_links_v2', uniqueLinks, 'from_memory_id,to_memory_id,relation', options.onProgress);
      result.restored += uniqueLinks.length;
      result.restoredTables++;
    }

    // ⑥ 接力卡只引用已经恢复的目标事件UUID。
    if (oldCards.length) {
      const cards = uniqueBy(oldCards.map((raw) => {
        const row = cleanRow(raw);
        delete row.id;
        row.ai_id = roleOf(row.ai_id, options);
        const oldIds = Array.isArray(row.source_event_ids) ? row.source_event_ids : [];
        row.source_event_ids = oldIds.map((id: any) => eventIdMap.get(asText(id))).filter(Boolean);
        result.droppedReferences += oldIds.length - row.source_event_ids.length;
        return row;
      }), (row) => asText(row.ai_id));
      await insertMissingChunks('memory_continuity_cards', cards, 'ai_id', options.onProgress);
      result.restored += cards.length;
      result.restoredTables++;
    }
  } catch (error: any) {
    result.errors.push(`完整记忆关系恢复中断：${String(error?.message || error || '未知错误').slice(0, 160)}`);
  }
  return result;
}
