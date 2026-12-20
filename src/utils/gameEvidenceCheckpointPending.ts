import { partitionCompleteGameEvidenceRowGroups, validGameEvidenceFramePayload } from './gameEvidenceOriginal.ts';

export interface GameEvidenceCheckpointRow {
  ai_id: string;
  event_type: string;
  event_at: string;
  source_kind: string;
  source_ref: string;
  room_id?: string | null;
  actor_role?: string | null;
  summary: string;
  importance?: number;
  eligible_for_memory?: boolean;
  payload?: Record<string, unknown>;
}

export interface GameEvidenceCheckpointPendingFile {
  rows: GameEvidenceCheckpointRow[];
  overflowRows: number;
  // 旧版或损坏行一旦缺少逐字原件，不能在 normalize 时静默消失并反向授权换窗。
  invalidRows: unknown[];
  invalidOverflowRows: number;
}

export const GAME_EVIDENCE_CHECKPOINT_MAX_ROWS = 600;
export const GAME_EVIDENCE_CHECKPOINT_MAX_INVALID_ROWS = 64;
const GAME_EVIDENCE_SOURCE_KINDS = new Set(['gamecard_turn', 'coc_turn']);

const rowIdentity = (row: GameEvidenceCheckpointRow) =>
  `${row.ai_id}|${row.source_kind}|${row.source_ref}`;

// 清除必须同时匹配版本内容；同一回合身份在核验期间被更新时，旧核验不能误删新原件。
const rowStamp = (row: GameEvidenceCheckpointRow) => JSON.stringify([
  rowIdentity(row),
  row.event_at,
  row.summary,
  row.importance ?? 1,
  row.payload || {},
]);

function classifyRows(rows: unknown): { valid: GameEvidenceCheckpointRow[]; invalid: unknown[] } {
  const source = Array.isArray(rows) ? rows : [];
  const individuallyValid = source.filter((row: any) => row
    && row.ai_id
    && row.source_ref
    && GAME_EVIDENCE_SOURCE_KINDS.has(String(row.source_kind || ''))
    && String(row.summary || '').trim()
    && validGameEvidenceFramePayload(row.payload, String(row.source_ref || ''))) as GameEvidenceCheckpointRow[];
  const invalid = source.filter((row) => !individuallyValid.includes(row as GameEvidenceCheckpointRow));
  const grouped = partitionCompleteGameEvidenceRowGroups(individuallyValid);
  return {
    valid: grouped.validGroups.flat(),
    // 某组缺一帧或公共元数据漂移时，整组都进入坏账隔离；不能保留孤帧并授权换窗。
    invalid: [...invalid, ...grouped.invalidRows],
  };
}

const usableRows = (rows: unknown): GameEvidenceCheckpointRow[] => classifyRows(rows).valid;

const safeInvalidStamp = (row: unknown): string => {
  try { return JSON.stringify(row); } catch { return String(row); }
};

function mergeInvalidRows(existing: unknown, incoming: unknown[]): { rows: unknown[]; overflow: number } {
  const source = [...(Array.isArray(existing) ? existing : []), ...incoming];
  const deduped = [...new Map(source.map((row) => [safeInvalidStamp(row), row])).values()];
  return {
    rows: deduped.slice(-GAME_EVIDENCE_CHECKPOINT_MAX_INVALID_ROWS),
    overflow: Math.max(0, deduped.length - GAME_EVIDENCE_CHECKPOINT_MAX_INVALID_ROWS),
  };
}

export function gameEvidenceCheckpointRowsAreValid(rows: unknown): rows is GameEvidenceCheckpointRow[] {
  return Array.isArray(rows) && rows.length > 0 && usableRows(rows).length === rows.length;
}

export function normalizeGameEvidenceCheckpointPending(
  raw: unknown,
  maxRows = GAME_EVIDENCE_CHECKPOINT_MAX_ROWS,
): GameEvidenceCheckpointPendingFile {
  const sourceIsObject = !!raw && typeof raw === 'object';
  const source = sourceIsObject ? raw as Partial<GameEvidenceCheckpointPendingFile> : {};
  const owns = (key: string) => sourceIsObject && Object.prototype.hasOwnProperty.call(source, key);
  const schemaInvalid: unknown[] = [];
  if (raw != null && !sourceIsObject) schemaInvalid.push({ schema_error: 'pending-not-object', value_type: typeof raw });
  if (owns('rows') && !Array.isArray(source.rows)) schemaInvalid.push({ schema_error: 'rows-not-array', value_type: typeof source.rows });
  if (owns('invalidRows') && !Array.isArray(source.invalidRows)) schemaInvalid.push({ schema_error: 'invalidRows-not-array', value_type: typeof source.invalidRows });
  const sourceRows = Array.isArray(source.rows) ? source.rows : [];
  const byIdentity = new Map<string, GameEvidenceCheckpointRow>();
  const classified = classifyRows(sourceRows);
  const validSourceRows = classified.valid;
  const invalid = mergeInvalidRows(Array.isArray(source.invalidRows) ? source.invalidRows : [], [...schemaInvalid, ...classified.invalid]);
  for (const row of validSourceRows) byIdentity.set(rowIdentity(row), row);
  const allRows = [...byIdentity.values()];
  const cap = Math.max(1, Math.floor(maxRows));
  return {
    rows: allRows.slice(-cap),
    overflowRows: Math.max(0, Number(source.overflowRows || 0)) + Math.max(0, allRows.length - cap),
    invalidRows: invalid.rows,
    invalidOverflowRows: Math.max(0, Number(source.invalidOverflowRows || 0)) + invalid.overflow,
  };
}

export function addGameEvidenceCheckpointPending(
  raw: unknown,
  incoming: GameEvidenceCheckpointRow[],
  maxRows = GAME_EVIDENCE_CHECKPOINT_MAX_ROWS,
): GameEvidenceCheckpointPendingFile {
  const current = normalizeGameEvidenceCheckpointPending(raw, maxRows);
  const byIdentity = new Map(current.rows.map((row) => [rowIdentity(row), row]));
  const classified = classifyRows(incoming);
  const validIncoming = classified.valid;
  const invalid = mergeInvalidRows(current.invalidRows, classified.invalid);
  for (const row of validIncoming) byIdentity.set(rowIdentity(row), row);
  const allRows = [...byIdentity.values()];
  const cap = Math.max(1, Math.floor(maxRows));
  return {
    rows: allRows.slice(-cap),
    // 超限意味着有原件因本地保护上限无法继续逐条证明；保持粘性并让自动换血失败关闭。
    overflowRows: current.overflowRows + Math.max(0, allRows.length - cap),
    invalidRows: invalid.rows,
    invalidOverflowRows: current.invalidOverflowRows + invalid.overflow,
  };
}

export function clearVerifiedGameEvidenceCheckpointPending(
  raw: unknown,
  verifiedRows: GameEvidenceCheckpointRow[],
  maxRows = GAME_EVIDENCE_CHECKPOINT_MAX_ROWS,
): GameEvidenceCheckpointPendingFile {
  const current = normalizeGameEvidenceCheckpointPending(raw, maxRows);
  const verified = new Map(usableRows(verifiedRows).map((row) => [rowIdentity(row), rowStamp(row)]));
  return {
    ...current,
    rows: current.rows.filter((row) => verified.get(rowIdentity(row)) !== rowStamp(row)),
  };
}

export function gameEvidenceCheckpointRowsForAi(
  raw: unknown,
  aiId: string,
  maxRows = GAME_EVIDENCE_CHECKPOINT_MAX_ROWS,
): GameEvidenceCheckpointRow[] {
  return normalizeGameEvidenceCheckpointPending(raw, maxRows).rows.filter((row) => row.ai_id === aiId);
}

/** 手动开窗按角色隔离坏账；无法归属的损坏和溢出仍须全局失败关闭。 */
export function gameEvidenceCheckpointBlocksRole(
  raw: unknown,
  aiId: string,
  currentRoleOnly = false,
): boolean {
  const pending = normalizeGameEvidenceCheckpointPending(raw);
  if (pending.overflowRows > 0 || pending.invalidOverflowRows > 0) return true;
  if (!currentRoleOnly) return pending.invalidRows.length > 0;
  return pending.invalidRows.some((row: any) =>
    !String(row?.ai_id || '').trim() || String(row.ai_id) === aiId);
}
