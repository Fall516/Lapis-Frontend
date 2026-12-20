export interface ExactGameEvidenceEntry {
  role: string;
  text: string;
  aiId?: string;
  name?: string;
}

export const GAME_EVIDENCE_ORIGINAL_PART_CHARS = 3600;
export const GAME_EVIDENCE_ORIGINAL_SCHEMA = 'pgy-game-turn-original-v1';

export function stableGameEvidenceTextStamp(value: string): string {
  const chars = Array.from(String(value || ''));
  let hash = 0x811c9dc5;
  for (const char of chars) {
    for (let i = 0; i < char.length; i++) {
      hash ^= char.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return `${chars.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}

/**
 * 完整回合原件使用可重组的 NDJSON：不裁条数、不裁每段、不 trim 正文。
 * 每个 chunk 仍是有界数据库行，但按 part_index 拼回后必须与本字符串逐字一致。
 */
export function buildExactGameTurnOriginal(
  metadata: Record<string, unknown>,
  entries: ExactGameEvidenceEntry[],
): string {
  const header = JSON.stringify({ schema: GAME_EVIDENCE_ORIGINAL_SCHEMA, ...metadata });
  const body = (entries || [])
    .filter((entry) => String(entry?.text || '').trim())
    .map((entry, index) => JSON.stringify({
      index,
      role: String(entry.role || ''),
      ...(entry.aiId ? { ai_id: String(entry.aiId) } : {}),
      ...(entry.name ? { name: String(entry.name) } : {}),
      text: String(entry.text || ''),
    }));
  return body.length ? [header, ...body].join('\n') : '';
}

export function splitExactGameTurnOriginal(
  original: string,
  partChars = GAME_EVIDENCE_ORIGINAL_PART_CHARS,
): string[] {
  const value = String(original || '');
  if (!value.length) return [];
  const cap = Math.max(256, Math.floor(Number(partChars) || GAME_EVIDENCE_ORIGINAL_PART_CHARS));
  const parts: string[] = [];
  for (let at = 0; at < value.length;) {
    let end = Math.min(value.length, at + cap);
    if (end < value.length) {
      const before = value.charCodeAt(end - 1);
      const after = value.charCodeAt(end);
      if (before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF) end -= 1;
    }
    parts.push(value.slice(at, end));
    at = end;
  }
  return parts;
}

export function gameEvidencePartSourceRef(baseRef: string, partIndex: number): string {
  return `${baseRef}:frame:${partIndex}`;
}

export function gameEvidenceFramePayload(
  baseRef: string,
  fullOriginal: string,
  part: string,
  partIndex: number,
  partCount: number,
): Record<string, unknown> {
  return {
    original_text_schema: GAME_EVIDENCE_ORIGINAL_SCHEMA,
    evidence_id: baseRef,
    turn_source_ref: baseRef,
    turn_stamp: stableGameEvidenceTextStamp(fullOriginal),
    frame_index: partIndex,
    frame_count: partCount,
    frame_stamp: stableGameEvidenceTextStamp(part),
    original_chars: Array.from(fullOriginal).length,
    original_text: part,
  };
}

export function validGameEvidenceFramePayload(payload: unknown, sourceRef?: string): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const p = payload as Record<string, unknown>;
  const original = String(p.original_text || '');
  const baseRef = String(p.turn_source_ref || '');
  const frameIndex = Number(p.frame_index);
  const frameCount = Number(p.frame_count);
  const originalChars = Number(p.original_chars);
  return p.original_text_schema === GAME_EVIDENCE_ORIGINAL_SCHEMA
    && !!baseRef
    && String(p.evidence_id || '') === baseRef
    && !!String(p.turn_stamp || '')
    && original.length > 0
    && Number.isInteger(frameIndex) && frameIndex >= 0
    && Number.isInteger(frameCount) && frameCount >= 1 && frameIndex < frameCount
    && Number.isInteger(originalChars) && originalChars >= Array.from(original).length
    && String(p.frame_stamp || '') === stableGameEvidenceTextStamp(original)
    && (!sourceRef || sourceRef === gameEvidencePartSourceRef(baseRef, frameIndex));
}

export function gameEvidenceFramePayloadMatches(expected: unknown, remote: unknown): boolean {
  if (!validGameEvidenceFramePayload(expected) || !validGameEvidenceFramePayload(remote)) return false;
  const a = expected as Record<string, unknown>;
  const b = remote as Record<string, unknown>;
  for (const key of ['original_text_schema', 'evidence_id', 'turn_source_ref', 'turn_stamp', 'frame_index', 'frame_count', 'frame_stamp', 'original_chars', 'original_text']) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export interface StoredGameEvidenceRow {
  ai_id?: string;
  source_kind?: string;
  source_ref?: string;
  payload?: Record<string, unknown>;
}

const gameEvidenceGroupKey = (row: StoredGameEvidenceRow) => {
  const payload = row.payload || {};
  return `${String(row.ai_id || '')}|${String(row.source_kind || '')}|${String(payload.turn_source_ref || '')}|${String(payload.turn_stamp || '')}`;
};

const GAME_EVIDENCE_COMMON_FRAME_FIELDS = [
  'original_text_schema', 'evidence_id', 'turn_source_ref', 'turn_stamp', 'frame_count', 'original_chars',
] as const;

/**
 * Checkpoint 授权必须以“完整回合”为单位，不能只证明每个孤立 frame 自己格式正确。
 * 任何缺帧、重复索引、公共元数据漂移、全文 stamp/长度不符都会把整组送进 invalid。
 */
export function partitionCompleteGameEvidenceRowGroups<T extends StoredGameEvidenceRow>(rows: T[]): {
  validGroups: T[][];
  invalidRows: T[];
} {
  const groups = new Map<string, T[]>();
  const invalidRows: T[] = [];
  for (const row of rows || []) {
    const payload = row?.payload;
    if ((row?.source_kind !== 'gamecard_turn' && row?.source_kind !== 'coc_turn')
      || !payload || payload.original_text_schema !== GAME_EVIDENCE_ORIGINAL_SCHEMA
      || !String(payload.turn_source_ref || '') || !String(payload.turn_stamp || '')) {
      invalidRows.push(row);
      continue;
    }
    const key = gameEvidenceGroupKey(row);
    groups.set(key, [...(groups.get(key) || []), row]);
  }

  const validGroups: T[][] = [];
  for (const group of groups.values()) {
    const firstPayload = group[0]?.payload || {};
    const count = Number(firstPayload.frame_count);
    const sorted = [...group].sort((a, b) => Number(a.payload?.frame_index) - Number(b.payload?.frame_index));
    const commonMatches = sorted.every((row) => GAME_EVIDENCE_COMMON_FRAME_FIELDS
      .every((field) => row.payload?.[field] === firstPayload[field]));
    const framesValid = Number.isInteger(count) && count >= 1 && sorted.length === count
      && sorted.every((row, index) => Number(row.payload?.frame_index) === index
        && validGameEvidenceFramePayload(row.payload, String(row.source_ref || '')));
    const original = framesValid ? sorted.map((row) => String(row.payload?.original_text || '')).join('') : '';
    const originalChars = Number(firstPayload.original_chars);
    const fullValid = commonMatches && framesValid
      && Number.isInteger(originalChars) && originalChars > 0
      && Array.from(original).length === originalChars
      && stableGameEvidenceTextStamp(original) === String(firstPayload.turn_stamp || '');
    if (fullValid) validGroups.push(sorted);
    else invalidRows.push(...group);
  }
  return { validGroups, invalidRows };
}

/** 完整帧才重组为一个回合；缺帧/错stamp一律不向召回层输出。旧非空单行原件只读兼容。 */
export function reassembleGameEvidenceRows<T extends StoredGameEvidenceRow>(rows: T[]): T[] {
  const passthrough: T[] = [];
  const framedRows: T[] = [];
  for (const row of rows || []) {
    if (row.source_kind !== 'gamecard_turn' && row.source_kind !== 'coc_turn') { passthrough.push(row); continue; }
    const payload = row.payload;
    if (!payload || payload.original_text_schema !== GAME_EVIDENCE_ORIGINAL_SCHEMA) {
      if (String(payload?.original_text || '').length > 0) passthrough.push(row);
      continue;
    }
    framedRows.push(row);
  }
  for (const sorted of partitionCompleteGameEvidenceRowGroups(framedRows).validGroups) {
    const original = sorted.map((row) => String(row.payload?.original_text || '')).join('');
    const first = sorted[0];
    passthrough.push({
      ...first,
      source_ref: String(first.payload?.turn_source_ref || first.source_ref || ''),
      payload: { ...first.payload, original_text: original },
    });
  }
  return passthrough;
}
