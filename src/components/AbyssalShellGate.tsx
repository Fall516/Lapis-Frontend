import { Suspense, useEffect, type ReactNode } from 'react';
import { useAppStore } from '../stores/appStore';
import { lazySafe } from '../utils/lazySafe';

const AbyssalShellHost = lazySafe(
  () => import('./AbyssalShellHost'),
  (m) => m.AbyssalShellHost,
  'AbyssalShellHost',
);

export function AbyssalShellUrlSync() {
  useEffect(() => {
    try {
      (window as unknown as { __FALL_SET_PAGE__?: (p: string) => void }).__FALL_SET_PAGE__ = (p: string) => {
        useAppStore.getState().setPage(p as never);
      };
      (window as unknown as { __FALL_APP_STORE__?: typeof useAppStore }).__FALL_APP_STORE__ = useAppStore;
      const params = new URLSearchParams(window.location.search);
      const q = params.get('shell');
      if (q === 'abyssal' || q === 'v2' || q === 'lapis') {
        useAppStore.getState().setUiShellMode('abyssal_v2');
      } else if (q === 'classic' || q === 'v1') {
        useAppStore.getState().setUiShellMode('classic_v1');
      }
      const initialPage = params.get('page');
      if (initialPage && /^[a-z0-9_-]{2,40}$/i.test(initialPage)) {
        useAppStore.getState().setPage(initialPage as never);
      }
    } catch { /* ignore */ }
  }, []);
  return null;
}

export function AbyssalShellGate({
  fallback,
  renderSubPage,
}: {
  fallback: ReactNode;
  renderSubPage: (page: string) => ReactNode;
}) {
  return (
    <div className="fixed inset-0 bg-[#03050a]" data-pgy-shell="abyssal_v2">
      <Suspense fallback={<div className="fixed inset-0 bg-[#03050a]" data-pgy-shell="abyssal_v2">{fallback}</div>}>
        <AbyssalShellHost renderSubPage={renderSubPage} />
      </Suspense>
    </div>
  );
}
