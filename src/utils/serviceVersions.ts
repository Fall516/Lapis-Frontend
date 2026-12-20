export type ServiceName = 'server' | 'bridge';

export interface LoadedServiceVersion {
  releaseId: string;
  startedAt: string;
}

export interface ServiceVersions {
  server?: LoadedServiceVersion | null;
  bridge?: LoadedServiceVersion | null;
}

export type ServiceReleaseBaseline = Partial<Record<ServiceName, string>>;

export const SERVICE_VERSION_BASELINE_KEY = 'pgy-service-release-baseline-v1';

const RELEASE_RE = /^[0-9a-f]{7,40}$/i;

function normalizeRow(value: unknown): LoadedServiceVersion | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const releaseId = String(row.releaseId || '').trim().toLowerCase();
  const startedAt = String(row.startedAt || '').trim();
  if (!RELEASE_RE.test(releaseId) || !Number.isFinite(Date.parse(startedAt))) return null;
  return { releaseId, startedAt };
}

export function normalizeServiceVersions(value: unknown): ServiceVersions {
  if (!value || typeof value !== 'object') return {};
  const row = value as Record<string, unknown>;
  return {
    server: normalizeRow(row.server),
    bridge: normalizeRow(row.bridge),
  };
}

export function parseServiceReleaseBaseline(raw: string | null | undefined): ServiceReleaseBaseline {
  try {
    const value = JSON.parse(String(raw || ''));
    if (!value || typeof value !== 'object') return {};
    const out: ServiceReleaseBaseline = {};
    for (const name of ['server', 'bridge'] as const) {
      const id = String((value as Record<string, unknown>)[name] || '').trim().toLowerCase();
      if (RELEASE_RE.test(id)) out[name] = id;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * 只比较“进程实际加载的代码版本”，不把同版本的普通重启误报成更新。
 * 某项第一次出现只建立基线；暂时查不到则沿用旧基线，不制造假变化。
 */
export function reconcileServiceReleases(
  previous: ServiceReleaseBaseline,
  current: ServiceVersions,
): { next: ServiceReleaseBaseline; changed: ServiceName[] } {
  const next: ServiceReleaseBaseline = { ...previous };
  const changed: ServiceName[] = [];
  for (const name of ['server', 'bridge'] as const) {
    const id = current[name]?.releaseId;
    if (!id) continue;
    if (previous[name] && previous[name] !== id) changed.push(name);
    next[name] = id;
  }
  return { next, changed };
}

export async function fetchServiceVersions(signal?: AbortSignal): Promise<ServiceVersions | null> {
  try {
    const response = await fetch(`/api/service-versions?_=${Date.now()}`, {
      cache: 'no-store',
      signal,
    });
    if (!response.ok) return null;
    return normalizeServiceVersions(await response.json());
  } catch {
    return null;
  }
}
