export type LargeUploadStatus = 'channel' | 'pending-step2' | 'watch';
export type LargeUploadSendPoint = { path: string; file: string; status: LargeUploadStatus; note: string };
export declare const LARGE_BODY_BYTES: number;
export declare const LARGE_UPLOAD_SEND_POINTS: readonly LargeUploadSendPoint[];
export declare function largeUploadStatusOf(path: string): LargeUploadStatus | 'upload-channel' | 'unregistered';
