export interface PersonaCloudOutboxItem {
  id: string;
  rev?: number;
}

function idsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === 'string' && !!id);
}

/**
 * 合并人格云同步补写箱的小型 ID 目录：同一素材只排一次，整体只留最近 max 条。
 * 纯函数独立出来，避免 IndexedDB/网络时序掩盖并发覆盖错误。
 */
export function mergePersonaCloudOutbox(
  existing: unknown,
  changed: readonly PersonaCloudOutboxItem[],
  max = 500,
): string[] {
  const ids = new Set(idsOf(existing));
  for (const row of changed) {
    if (!row?.id) continue;
    // Set.add 不会把既有键移到队尾；先删再放，确保封顶时优先保留刚修改的素材。
    ids.delete(row.id);
    ids.add(row.id);
  }
  const merged = [...ids];
  return merged.length > max ? merged.slice(-max) : merged;
}

/**
 * 上传成功后只移除“仍与本次上传快照完全相同”的行。
 * 上传期间若另一个标签页写入了同 id 新版本，必须留在补写箱等待下一批，不能被旧响应误删。
 */
export function removeUploadedPersonaCloudOutbox<T extends PersonaCloudOutboxItem>(
  current: unknown,
  uploaded: readonly T[],
  latestLibrary: readonly T[],
): string[] {
  const uploadedById = new Map(uploaded.map((row) => [row.id, JSON.stringify(row)]));
  const latestById = new Map(latestLibrary.map((row) => [row.id, JSON.stringify(row)]));
  return idsOf(current).filter((id) => {
    const uploadedFingerprint = uploadedById.get(id);
    if (!uploadedFingerprint) return true;
    const latestFingerprint = latestById.get(id);
    return !!latestFingerprint && latestFingerprint !== uploadedFingerprint;
  });
}
