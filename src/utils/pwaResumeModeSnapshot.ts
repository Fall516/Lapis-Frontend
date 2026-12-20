// Only an already committed shadow may supply the early resume canvas.
// Small tab/history/cookie hints never replace the authoritative settings archive.
export const PWA_PENDING_MODE_KEY = 'pgy-pending-resume-mode-v1';
export const PWA_COMMITTED_MODE_COOKIE = 'pgy-committed-mode-v1';
export const PWA_MODE_COOKIE_MAX_AGE = 30 * 86400;
export function committedModeCookieName(origin: Pick<Location, 'protocol' | 'port'>): string {
  // Cookies are host-only but ignore ports. Separate same-host HTTP/HTTPS/ports
  // so a mode hint never becomes a cross-origin settings migration.
  return `${PWA_COMMITTED_MODE_COOKIE}-${origin.protocol === 'https:' ? 's' : 'h'}-${origin.port || (origin.protocol === 'https:' ? '443' : '80')}`;
}

function recordCookieMode(snapshot: Record<string, unknown> | null): void {
  if (typeof document === 'undefined') return;
  try {
    // Host-only, no Domain attribute. This carries only the committed mode hint;
    // every reader must still validate the unchanged local archive and write stamp.
    const value = snapshot ? encodeURIComponent(JSON.stringify({ ...snapshot, expiresAt: Date.now() + PWA_MODE_COOKIE_MAX_AGE * 1000 })) : '';
    if (value.length > 768) return;
    document.cookie = `${committedModeCookieName(location)}=${value}; Path=/; SameSite=Lax; Max-Age=${snapshot ? PWA_MODE_COOKIE_MAX_AGE : 0}${location.protocol === 'https:' ? '; Secure' : ''}`;
  } catch { /* Blocked cookies do not block IDB or application startup. */ }
}

function recordHistoryMode(snapshot: Record<string, unknown> | null): void {
  try {
    const entry = history.state;
    if (!entry || entry.__pgyPageSessionV1 !== 1) return;
    if (JSON.stringify(entry.__pgyPendingResumeModeV1 || null) === JSON.stringify(snapshot)) return;
    const next = { ...entry };
    if (snapshot) next.__pgyPendingResumeModeV1 = snapshot;
    else delete next.__pgyPendingResumeModeV1;
    history.replaceState(next, '');
  } catch { /* an unavailable history entry must not affect saving settings */ }
}

export function modeArchiveFingerprint(raw: string): string {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return raw.length + ':' + (hash >>> 0).toString(16);
}

export function recordCommittedShadowMode(raw: string, local: Storage, session: Storage): void {
  try {
    const state = JSON.parse(raw).state;
    const archiveRaw = local.getItem('fall-app') || '';
    const archive = JSON.parse(archiveRaw || '{}').state || {};
    if (!state || !['light', 'dark'].includes(state.darkMode) || typeof state.autoNightMode !== 'boolean') return;
    const validMinute = (value: unknown) => value === undefined || (Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) < 1440);
    if (!validMinute(state.autoNightStartMinute) || !validMinute(state.autoNightEndMinute)) return;
    if (archive.darkMode === state.darkMode && archive.autoNightMode === state.autoNightMode
      && archive.darkModeManualDay === state.darkModeManualDay
      && archive.autoNightStartMinute === state.autoNightStartMinute
      && archive.autoNightEndMinute === state.autoNightEndMinute) {
      try { session.removeItem(PWA_PENDING_MODE_KEY); } catch { /* independent stores */ }
      recordHistoryMode(null);
      recordCookieMode(null);
      return;
    }
    const snapshot = {
      version: 1, darkMode: state.darkMode, autoNightMode: state.autoNightMode,
      archive: modeArchiveFingerprint(archiveRaw),
      stamp: local.getItem('fall-app-stamp-v1') || '',
      manualDay: local.getItem('fall-dark-manual-day') || '',
      ...(typeof state.darkModeManualDay === 'string' ? { darkModeManualDay: state.darkModeManualDay } : {}),
      ...(validMinute(state.autoNightStartMinute) && state.autoNightStartMinute !== undefined ? { autoNightStartMinute: state.autoNightStartMinute } : {}),
      ...(validMinute(state.autoNightEndMinute) && state.autoNightEndMinute !== undefined ? { autoNightEndMinute: state.autoNightEndMinute } : {}),
    };
    try { session.setItem(PWA_PENDING_MODE_KEY, JSON.stringify(snapshot)); } catch { /* history can still retain the committed hint */ }
    recordHistoryMode(snapshot);
    recordCookieMode(snapshot);
  } catch { /* session storage failure cannot interfere with the durable shadow */ }
}
