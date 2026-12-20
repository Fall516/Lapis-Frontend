/** 找出已经不在当前角色清单、却仍有自动唤醒/社交/漫游后台任务的角色 ID。 */
export function findOrphanBackgroundRoleIds(
  currentRoleIds: Iterable<string>,
  rows: Array<{ ai_id?: unknown; enabled?: unknown; social_on?: unknown }>,
): string[] {
  const current = new Set(Array.from(currentRoleIds, (id) => String(id || '').trim()).filter(Boolean));
  return [...new Set(rows
    .filter((row) => !!(row?.enabled || row?.social_on))
    .map((row) => String(row?.ai_id || '').trim())
    .filter((id) => id && !current.has(id)))];
}
