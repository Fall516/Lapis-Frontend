export declare const UPLOAD_BLOB_REF_PREFIX: 'pgy-blob:v1;';
export declare const UPLOAD_BLOB_MIMES: readonly string[];
export type UploadBlobRef = { mime: string; sha256: string; bytes: number };
export declare function formatUploadBlobRef(ref: UploadBlobRef): string;
export declare function parseUploadBlobRef(value: unknown): UploadBlobRef | null;
export declare function parseCanonicalImageDataUrl(value: unknown): { mime: string; base64: string } | null;
export declare function encodeBase64(bytes: Uint8Array): string;
export declare function decodeBase64(text: string): Uint8Array;
export declare function mapJsonStrings<T>(value: T, fn: (text: string) => string): T;
export declare function containsUploadBlobRefText(value: unknown): boolean;
export declare function hydrateUploadBlobRefs(
  envelope: any,
  lookup: (sha256: string) => { mime: string; bytes: Uint8Array } | null,
): { ok: true; value: any; count: number } | { ok: false; missing: string[]; invalid?: boolean };
