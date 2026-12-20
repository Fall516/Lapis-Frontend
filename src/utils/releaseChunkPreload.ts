type ReleaseManifest = {
  files?: Array<{ path?: string }>;
};

const SAFE_CHUNK_PATH = /^assets\/[A-Za-z0-9._-]+\.js$/;
const manifestRequest = { current: null as Promise<ReleaseManifest | null> | null };
const assetRequests = new Map<string, Promise<boolean>>();

const timeoutSignal = (ms: number): AbortSignal | undefined => {
  try { return AbortSignal.timeout(ms); } catch { return undefined; }
};

export function releaseChunkPath(manifest: ReleaseManifest | null, chunkName: string): string {
  if (!manifest?.files || !/^[A-Za-z0-9._-]+$/.test(chunkName)) return '';
  const prefix = `assets/${chunkName}-`;
  const path = manifest.files
    .map((file) => String(file?.path || ''))
    .find((candidate) => candidate.startsWith(prefix) && SAFE_CHUNK_PATH.test(candidate));
  return path || '';
}

async function loadReleaseManifest(): Promise<ReleaseManifest | null> {
  if (!manifestRequest.current) {
    manifestRequest.current = fetch(`/release-manifest.json?chunkPreload=${Date.now()}`, {
      cache: 'no-store',
      signal: timeoutSignal(6_000),
    }).then(async (response) => {
      if (!response.ok) return null;
      const manifest = await response.json() as ReleaseManifest;
      return Array.isArray(manifest?.files) ? manifest : null;
    }).catch(() => null);
  }
  return manifestRequest.current;
}

function relativeJsDependencies(source: string): string[] {
  const out = new Set<string>();
  for (const match of source.matchAll(/["']\.\/([A-Za-z0-9._-]+\.js)["']/g)) {
    const path = `assets/${match[1]}`;
    if (SAFE_CHUNK_PATH.test(path)) out.add(path);
  }
  return [...out];
}

async function cacheAsset(path: string, depth = 0): Promise<boolean> {
  if (!SAFE_CHUNK_PATH.test(path)) return false;
  const existing = assetRequests.get(path);
  if (existing) return existing;

  const task = (async () => {
    try {
      const response = await fetch(`/${path}`, {
        cache: 'force-cache',
        signal: timeoutSignal(10_000),
      });
      const contentType = String(response.headers.get('content-type') || '');
      if (!response.ok || response.headers.get('x-pgy-asset-missing') === '1' || !/javascript/i.test(contentType)) return false;
      // Reading the whole response is intentional: it commits the immutable asset to the browser HTTP cache.
      const source = await response.text();
      if (depth < 1) {
        for (const dependency of relativeJsDependencies(source)) {
          if (!await cacheAsset(dependency, depth + 1)) return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  })();

  assetRequests.set(path, task);
  const ok = await task;
  if (!ok) assetRequests.delete(path);
  return ok;
}

/**
 * Download a named Vite page chunk without calling import(). A failed speculative request therefore
 * cannot poison the browser module map; a later real page open remains free to retry normally.
 */
export async function preloadReleaseChunk(chunkName: string): Promise<boolean> {
  const manifest = await loadReleaseManifest();
  const path = releaseChunkPath(manifest, chunkName);
  return path ? cacheAsset(path) : false;
}

export async function preloadReleaseChunks(
  chunkNames: readonly string[],
  options: { gapMs?: number; cancelled?: () => boolean } = {},
): Promise<void> {
  const gapMs = Math.max(0, Math.min(500, Math.floor(options.gapMs ?? 90)));
  for (const chunkName of chunkNames) {
    if (options.cancelled?.()) return;
    await preloadReleaseChunk(chunkName);
    if (gapMs > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, gapMs));
  }
}
