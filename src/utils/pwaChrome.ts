export type PwaShellMode = 'classic_v1' | 'abyssal_v2';

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.matchMedia?.('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone);
  } catch {
    return false;
  }
}

/** Let the Lapis surface extend beneath the iOS status area while keeping Classic theme-aware. */
export function syncAppleStatusBarStyle(shell: PwaShellMode, dark: boolean): void {
  if (typeof document === 'undefined' || !isStandalonePwa()) return;
  const meta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]') as HTMLMetaElement | null;
  if (!meta) return;
  const style = shell === 'abyssal_v2' ? 'black-translucent' : dark ? 'black' : 'default';
  meta.content = style;
  document.documentElement.dataset.pgyStatusBar = style;
}
