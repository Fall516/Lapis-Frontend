// 额度详情卡「窗口包袱」格的显示裁决（2026-10-26）。
// 手动同窗压缩成功后、下一条真实回复的官方 usage 落账前，桥接 rec.bag 仍保留
// 整理前旧值（手动路径 cli-bridge/server.mjs 4543 的 decision 字面量没有
// projectedBag，773 行的 rec.bag 改写不会执行）。这间隙里绝不能再把整理前的
// 旧包袱当"现在的上下文长度"显示——按可用证据依次顶替：
//   ① 压缩状态回执捎回的实测 tokens（post-compact usage 已落账时）；
//   ② 桥接预估 compactProjectedBag（自动压缩路径会写；手动路径目前恒 0）；
//   ③ 都没有就如实标"已整理"，旧值只以"整理前"身份保留作参照。
// 下一条真实回复落账后 rec.bag 被实测覆盖、compactAt<lastActiveAt，本视图自动回到实测。

export type WindowBurdenView = {
  tokens: number;
  rounds: number;
  pendingFirstTurn: boolean;
  /** 当前包袱读数早于最近一次同窗整理，属整理前旧值 */
  postCompactPending?: boolean;
  /** 桥接给出的整理后预估包袱（无预估则不填） */
  projectedTokens?: number;
  /** 压缩回执里拿到的整理后实测包袱（post-compact usage，稀有但最真实） */
  measuredTokens?: number;
};

export function formatWindowBurdenWan(tokens: number): string {
  const wan = Math.max(0, tokens) / 10_000;
  const digits = wan >= 100 ? 0 : wan >= 10 ? 1 : 2;
  return `${wan.toFixed(digits).replace(/\.0+$|(?<=\.[0-9])0+$/, '')} 万 token`;
}

export type WindowBurdenCell = { main: string; sub?: string };

export function windowBurdenCellView(burden: WindowBurdenView | undefined | null): WindowBurdenCell {
  if (!burden) return { main: '同步中' };
  if (burden.pendingFirstTurn) return { main: '新窗待首轮' };
  if (burden.postCompactPending) {
    const measured = Math.max(0, Math.floor(Number(burden.measuredTokens) || 0));
    if (measured > 0) return { main: formatWindowBurdenWan(measured), sub: '压缩后实测' };
    const projected = Math.max(0, Math.floor(Number(burden.projectedTokens) || 0));
    if (projected > 0) return { main: `约 ${formatWindowBurdenWan(projected)}`, sub: '整理后预估 · 下一条回复后实测核实' };
    return { main: '已整理', sub: `整理前 ${formatWindowBurdenWan(burden.tokens)} · 包袱实测待下一条回复` };
  }
  return { main: formatWindowBurdenWan(burden.tokens) };
}
