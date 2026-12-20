// 一三一〇批：空间文件夹与功能注册表对账——新功能自动进所属分组的文件夹，
// 一处通用机制取代旧的逐功能一次性迁移键（ledger/code-terminal/renewals 那三把）。
// 规矩：
// ① 已安置（任一文件夹里 or 桌面独立 a-<id> 格子）的功能不动——尊重用户摆位；
// ② seen 台账记「处理过」的功能：用户此后从文件夹里删掉的不会被回填；
// ③ 首次运行 seen 以「当前已安置」为底，未安置的注册表功能全部补进组夹——
//    这正是用户点名「新加的看不出来」的那批（手腕互动/情绪面板/人格匣子/梦境/关系网/
//    人格空间/机社交/通知/年度报告等 + 未来任何新增）；
// ④ 纯函数零依赖，测试直接喂假数据验证行为。
export function reconcileSpaceFolders(args: {
  folders: Record<string, string[]>;
  /** localStorage 里的 seen 台账；null = 首次运行（以当前已安置为底） */
  seen: string[] | null;
  /** 桌面上独立 App 格子（a-<id>）对应的功能 id——用户拖出来单放的不塞回文件夹 */
  desktopAppIds: ReadonlyArray<string>;
  features: ReadonlyArray<{ id: string; group: string }>;
  groupToFolder: Record<string, string>;
  /** 永不折进文件夹的 id（如 roaming：底栏主标签常驻可见） */
  skipIds?: ReadonlyArray<string>;
}): { folders: Record<string, string[]>; seen: string[]; foldersChanged: boolean } {
  const skip = new Set(args.skipIds || []);
  const placed = new Set<string>(Object.values(args.folders).flat());
  const desktop = new Set(args.desktopAppIds);
  const seen = new Set<string>(Array.isArray(args.seen) ? args.seen : [...placed, ...desktop]);
  const out: Record<string, string[]> = { ...args.folders };
  let foldersChanged = false;
  for (const feature of args.features) {
    if (skip.has(feature.id) || seen.has(feature.id)) continue;
    if (!placed.has(feature.id) && !desktop.has(feature.id)) {
      const folderKey = args.groupToFolder[feature.group];
      if (folderKey) {
        out[folderKey] = [...(out[folderKey] || []), feature.id];
        placed.add(feature.id);
        foldersChanged = true;
      }
    }
    seen.add(feature.id);
  }
  return { folders: out, seen: [...seen], foldersChanged };
}
