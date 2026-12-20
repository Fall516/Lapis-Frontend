/** Normalize a display-only copy; never overwrite or clear the persisted order. */
export function parseStickerOrder(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(value)) return [];
    // First occurrence remains authoritative, just as indexOf was for old orders.
    return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0))];
  } catch { return []; }
}
