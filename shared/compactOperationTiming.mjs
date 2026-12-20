// A two-stage maintenance operation and every outer waiter share this ceiling.
export const COMPACT_STAGE_TIMEOUT_MS = 600_000;
export const COMPACT_OPERATION_TIMEOUT_MS = 2 * COMPACT_STAGE_TIMEOUT_MS + 30_000;
