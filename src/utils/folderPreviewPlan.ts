// 一三〇〇批·主页 App 文件夹「未点开先看清」预览规划器（用户 08-12 上午真机反馈④：
// "现在只显示最开始设置好的那几个，后来新加进去的功能从外面完全看不出来"）。
// 旧实现 slice(0, lg?6:4) 把超出截断的收纳件整个藏掉——本模块废除截断：
// 给定收纳数量与格子变体，返回"全部小图标都装得下"的网格方案（列数/方块边长/间隙/圆角），
// 数量越多方块越小，最极端把整张功能注册表塞进一格也全员可见。
// 纯函数零依赖：主页 FolderCell 直用；空间页 app 框（一三一〇窗车道）要接同款预览
// 可直接 import 本模块，防止两处各造一套算法。
export type FolderPreviewVariant = 'lg' | 'wide' | 'sm';

export interface FolderPreviewPlan {
  cols: number;
  /** 小方块边长 px */
  box: number;
  /** 方块内图标尺寸 px */
  icon: number;
  /** 网格间隙 px */
  gap: number;
  /** 方块圆角 px */
  radius: number;
}

// 每档 [数量上限, 列数, 方块边长, 间隙]。预算按基准视口格内可用面积实算（契约测试逐档核）：
// sm(1×1)≈62×44 / wide(2×1)≈138×44 / lg(2×2)≈140×106；620 矮屏由 CSS 对整个预览网格
// 统一缩放兜底（.home-folder-preview-grid）。首档与旧观感逐像素相同=默认三四件的老用户零变化。
const TIERS: Record<FolderPreviewVariant, Array<[number, number, number, number]>> = {
  sm: [
    [4, 2, 19, 4],
    [6, 3, 14, 3],
    [9, 3, 12, 3],
    [12, 4, 12, 2],
    [16, 4, 10, 1],
    [20, 5, 9, 1],
    [Infinity, 8, 6, 1],
  ],
  wide: [
    [8, 4, 19, 4],
    [10, 5, 19, 4],
    [12, 6, 19, 3],
    [18, 6, 13, 2],
    [24, 8, 13, 2],
    [32, 8, 10, 1],
    [Infinity, 11, 8, 1],
  ],
  lg: [
    [9, 3, 24, 6],
    [12, 4, 24, 5],
    [16, 4, 22, 4],
    [20, 5, 20, 4],
    [25, 5, 18, 3],
    [30, 6, 16, 3],
    [Infinity, 7, 13, 1],
  ],
};

export function planFolderPreview(count: number, variant: FolderPreviewVariant): FolderPreviewPlan {
  const tiers = TIERS[variant];
  const [, cols, box, gap] = tiers.find(([max]) => count <= max) ?? tiers[tiers.length - 1];
  return {
    cols,
    box,
    gap,
    icon: Math.max(4, Math.round(box * 0.5)),
    radius: Math.min(8, Math.max(2, Math.round(box / 3))),
  };
}
