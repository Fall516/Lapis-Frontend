/** A failed read has no authority to erase known sessions or confirm absence. */
export function requireRoamStatusResult(value: any): any {
  if (!value || value.error || !Array.isArray(value.sessions)) {
    throw new Error(typeof value?.error==='string'?value.error:'漫游状态尚未确认，已保留上次记录。');
  }
  return value;
}
