// ===== 向量嵌入（前端侧）——给全角色 pgvector 向量检索用 =====
// 走后端 /api/embed（后端代理硅基流动 bge-m3，密钥留服务器）。检索侧嵌 query、写入侧嵌新记忆都用它。
// 失败一律返回 null → 调用方无缝退回关键词线，绝不因嵌入不可用而拖住/报错。

/** 批量嵌入。成功返回和 texts 等长的向量数组，任何异常/不可用返回 null。 */
export async function embedTexts(texts: string[], timeoutMs = 8000, signal?: AbortSignal): Promise<number[][] | null> {
  const list = (texts || []).map((t) => String(t || '').trim()).filter(Boolean);
  if (!list.length) return null;
  try {
    const r = await fetch('/api/embed', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: list }),
      signal: signal
        ? ((AbortSignal as any).any?.([signal, AbortSignal.timeout(timeoutMs)]) || signal)
        : AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const d = await r.json().catch(() => null);
    const vs = d?.vectors;
    return Array.isArray(vs) && vs.length === list.length ? vs : null;
  } catch { return null; }
}

/** 单条嵌入的便捷封装。 */
export async function embedOne(text: string, timeoutMs = 6000, signal?: AbortSignal): Promise<number[] | null> {
  const vs = await embedTexts([text], timeoutMs, signal);
  return vs ? vs[0] : null;
}

/** number[] → pgvector 字面量字符串 '[0.1,0.2,...]'（PostgREST 传 vector 参数用）。 */
export function toVectorLiteral(vec: number[]): string {
  return '[' + vec.join(',') + ']';
}
