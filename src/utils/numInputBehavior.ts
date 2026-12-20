// 数字输入框失焦提交的统一判定（二〇二六〇九一一批补强）。
// 聚焦期间允许随时删空、允许中间态；失焦时只有填了有效数字才返回提交值；
// 留空或非法一律返回 null——由调用方回退显示旧值并轻提示，绝不改用户已保存数值。
export interface NumInputBlurResult {
  value: number;
}

export function resolveNumInputBlur(raw: string | null): NumInputBlurResult | null {
  const s = String(raw ?? '').trim();
  if (s === '') return null;
  const value = Number(s);
  if (!Number.isFinite(value)) return null;
  return { value };
}
