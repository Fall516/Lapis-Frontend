// The existing JSZip dependency already pins pako 1.x. Only the streaming API used
// by the lazy backup compatibility reader is exposed here.
declare module 'pako' {
  class Inflate {
    constructor(options: { windowBits: number; chunkSize: number });
    err: number;
    ended: boolean;
    strm: { avail_in: number };
    onData: (chunk: Uint8Array) => void;
    push(data: Uint8Array, finish: boolean): boolean;
  }
  const pako: { Inflate: typeof Inflate };
  export default pako;
}
