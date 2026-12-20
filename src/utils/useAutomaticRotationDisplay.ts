import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { automaticRotationDisplay } from './automaticRotationDisplay.ts';

export function useAutomaticRotationDisplayRevision(roleIds: string[]): number {
  const key = useMemo(() => [...new Set(roleIds.filter(Boolean))].sort().join('\u0000'), [roleIds]);
  const snapshot = useMemo(() => () => key.split('\u0000')
    .reduce((sum, roleId) => sum + automaticRotationDisplay.displayRevision(roleId), 0), [key]);
  return useSyncExternalStore(automaticRotationDisplay.subscribe, snapshot, snapshot);
}

export function useAutomaticRotationHiddenIds(roleIds: string[]): readonly string[] {
  const key = useMemo(() => [...new Set(roleIds.filter(Boolean))].sort().join('\u0000'), [roleIds]);
  const revision = useSyncExternalStore(automaticRotationDisplay.subscribe, automaticRotationDisplay.revision, automaticRotationDisplay.revision);
  useEffect(() => { for (const roleId of key.split('\u0000').filter(Boolean)) void automaticRotationDisplay.load(roleId); }, [key]);
  return useMemo(() => [...new Set(key.split('\u0000').flatMap(roleId => automaticRotationDisplay.hiddenIds(roleId)))], [key, revision]);
}
