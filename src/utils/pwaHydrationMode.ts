/** Reuse the bootstrap's already validated committed mode before React reads
 * the stale local archive. This only changes the in-memory hydration result;
 * it does not write storage or wait longer for the complete IDB rescue. */
export function readArchiveWithCommittedMode(raw: string | null): string | null {
  if (!raw || typeof window === 'undefined') return raw;
  try {
    const reader = (window as unknown as {
      __pgyReadPendingResumeMode?: (state: Record<string, unknown>) => Record<string, unknown>;
    }).__pgyReadPendingResumeMode;
    if (!reader) return raw;
    const archive = JSON.parse(raw);
    if (!archive?.state || typeof archive.state !== 'object' || Array.isArray(archive.state)) return raw;
    const mode = reader(archive.state);
    if (mode === archive.state) return raw;
    if (!['light', 'dark'].includes(String(mode.darkMode)) || typeof mode.autoNightMode !== 'boolean') return raw;
    const validMinute = (value: unknown) => value === undefined || (Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) < 1440);
    if (!validMinute(mode.autoNightStartMinute) || !validMinute(mode.autoNightEndMinute)) return raw;
    return JSON.stringify({ ...archive, state: { ...archive.state,
      darkMode: mode.darkMode, autoNightMode: mode.autoNightMode,
      ...(typeof mode.darkModeManualDay === 'string' ? { darkModeManualDay: mode.darkModeManualDay } : {}),
      ...(mode.autoNightStartMinute !== undefined ? { autoNightStartMinute: mode.autoNightStartMinute } : {}),
      ...(mode.autoNightEndMinute !== undefined ? { autoNightEndMinute: mode.autoNightEndMinute } : {}),
    } });
  } catch { return raw; }
}
