import pako from 'pako';

// 只在原生 gzip 解压不可用时加载。输出直接分段解码，避免完整压缩字节副本及完整
// 解压字节副本；最终 JSON 字符串仍由现有导入接口持有，不宣称已实现流式 JSON 恢复。
export async function readGzipBackupFallback(blob: Blob, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const inflater = new pako.Inflate({ windowBits: 31, chunkSize: 64 * 1024 });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const text: string[] = [];
  inflater.onData = (chunk: Uint8Array) => { text.push(decoder.decode(chunk, { stream: true })); };
  let lastYield = Date.now();
  const inputChunkBytes = 16 * 1024;
  // WebKit 对每次 Blob.arrayBuffer 读取有明显固定开销；有界预读 256 KiB，再按
  // 16 KiB 喂解析器并让行，兼顾文件读取速度与取消响应，不读取整份压缩包。
  const readChunkBytes = 256 * 1024;
  for (let offset = 0; offset < blob.size; offset += readChunkBytes) {
    signal?.throwIfAborted();
    const end = Math.min(blob.size, offset + readChunkBytes);
    const chunk = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
    for (let cursor = 0; cursor < chunk.length; cursor += inputChunkBytes) {
      signal?.throwIfAborted();
      const partEnd = Math.min(chunk.length, cursor + inputChunkBytes);
      // pako 1 的 push(data, true) 会把缺少 gzip 尾的输入也结束为成功，因此始终传 false，
      // 只有解析器真实到达 Z_STREAM_END（含 CRC32/ISIZE 校验）才接受 ended。
      if (!inflater.push(chunk.subarray(cursor, partEnd), false) || inflater.err) throw new Error('Invalid gzip backup');
      if (inflater.ended && (inflater.strm.avail_in > 0 || partEnd < chunk.length || end < blob.size)) {
        // pako 1 只解第一个 member；拒绝附加内容，绝不把前半份备份当完整成功。
        throw new Error('Gzip backup contains additional members or trailing data');
      }
      if (Date.now() - lastYield >= 16) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        lastYield = Date.now();
      }
    }
  }
  if (!inflater.ended || inflater.err) throw new Error('Incomplete gzip backup');
  signal?.throwIfAborted();
  text.push(decoder.decode());
  return text.join('');
}
