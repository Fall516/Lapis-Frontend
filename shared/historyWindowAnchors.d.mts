export interface HistoryWindowAnchor { id?: string; message?: object; keep: number }
export function createHistoryAnchorStore(storage?: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined): Map<string, HistoryWindowAnchor>;
