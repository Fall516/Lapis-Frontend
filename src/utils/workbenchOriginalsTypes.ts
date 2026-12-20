/** Portable on-disk backup contract. No runtime Node or filesystem dependency. */
export interface WorkbenchOriginalFileV1 {
  /** Portable POSIX path under the exact workbench scope; never an absolute path. */
  path: string;
  encoding: 'base64';
  bytes: number;
  sha256: string;
  data: string;
}

export interface WorkbenchOriginalsManifestV1 {
  format: 'starlight-workbench-originals';
  version: 1;
  complete: true;
  assetPolicy: 'workbench-originals-v1';
  capturedAt: string;
  /** Exact JSON file bytes, emitted once. null means physically absent, not parse failure. */
  metadata: (WorkbenchOriginalFileV1 & { path: 'workbench.json' }) | null;
  /** Project assets only, strictly ascending by path using JS code-unit ordering. */
  files: WorkbenchOriginalFileV1[];
  /** Both totals INCLUDE metadata when present. */
  fileCount: number;
  totalBytes: number;
  /** SHA256 of canonicalManifestDescriptor in workbenchManifest.mjs; not authentication. */
  manifestDigest: string;
}

export interface WorkbenchOriginalsLimits {
  maxFileBytes: number;
  maxTotalBytes: number;
  maxFiles: number;
  maxDirectories: number;
  maxDepth: number;
  maxDurationMs: number;
}
