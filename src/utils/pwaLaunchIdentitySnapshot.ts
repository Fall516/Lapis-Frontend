import { modeArchiveFingerprint } from './pwaResumeModeSnapshot.ts';

const LAUNCH_IDENTITIES = ['mint', 'botanical', 'celestial', 'polar', 'farm', 'linen', 'paper', 'korean-dot'];
export function committedLaunchCookieName(origin: Pick<Location, 'protocol' | 'port'>): string {
  return `pgy-committed-launch-v1-${origin.protocol === 'https:' ? 's' : 'h'}-${origin.port || (origin.protocol === 'https:' ? '443' : '80')}`;
}

export function clearCommittedShadowLaunch(): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${committedLaunchCookieName(location)}=; Path=/; SameSite=Lax; Max-Age=0${location.protocol === 'https:' ? '; Secure' : ''}`;
  } catch { /* Changed primary bytes/stamps also invalidate every readable hint. */ }
}

/** Called only after the complete fallback archive and its marker were read back. */
export function recordCommittedShadowLaunch(raw: string, local: Storage, sequence: number): void {
  if (typeof document === 'undefined' || !Number.isSafeInteger(sequence) || sequence <= 0) return;
  try {
    const state = JSON.parse(raw).state;
    const archiveRaw = local.getItem('fall-app') || '';
    const archive = JSON.parse(archiveRaw || '{}').state || {};
    const name = committedLaunchCookieName(location);
    let value = '';
    let launchWater = state?.launchWater;
    if (launchWater === 'mint') {
      const customized = Object.keys(state.themeColors || {}).length > 0 || Object.keys(state.themeColorsNight || {}).length > 0;
      const mint = state.themeColors?.['pearl-material'] || state.themeColorsNight?.['pearl-material'];
      if (customized && !mint && !state.activePaletteSeeds?.primary) launchWater = 'paper';
    }
    if (LAUNCH_IDENTITIES.includes(launchWater) && launchWater !== archive.launchWater) {
      value = encodeURIComponent(JSON.stringify({ version: 1, launchWater,
        archive: modeArchiveFingerprint(archiveRaw), stamp: local.getItem('fall-app-stamp-v1') || '',
        shadow: modeArchiveFingerprint(raw), sequence, expiresAt: Date.now() + 30 * 86400000 }));
    }
    document.cookie = `${name}=${value}; Path=/; SameSite=Lax; Max-Age=${value ? 30 * 86400 : 0}${location.protocol === 'https:' ? '; Secure' : ''}`;
  } catch { /* A denied hint never changes the durable archive or startup gate. */ }
}
