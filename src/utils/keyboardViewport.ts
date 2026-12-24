export type KeyboardViewportInput = {
  baselineHeight: number;
  layoutHeight: number;
  visualHeight: number;
  visualOffsetTop?: number;
  /**
   * 第七八〇批：composer 定位父容器（.chat-page-stage）的实测底边（viewport 坐标，
   * getBoundingClientRect().bottom）。键盘期 WebKit 可能用「文档滚动 / 内层
   * overflow:hidden 容器被 UA 滚动 / 盒子平移」任一机制把页面整体上顶——三种机制
   * 都不改 visualViewport.offsetTop，旧公式 layoutHeight-visibleBottom 便把输入卡
   * 多抬了整段位移量（真机截图：输入框与键盘间 ~110pt 大缝）。锚定实测舞台底边后，
   * 无论哪种位移机制，输入卡都贴回键盘上缘；页面没被位移时 stageBottom 数值上
   * 恒等于 layoutHeight，行为与旧公式逐像素一致。不传即回退旧公式。
   */
  stageBottom?: number;
};

export type KeyboardViewportState = {
  keyboardOpen: boolean;
  keyboardInset: number;
  layoutHeight: number;
  nextBaselineHeight: number;
  visibleBottom: number;
};

export type KeyboardViewportBaselineInput = {
  baselineHeight: number;
  baselineWidth: number;
  layoutHeight: number;
  layoutWidth: number;
  visualHeight: number;
  visualOffsetTop?: number;
};

export type KeyboardViewportBaseline = {
  baselineHeight: number;
  baselineWidth: number;
};

export type KeyboardViewportPanInput = {
  visualOffsetTop?: number;
  bodyTop?: number;
  appTop?: number;
  baselineHeight: number;
};

export type KeyboardWallpaperPanInput = {
  frozenPan: number;
  measuredPan: number;
  keyboardOpen: boolean;
  viewportSettled: boolean;
  keyboardStateChanged: boolean;
};

export type KeyboardCanvasHeightInput = {
  baselineHeight: number;
  layoutWidth: number;
  screenHeight?: number;
  screenWidth?: number;
  /** Deepest physically visible document row right now: visualViewport.offsetTop + height (or innerHeight). */
  visibleBottom?: number;
  /** Latched upward document/box pan while the keyboard owns the viewport (0 when the page boxes sit at y=0). */
  viewportPan?: number;
};

const KEYBOARD_THRESHOLD_PX = 120;
const ORIENTATION_WIDTH_DELTA_PX = 48;

/**
 * iOS standalone mode can leave the home-indicator row outside innerHeight
 * after the first keyboard cycle. A wallpaper sized only from the layout
 * viewport then ends above that row and the html fallback starts a second
 * `cover` crop. Extend the one real chat canvas to screen.height only on a
 * phone-sized, width-aligned viewport; desktop screens and rotated stale screen
 * metrics stay on the observed layout baseline.
 *
 * Batch 621: none of the baseline/screen heuristics may leave the canvas above
 * the row the user can physically see. When iOS hands over a collapsed baseline
 * (keyboard already up during sampling) or moves the page boxes upward for the
 * caret, the pixels between the composer and the keyboard used to fall outside
 * the canvas and exposed the solid html chrome color. The canvas now never ends
 * above `visibleBottom + viewportPan`; with truthful signals this floor equals
 * the baseline, so the resting crop is unchanged.
 */
export function resolveKeyboardCanvasHeight(input: KeyboardCanvasHeightInput): number {
  const baselineHeight = Math.max(1, Math.round(input.baselineHeight || 0));
  const layoutWidth = Math.max(0, Math.round(input.layoutWidth || 0));
  const screenHeight = Math.max(0, Math.round(input.screenHeight || 0));
  const screenWidth = Math.max(0, Math.round(input.screenWidth || 0));
  const widthAligned = layoutWidth > 0 && screenWidth > 0 && Math.abs(layoutWidth - screenWidth) <= 8;
  const extraHeight = screenHeight - baselineHeight;
  const extended = widthAligned && extraHeight > 0 && extraHeight <= 180
    ? screenHeight
    : baselineHeight;
  const physicalFloor = Math.round(Math.max(0, input.visibleBottom || 0) + Math.max(0, input.viewportPan || 0));
  return Math.max(extended, physicalFloor);
}

/**
 * WebKit may report a positive visualViewport.offsetTop after the keyboard has
 * already settled even though the real page boxes are still at y=0. Treating
 * that value alone as physical page pan moves the whole chat down by one safe
 * area. A correction is allowed only when an untransformed page box also proves
 * that the document was moved upward; offsetTop may then refine its magnitude.
 */
export function measureKeyboardViewportPan(input: KeyboardViewportPanInput): number {
  const boxPan = Math.max(
    0,
    Math.round(-(input.bodyTop || 0)),
    Math.round(-(input.appTop || 0)),
  );
  const visualPan = Math.max(0, Math.round(input.visualOffsetTop || 0));
  const measured = boxPan >= 2 ? Math.max(boxPan, visualPan) : 0;
  const cap = Math.max(0, Math.min(180, Math.round((input.baselineHeight || 0) * 0.28)));
  return Math.min(measured, cap);
}

/**
 * The wallpaper crop and pixel origin are one visual surface. WebKit reports
 * several contradictory pan samples while opening and closing the keyboard;
 * applying those samples to background-position makes the image twitch even
 * when its cover size is already frozen. Hold the previous origin across the
 * entire focus/blur episode. The only callers allowed to change it are the
 * explicit outer-viewport recovery and route cleanup paths.
 */
export function resolveKeyboardWallpaperPan(input: KeyboardWallpaperPanInput): number {
  const frozen = Math.max(0, Math.round(input.frozenPan || 0));
  // Keep the geometry arguments in the contract so the caller cannot
  // accidentally substitute a live transition sample in the future.
  void input.keyboardOpen;
  void input.viewportSettled;
  void input.keyboardStateChanged;
  void input.measuredPan;
  return frozen;
}

/**
 * iOS can report a still-shrunken viewport after blur has already removed the
 * keyboard class. Keep the last known full height through that transient; a
 * real orientation change is the one case that intentionally replaces it.
 */
export function retainKeyboardViewportBaseline(input: KeyboardViewportBaselineInput): KeyboardViewportBaseline {
  const observedHeight = Math.max(
    0,
    Math.round(input.layoutHeight || 0),
    Math.round((input.visualHeight || 0) + Math.max(0, input.visualOffsetTop || 0)),
  );
  const observedWidth = Math.max(0, Math.round(input.layoutWidth || 0));
  const previousHeight = Math.max(0, Math.round(input.baselineHeight || 0));
  const previousWidth = Math.max(0, Math.round(input.baselineWidth || 0));
  const orientationChanged = observedWidth > 0
    && previousWidth > 0
    && Math.abs(observedWidth - previousWidth) >= ORIENTATION_WIDTH_DELTA_PX;

  return {
    baselineHeight: !previousHeight || orientationChanged || observedHeight >= previousHeight
      ? observedHeight
      : previousHeight,
    baselineWidth: observedWidth || previousWidth,
  };
}

export type ShrunkKeyboardWorldInput = {
  keyboardOpen: boolean;
  viewportSettled: boolean;
  keyboardStateChanged: boolean;
  /** 当刻 window.innerHeight（布局视口高）。 */
  layoutHeight: number;
  /**
   * 五三九〇批：同帧 resolveKeyboardViewport 算出的 visibleBottom
   * ＝min(layoutHeight, visualViewport.offsetTop + visualViewport.height)
   * ＝键盘顶沿，也正是 composer 抬升量（keyboardInset）锚的同一把尺。
   * 缺席＝旧调用，壳高回退 layoutHeight（四五一〇原行为，零回归）。
   */
  visibleBottom?: number;
  /**
   * 五五五〇批：当帧 visualViewport.height。缺席＝旧调用。低于基线 45% 的
   * 谎言帧（01:34Z vh=193）不许拿 vt+vh 当键盘顶沿去箍壳——加上 offsetTop 后
   * 490 看起来可信，壳被箍成一条，composer 贴壳底＝飞到状态栏。
   */
  visualHeight?: number;
  /** retainKeyboardViewportBaseline 保住的无键盘满高基线。 */
  baselineHeight: number;
  /** 主屏 PWA（display-mode: standalone / navigator.standalone）。无浏览器工具栏
   *  ＝ih 塌陷没有无害解释，门槛可以更低。缺席按浏览器模式保守处理。 */
  standalone?: boolean;
};

/**
 * 四五一〇批：收缩世界门。0813 真机双账实锤（无参包 index-dZWflOtE：10:48:54Z
 * open-gap inset=0 vt=435 ds=435 vh=ih=377 → 10:48:55Z open-input-lost-late ib=372，
 * 4240 探针裁决口径＝常驻双重补偿坐实、输入件出屏方向在可视带上方＝内容被多顶）：
 * iOS 26 standalone 无需 meta 邀请也会在键盘期把布局视口（ICB）收缩整键盘高，
 * 而壳链 html/body/#root 的 100dvh 不跟随（哨兵实测 shell=812 vp=377）——html 因此
 * 重新获得 435px 可卷量程（三六九〇把 body 以下全 clip 了，唯 html 按设计保持
 * hidden 作一〇三〇杠杆），UA 为露光标卷的正是它；开态闩随之只涨不落、画布加高
 * 维持量程＝正反馈回路（《移交-键盘世界二象性-20260813》三节）。
 * 门开＝稳定帧实测布局视口比基线塌陷越过门槛（overlay 世界 ih 恒等基线永不中＝旧世界
 * 零扰动 by construction）。门槛分模式（四七七〇批，真机 11:47Z 实锤 95px 部分收缩在
 * 旧一刀切 120 下漏网——iOS 的收缩量是连续谱 95/311/414/435，不只满键盘高）：
 * standalone（主屏 PWA，无浏览器工具栏＝ih 塌陷没有无害解释）48；浏览器模式 80
 * （Safari 工具栏展开/收纳差实测 ~62，护栏必须 >62 防误箍，62→80 留 18px 余量）。
 * ChatWindow 据此把壳高箍到收缩后的 ICB：量程物理消失、UA 无处卷、composer 天然贴
 * 键盘顶——这正是 resizes-content 世界的原生正确形态。inset=0 在此世界本来就是对的
 * （frost2500 档判别成立），闩/画布/kbPad 机械一律不动，壳缩后它们自然归位。
 *
 * 五三三〇批（solrfix0813 亡窗遗稿）→五三九〇批（kbheir0813 代完）复发裁决：
 * 14:32Z 真机「浅收缩」ih=717、vh=377、vt=95、gw=1、kb=435、gap=150、迟发探针
 * ib=617。门开了，壳却箍在 717——而键盘顶沿只在 472：壳底比键盘顶低 245px，
 * composer 贴壳底＝沉进键盘（用户「打完字又跑到最底端被键盘遮住」），同时 812 的
 * dvh 壳链与 717 的 ICB 之间那 95px 可卷量程还在，UA 为露光标把它卷光＝顶栏与背景
 * 一起滚出屏（用户「一打开就飞到顶端、连背景图都看不见」）。两症同一个算错的数。
 *
 * 病根一句话：**壳高与 composer 抬升量此前不是同一把尺**。composer 自七八〇批起
 * 锚 visibleBottom＝min(ih, vt+vh)（真键盘顶沿），四五一〇的壳高却锚 ih；满收缩世界
 * 里 ih≡visibleBottom，两把尺偶然相等，历次验收都在满收缩帧上过关，浅收缩帧一来
 * 就分叉——这正是本病「修好又复发」十余轮的机械原因。
 * 修法：门开后壳高改取同帧 visibleBottom（唯一新尺子＝没有新尺子，封印增补②
 * 「禁往壳链加第二个高度来源」照此解读：不引 raw visualViewport，只借已有共用值）。
 * 壳箍到键盘顶沿后：可卷量程 = 壳高−ICB ≤ 0＝物理消失，UA 无处可卷、浏览器自己把
 * 那 95px 平移退回去（不必和 UA 抢滚动，五七二拉锯教训不复现），composer 天然贴键盘。
 *
 * 谎言帧地板（三〇四〇同族防波堤）：WebKit 停摆时会把 vh=149（18% 基线）这种生理
 * 不可能几何当稳定帧交出。壳高不设防就会被箍成 149px＝整屏塌成一条。故 visibleBottom
 * 低于基线 SHRUNK_WORLD_MIN_VISIBLE_RATIO 的一律不信、回退 ih（旧行为，至多不治不
 * 添乱）；比例是三〇四〇「键盘不可能超基线 55%」的补集，两常量由契约钉住不许分叉。
 *
 * 打开翻转帧若收缩签名已经成立也必须立即挂门，不能先摘门再等 96ms——否则这一个空窗
 * 足够 UA 为露光标把整页卷走，正是用户看到的「输入框先飞顶端」。
 */
export const SHRUNK_WORLD_GAP_STANDALONE_PX = 48;
export const SHRUNK_WORLD_GAP_BROWSER_PX = 80;
/** 键盘顶沿可信下限＝基线×本值（三〇四〇批 0.55 生理上限的补集，两者之和恒为 1）。 */
export const SHRUNK_WORLD_MIN_VISIBLE_RATIO = 0.45;

export function resolveShrunkKeyboardWorld(input: ShrunkKeyboardWorldInput): { shrunk: boolean; shellHeight: number } {
  const layout = Math.max(0, Math.round(input.layoutHeight || 0));
  const baseline = Math.max(0, Math.round(input.baselineHeight || 0));
  // 打开翻转帧允许抢先挂门；普通动画连发帧仍保持现状，关闭翻转帧仍立即摘门。
  if (!input.keyboardOpen || (!input.viewportSettled && !input.keyboardStateChanged)) {
    return { shrunk: false, shellHeight: 0 };
  }
  // 基线不可信（首采样未成/横屏小窗）不动手——宁可保持旧世界也不误箍。
  if (baseline < 400 || layout <= 0) return { shrunk: false, shellHeight: 0 };
  const gate = input.standalone === true ? SHRUNK_WORLD_GAP_STANDALONE_PX : SHRUNK_WORLD_GAP_BROWSER_PX;
  if (baseline - layout < gate) return { shrunk: false, shellHeight: 0 };
  // 键盘顶沿（同帧共用尺）可信才据以箍壳；缺席/谎言帧一律回退 ih＝四五一〇原行为。
  const visibleBottom = Math.max(0, Math.round(input.visibleBottom || 0));
  const visualHeight = Math.max(0, Math.round(input.visualHeight || 0));
  const trustFloor = Math.round(baseline * SHRUNK_WORLD_MIN_VISIBLE_RATIO);
  const heightTrusted = visualHeight <= 0 || visualHeight >= trustFloor;
  return {
    shrunk: true,
    shellHeight: heightTrusted && visibleBottom >= trustFloor ? Math.min(layout, visibleBottom) : layout,
  };
}

/**
 * 第五八八批：iOS 收起键盘后经常把整个文档面卡在"向上平移"的状态（body/app 盒子的
 * getBoundingClientRect().top 为负、window.scrollTop 却读 0）。表现为：整页向上错位、
 * 屏幕底部露出一条 html chrome 实色带，而且是文档级状态——切到任何页面都跟着。
 * 以前只让唯一壁纸画布补偿像素原点（前景故意不再二次 transform，见五八三批契约），
 * 平移本体从没被收回。这里做一次性外层视口归零：只在键盘已关闭、几何已稳定后调用，
 * 绝不挂在滚动回调里循环触发（五七二批"纠偏滚动循环"的教训仍然有效）。
 */
/**
 * 一〇一七批·B6 诊断计数口：kbFlightTimeline.ts 装载时在 globalThis 挂计数函数，这里只软调用。
 * 本文件刻意零 import（多份测试把它整文件丢进 vm 沙箱执行），所以不直接 import 诊断模块。
 */
function noteViewportActionForDiagnostics(kind: 'restore' | 'reclamp'): void {
  try {
    (globalThis as { __pgyKbViewportAction?: (k: 'restore' | 'reclamp') => void }).__pgyKbViewportAction?.(kind);
  } catch { /* 诊断层静默 */ }
}

export function restoreOuterViewportPan(): void {
  noteViewportActionForDiagnostics('restore'); // 一〇一七 B6 诊断：只计数
  try {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
    // 七八〇批：iOS「露光标」的 UA 滚动可以落在 overflow:hidden 的内层容器上
    // （程序化滚动不受 overflow:hidden 限制）。.app-content-shell 是全部页面共用的
    // 包装层，残留在它身上的 scrollTop 正是"收起键盘后整页上移、切到哪页空白都
    // 跟着"的形态之一——window/html/body 三处归零全摸不到它。这里一并收回；
    // 容器不可滚或已在 0 时是无害空操作。
    const innerPanHosts = document.querySelectorAll<HTMLElement>('.app-content-shell, #root, .app-shell');
    innerPanHosts.forEach((host) => { if (host.scrollTop) host.scrollTop = 0; });
  } catch { /* 老版 WebKit scrollTo 抛错就跳过，下一次稳定采样还会再试 */ }
}

export type VisualOnlyViewportResidualInput = {
  visualOffsetTop?: number;
  /** Upward shift of the untransformed page boxes (body/.app-shell), ≥0. */
  boxPan?: number;
  /** Real document scroll offset (scrollingElement/documentElement/body max), ≥0. */
  docScrollTop?: number;
};

/**
 * 第一〇三〇批：「纯视觉残留」＝visualViewport.offsetTop 卡在 ≥2px，而盒子与所有
 * 滚动读数全部在原位。这是 iOS 独立模式的经典卡死形态（六九〇批②、九一〇批"几何
 * 自相矛盾"状态的真身）：整块网页画布被合成器上移，顶部横栏滑进系统状态区下面、
 * 底部露出一条 html chrome 实色带，且是文档级状态——切到哪个页面都跟着。
 * 关键盲点：这个状态下文档根本没有可收回的滚动量——scrollTo(0,0)/scrollTop=0 全部
 * 是空操作，restoreOuterViewportPan() 名义上"归零"实际什么都没发生，这正是历轮
 * 修复在真机上"收不回去"的机械原因。命中本判定时必须改走
 * forceVisualViewportReclamp() 强制视口重钳制。
 */
export function isVisualOnlyViewportResidual(input: VisualOnlyViewportResidualInput): boolean {
  const visualOffsetTop = Math.max(0, Math.round(input.visualOffsetTop || 0));
  const boxPan = Math.max(0, Math.round(input.boxPan || 0));
  const docScrollTop = Math.max(0, Math.round(input.docScrollTop || 0));
  return visualOffsetTop >= 2 && boxPan < 2 && docScrollTop < 1;
}

/**
 * 第一〇三〇批：强制 WebKit 重新钳制视觉视口。给根元素临时 2px 的真实可滚动溢出，
 * 做一次真实滚动往返（0→2→0），随后立刻还原——真实滚动偏移的变化会迫使合成器
 * 重新计算视觉视口相对布局视口的位置，卡死的 offsetTop 随之收敛。全程同步完成、
 * 不跨帧，不产生可见抖动；根元素 overflow 即便被 kb-open/scroll-lock 钉成 hidden，
 * 程序化的视口滚动依然生效（hidden 只禁用户滚动）。只允许在稳定采样帧、且
 * isVisualOnlyViewportResidual 命中（普通 scrollTo 确定无效）时调用，
 * 不进滚动回调，不构成纠偏循环（五七二批教训仍然有效）。
 */
export function forceVisualViewportReclamp(): void {
  noteViewportActionForDiagnostics('reclamp'); // 一〇一七 B6 诊断：只计数
  try {
    const root = document.documentElement;
    const previousMinHeight = root.style.minHeight;
    root.style.minHeight = 'calc(100% + 2px)';
    void root.offsetHeight;
    window.scrollTo(0, 2);
    window.scrollTo(0, 0);
    root.style.minHeight = previousMinHeight;
    void root.offsetHeight;
    window.scrollTo(0, 0);
  } catch { /* 老版 WebKit 抛错就跳过，下一次稳定采样还会再试 */ }
}

export type OuterViewportPanRestoreInput = {
  keyboardOpen: boolean;
  layoutHeight: number;
  visualHeight: number;
  visualOffsetTop?: number;
  /** Upward shift of the untransformed page boxes (body/.app-shell), ≥0. */
  boxPan?: number;
  /** Real document scroll offset (scrollingElement/documentElement/body max), ≥0. */
  docScrollTop?: number;
  /**
   * 五四二〇批：本帧收缩世界门是否已箍上壳（kb-shrunk-world 在场）。门开＝壳高已等于
   * 键盘顶沿＝可视带里内容刚好放得下，**此时任何平移都不可能是「UA 为露光标」的功能性
   * 滚动**（没有需要露的东西了），只可能是箍壳之前那一笔遗留位移。故开态拒收规则在
   * 门开时解除。缺席＝旧调用，语义与九一〇原样。
   */
  shrunkWorld?: boolean;
};

/**
 * 第六九〇批：五八八批的关闭态归零只认「盒子平移≥2」，真机还剩两个洞：
 * ① 键盘开着时布局视口已完整收缩、视觉视口却带着残留 offsetTop——整页被抬高一条带，
 *    输入卡悬在键盘上方（用户截图一的大缝）；② 收起后 WebKit 只留 offsetTop、盒子读 0
 *    （纯视觉平移，iOS 独立模式经典卡死形态），boxPan 门槛让归零永不触发（截图二的
 *    "如影随形"上移）。本函数是唯一的归零判定口：
 * - 关闭态：文档真滚动≥1、视觉残留≥2、盒子平移≥2，任一命中就该归零。
 * - 打开态：只有布局视口已完整收缩（layout≈visual，平移纯属残留）才归零；部分收缩时
 *   的平移是 UA 为露出光标做的功能性滚动，收回会拉锯（五七二批教训）——那条路已由
 *   kbPad 数学把输入卡贴在 visibleBottom 上，不需要也不允许归零。
 * 判定与执行分离：执行仍是 restoreOuterViewportPan()（幂等，几何已归位时是空操作），
 * 且只允许在稳定采样帧调用，绝不进滚动回调。
 *
 * 第九一〇批（用户加急：打开输入框三段抽搐"顶起来→往下跳→再往上弹"+打字全程弹跳）：
 * 开态归零进一步收窄到「纯视觉残留」——只有 offsetTop≥2 且盒子/文档滚动全在原位才收。
 * 布局完整收缩 + offsetTop>0 + 盒子在位 ⇒ visual 底边越过 layout 底边＝几何上自相矛盾，
 * 只能是 WebKit 卡住的陈旧状态，收回绝对安全（六九〇悬带修复的真身，保留）。
 * 反之文档滚动/容器滚动/盒子平移在键盘开着时都可能是 UA 露光标的功能性动作——七八〇批
 * 实锤过 UA 滚动会落在 overflow:hidden 的共享容器上，布局完整收缩时同样会发生；开态收它
 * 就是拉锯振荡的根源（收回→UA 再顶→再收回…每敲一键都可能重燃）。这些形态的显示层贴合
 * 已由七八〇 stageBottom 舞台锚定兜住，残留本体等键盘关闭后由关闭态归零（五八八）收回。
 */
export function shouldRestoreOuterViewportPan(input: OuterViewportPanRestoreInput): boolean {
  const docScrollTop = Math.max(0, Math.round(input.docScrollTop || 0));
  const visualOffsetTop = Math.max(0, Math.round(input.visualOffsetTop || 0));
  const boxPan = Math.max(0, Math.round(input.boxPan || 0));
  const panned = docScrollTop >= 1 || visualOffsetTop >= 2 || boxPan >= 2;
  if (!panned) return false;
  if (!input.keyboardOpen) return true;
  // 五四二〇批（用户 18:5x 实拍+遥测 vt=bp=ds=373 / ib=61 / sh=439 / gap=-746）：收缩世界
  // 门开着时整页被顶上去一个键盘高、composer 飞到状态栏底下、露出大片方案底色。九一〇
  // 把开态平移一律当「UA 露光标的功能性滚动」拒收——那条判断只对旧世界成立：门开后壳高
  // ≡键盘顶沿，可视带里内容本来就放得下，没有任何东西需要「露」，这笔平移纯属箍壳前的
  // 遗留位移，必须收回。收回仍走原执行路（幂等、稳定帧、每会话一发、三振熔断），零拉锯。
  if (input.shrunkWorld === true) return true;
  if (docScrollTop >= 1 || boxPan >= 2) return false;
  const layoutHeight = Math.max(0, Math.round(input.layoutHeight || 0));
  const visualHeight = Math.max(0, Math.round(input.visualHeight || 0));
  return layoutHeight > 0 && visualHeight > 0 && layoutHeight - visualHeight <= 1;
}

export type KeyboardInsetCommitInput = {
  keyboardStateChanged: boolean;
  keyboardOpen: boolean;
  viewportSettled: boolean;
};

/**
 * 开态 resize 连发帧仍不搬 composer；但键盘第一次被可靠识别出来的翻转帧必须立即
 * 提交。旧逻辑多等 96ms，iOS 已经先完成 ICB/visualViewport 位移，输入框仍拿关闭态
 * 的导航留位，静默计时到点才突然换坐标——这正是点击输入框后的最后一下抽动。
 *
 * 调用方的 isTrustedOpenKeyboardGeometry 仍在本闸外拦截 vh=193 等生理不可能帧，
 * 所以这里只提前健康翻转帧；普通动画连发帧不提交，稳定帧再用最终值校准一次。
 */
export function shouldCommitKeyboardInset(input: KeyboardInsetCommitInput): boolean {
  if (!input.keyboardOpen) return true;
  return input.keyboardStateChanged || input.viewportSettled;
}

export type ComposerScreenInsetInput = {
  layoutHeight: number;
  visualHeight: number;
  visualOffsetTop?: number;
};

/**
 * 五五五〇批：composer 在屏幕上的 bottom（position:fixed 用）。
 * 公式 = innerHeight − visualViewport.height − offsetTop，与舞台是否被 UA 平移无关。
 * 01:34Z 真机：inset=0 贴在被顶高 297px 的壳底 → gap=-501（飞到状态栏一带），
 * 随后 5420 收回平移整页下落＝「上下跳」的下半段。fixed + 本公式后，文档平移不再
 * 带动输入框；overlay 812/377/0 → 435，满收缩 377/377/0 → 0，浅收缩+平移
 * 812/422/297 → 93，混合帧 515/422/297 → -204（负值=往键盘方向探出布局视口，
 * 允许，调用方 padding 另取 max(0, …)）。
 */
export function resolveComposerScreenInset(input: ComposerScreenInsetInput): number {
  const layoutHeight = Math.round(input.layoutHeight || 0);
  const visualHeight = Math.round(input.visualHeight || 0);
  const visualOffsetTop = Math.max(0, Math.round(input.visualOffsetTop || 0));
  if (layoutHeight <= 0 || visualHeight <= 0) return 0;
  return layoutHeight - visualHeight - visualOffsetTop;
}

/**
 * 输入框的可见底距。普通收缩世界的壳底就是键盘顶沿，使用 0；混合动画帧
 * (layoutHeight !== visualHeight) 算出的负数不能交给 CSS——真机已证明会把 portal 输入框
 * 推出可见区域。
 *
 * 八二五〇回滚证据：ih=vh=439、vt=373 时黑匣子的 gap=-373 来自把 fixed 元素的
 * getBoundingClientRect 坐标与 visualViewport.offsetTop 再相加，不能据此反推 CSS bottom。
 * iOS 的 fixed 元素随可见视口变化。完整收缩时壳底已到键盘顶沿，inset 为 0；
 * 部分收缩时仍需补 layoutHeight - visualHeight，避免恢复后的首帧把 composer 留在键盘下。
 * 不使用 offsetTop 做第二次补偿；overlay 世界继续使用屏幕公式。此函数不会向 CSS bottom
 * 交付负值。
 */
export function resolveVisibleComposerInset(input: ComposerScreenInsetInput & { shrunkWorld: boolean }): number {
  // During partial shrink the fixed composer still needs the remaining
  // layout-to-visual gap. Full shrink naturally resolves to zero.
  return input.shrunkWorld
    ? Math.max(0, Math.round(input.layoutHeight || 0) - Math.round(input.visualHeight || 0))
    : Math.max(0, resolveComposerScreenInset(input));
}

/** 开态几何是否可信：vh 不低于基线 45%（三〇四〇谎言帧的补集）。混合帧（vt+vh>ih）仍可信——那正是 screen inset 公式要接住的形态。 */
export function isTrustedOpenKeyboardGeometry(input: {
  baselineHeight: number;
  visualHeight: number;
}): boolean {
  const baseline = Math.max(0, Math.round(input.baselineHeight || 0));
  const visualHeight = Math.max(0, Math.round(input.visualHeight || 0));
  if (baseline < 400 || visualHeight <= 0) return false;
  return visualHeight >= Math.round(baseline * SHRUNK_WORLD_MIN_VISIBLE_RATIO);
}

/**
 * 五七九〇批：真机确认即使等到开态静默帧，外层视口归零仍会触发整页上移、回落和
 * 输入框迟到。键盘开着时因此一律不碰浏览器的滚动补偿；只在键盘真正关闭后收残留。
 */
export function shouldAllowOuterRestoreNow(input: { keyboardOpen: boolean; viewportSettled: boolean }): boolean {
  // 五七九〇批：用户真机裁决开态归零不可见。即使已静默 96ms，
  // scrollTo / viewport reclamp 仍会把整页先拉上去、再落下来，输入框只能
  // 等动画全部停下才出现。开态从此一律不主动收视口；舞台锚定和
  // fixed composer 负责当前显示，残留位移只在键盘真正关闭后归零。
  void input.viewportSettled;
  return !input.keyboardOpen;
}

/**
 * 五五〇〇批：投机抬升整族拔除（用户 20:4x 当面推翻二四〇〇/一二八〇/一四五〇的立论）。
 * 用户原话：「即便我就是用的这个输入法，之前也不是这种输入框会上下跳来跳去的情况，
 * 这个输入框会刚刚好出现在最贴近的位置，而不是会和其他的东西重合」——定性因此翻转：
 * 上下跳不是第三方输入法（搜狗工具栏）带来的外因，而是本项目 0813 自己加进来的三件
 * 投机机械造成的回归。同一台设备同一个输入法上「以前不跳」是本批唯一需要的证据。
 * 三件连坐拔除，各自的理由独立且可机械证伪：
 * ① 一二八〇 resolveFlipCommitInset（翻转帧骑上一会话记忆，取 max(实测, 记忆)）：
 *    记忆与当刻世界一旦不同，max 就把 composer 送到不属于本帧的高度，稳定帧再拿实测
 *    把它拽回来＝肉眼一次「上去又下来」。而世界差异在这台设备上是常态：四七七〇已实证
 *    iOS 收缩量是连续谱（95/311/414/435），浅收缩/满收缩/overlay 在会话间轮换，记忆
 *    却只有一个数。三〇四〇的「已平移帧不骑记忆」只堵住了平移这一条岔路，世界错配
 *    那条堵不住——这正是本病「修好又复发」十余轮里最后一条没被识别的岔路。
 * ② 二四〇〇 resolveFocusPreLiftInset（pointerdown/focus 瞬间按记忆一步预抬）：除继承
 *    ①的世界错配外，另有一条独立的致命副作用，见 ChatWindow 拔除点注释——预抬会在
 *    pointerdown 与点击命中测试之间把 textarea 从手指底下搬走，第一次点击因此根本落不
 *    到输入框上（键盘不弹、1700ms 后自己落回，必须点第二次）。用户三段口述「飞很高→
 *    键盘不出来→掉回去→再点一次才出来」逐段对上，无一段需要输入法参与解释。
 * ③ 一四五〇 记忆持久化与 二四〇〇 shouldDropFlipInsetMemory（跨会话记忆与作废护栏）：
 *    ①②拔掉后记忆无人消费、护栏亦无对象，留着只会诱后窗再接一条投机线。
 * 自此 composer 抬升只有一把尺、一条链：resolveKeyboardViewport 的实测 inset →
 * 三〇四〇生理防波堤（纯防御性钳制，保留）→ 七一〇提交闸 → CSS 220ms 过渡。
 * 【后窗红线】禁再引入任何「按记忆或预测提前搬动 composer」的机械：键盘几何只许读，
 * 不许猜；尤其禁在 pointerdown/focus 这类「点击尚未完成」的时机改 composer 位置。
 */

export type PanHostScrollTargetInput = {
  isDocumentTarget: boolean;
  id?: string;
  className?: string;
};

/**
 * 二四〇〇批：捕获阶段全局 scroll 事件的宿主过滤器。UA 露光标滚动可以落在共享
 * 包装层（.app-shell/.app-content-shell/#root/文档，七八〇批实锤）上，而这种内层
 * 滚动不派发任何 visualViewport/window 事件——落在两次稳定采样之间就成了永远
 * 无人复查的位移（整页上移滞留、画布高度没人补＝缝隙露纯色的最后一条暗道）。
 * scroll 事件不冒泡但捕获阶段可全局听到；清单与 restoreOuterViewportPan 执行
 * 清单同族，聊天气泡列表等页面内滚动容器一律不入清单（用户滚动零打扰）。
 */
export function isPanHostScrollTarget(input: PanHostScrollTargetInput): boolean {
  if (input.isDocumentTarget) return true;
  if ((input.id || '') === 'root') return true;
  const classNames = ` ${input.className || ''} `;
  return classNames.includes(' app-shell ') || classNames.includes(' app-content-shell ');
}

/**
 * The keyboard only needs to move the composer by the gap left after the browser
 * has resized its layout viewport. This makes full, partial and absent native
 * resizing converge on the same visual viewport bottom.
 */
export function resolveKeyboardViewport(input: KeyboardViewportInput): KeyboardViewportState {
  const layoutHeight = Math.max(0, Math.round(input.layoutHeight || 0));
  const visualBottom = Math.max(0, Math.round((input.visualHeight || 0) + Math.max(0, input.visualOffsetTop || 0)));
  // On a repeated iOS focus, WebKit can shrink window.innerHeight one frame
  // before visualViewport.height changes. The composer cannot extend below
  // either viewport, so use their shared lower edge until both values settle.
  const visibleBottom = layoutHeight > 0 && visualBottom > 0
    ? Math.min(layoutHeight, visualBottom)
    : Math.max(layoutHeight, visualBottom);
  const fullHeight = Math.max(0, Math.round(input.baselineHeight || 0), layoutHeight, visualBottom);
  const keyboardOpen = fullHeight - visibleBottom > KEYBOARD_THRESHOLD_PX;
  // 七八〇批：composer 的抬升量以它真正的定位父容器实测底边为锚（见 stageBottom 注释）。
  // 页面被 WebKit 上顶时 stageBottom < layoutHeight，多顶多少就少抬多少，缝隙归零；
  // 未传或量到非法值时锚回 layoutHeight＝旧公式原样。
  const anchorBottom = Number.isFinite(input.stageBottom) && (input.stageBottom as number) > 0
    ? Math.round(input.stageBottom as number)
    : layoutHeight;

  return {
    keyboardOpen,
    keyboardInset: keyboardOpen ? Math.max(0, anchorBottom - visibleBottom) : 0,
    layoutHeight,
    nextBaselineHeight: keyboardOpen ? Math.max(0, Math.round(input.baselineHeight || 0)) : fullHeight,
    visibleBottom,
  };
}

export type PhysiologicalKeyboardInsetInput = {
  inset: number;
  baselineHeight: number;
  /** 本会话上一次通过提交闸的开态 inset（0=尚无）。 */
  lastCommittedInset: number;
};

/**
 * 三〇四〇批：稳定帧谎言防波堤——真机遥测铁证（61.242.* 设备，包 index-ClpAniPa）：
 * WebKit 键盘动画中途停摆超 96ms，把 vh=149/inset=485（占 812 基线的 60%）这种
 * 生理不可能的几何当「稳定帧」交出来；七一〇提交闸只看静默不看值，照单提交，
 * 六三六舞台跳变逻辑又同帧暂停过渡瞬时钉上屏——输入卡瞬移到半空（用户「跳到
 * 非常高」），下一真稳定帧再沿 220ms 过渡滑回（「再跳下来」+露 chrome 色带）。
 * 与一二八〇记忆合法窗同一条生理上限：开态提交值超过 55% 基线的一律视为谎言帧，
 * 回落本会话上一次提交值（composer 原地不动），无可回落时钳到上限。真键盘再高
 * 也压不过 55% 基线（本用户设备实测 435/812=53.6%，紧贴窗内），零误伤。
 */
export function resolvePhysiologicalKeyboardInset(input: PhysiologicalKeyboardInsetInput): number {
  const inset = Math.max(0, Math.round(input.inset || 0));
  const baselineHeight = Math.max(0, Math.round(input.baselineHeight || 0));
  if (baselineHeight <= 0) return inset;
  const ceiling = Math.round(baselineHeight * 0.55);
  if (inset <= ceiling) return inset;
  const lastCommitted = Math.max(0, Math.round(input.lastCommittedInset || 0));
  return lastCommitted > 0 && lastCommitted <= ceiling ? lastCommitted : ceiling;
}

export type BlurAssistCloseRestoreInput = {
  /** 本帧锁存后的键盘开合（关闭态才考虑拆锚）。 */
  keyboardOpen: boolean;
  /** 只认 96ms 稳定帧：翻转帧的首发归零已经打过、且要给动画期让路。 */
  viewportSettled: boolean;
  docScrollTop: number;
  boxPan: number;
  /** document.activeElement 是否 textarea＝聚焦锚仍在。 */
  activeElementIsTextarea: boolean;
  /** 本次关闭会话是否已拆过锚（每关闭会话至多一次）。 */
  usedThisClose: boolean;
};

/**
 * 三〇九〇批：关闭态残留的「聚焦锚」拆除判定——真机遥测铁证（61.242.* 设备，
 * 跨 index-WNSzzzRc/C2q6yKnD 两包 100% 复现）：每次收键盘后 bp=36/ds=36 的残留
 * 在 flip-close 与 settle-close 两帧连打归零后依然在场＝WebKit 顶着不放。机理：
 * 键盘用自带收起键关掉时输入框仍保持聚焦，iOS 为锚定光标持续把文档按在残留
 * 滚动位上——scrollTop 写零被立即顶回，防拉锯纪律（六九〇 strikes）三发后罢手，
 * 残留从此常驻＝「关闭输入框后整页位移」的每次必现形态。拆法：键盘已关（几何
 * 与锁存双关）+稳定帧+残留 ≥24（与 close-residual 异常阈值同一条）+聚焦锚仍在
 * →先 blur() 拆锚再归零。键盘本来已关，失焦只是拿掉一枚看不见的光标，零视觉
 * 副作用；再点输入框照常 focus→弹键盘（二四〇〇 pointerdown 预抬不受影响）。
 * 每关闭会话至多一次（翻转帧重置），绝不与 UA 循环互搏。
 */
export function shouldBlurAssistCloseRestore(input: BlurAssistCloseRestoreInput): boolean {
  if (input.keyboardOpen || !input.viewportSettled || input.usedThisClose) return false;
  if (!input.activeElementIsTextarea) return false;
  const residual = Math.max(0, Math.round(input.docScrollTop || 0), Math.round(input.boxPan || 0));
  return residual >= 24;
}

export type StuckKeyboardGeometryInput = {
  /** resolveKeyboardViewport 的纯几何开合判定（不含聚焦/上一帧锁存的加工）。 */
  keyboardOpenByGeometry: boolean;
  keyboardStateChanged: boolean;
  viewportSettled: boolean;
  inputFocused: boolean;
  /** 本稳定帧的几何签名：`${innerHeight}:${vvHeight}:${vvOffsetTop}`。 */
  stuckSignature: string;
  /** 上一次稳定帧武装的签名（首帧为空串）。 */
  armedSignature: string;
  /** 本键盘会话已执行过的逃生次数（翻转帧清零）。 */
  escapesThisEpisode: number;
};

/**
 * 二九〇〇批：「假开卡死」判定——用户 08-13 10:56 截图二的机械成因。真键盘已被
 * ✓/收起键关掉、输入框已失焦，但 WebKit 把缩水的视口几何（visualViewport.height
 * 或 window.innerHeight）卡死不还原：resolveKeyboardViewport 的纯几何判定
 * （基线−可见底边>120）从此永真，ChatWindow 的「几何为准、上一帧开续命」锁存
 * 又没有任何逃生口——kb-open 永久假开、kbPad 钉在整段键盘高上：输入卡悬在半屏、
 * 顶栏钻进系统时钟下面、底部导航永不回来。历代归零武器（五八八滚动归零/一〇三〇
 * 重钳制）只收「滚动/平移」形态的残留，对「视口高度本身卡死」全部无效。
 *
 * 判定三道闸，全过才放行逃生：
 * ① 只看稳定帧（96ms 静默后）且非翻转帧——动画中途的瞬时几何绝不作数；
 * ② 输入框必须已失焦——聚焦中的几何开合与真开无法区分，绝不能对着真键盘拆视口
 *    （失焦后真键盘必随之收起并派发 resize，几何还报开且两帧不变＝物理矛盾）；
 * ③ 同一签名两次稳定采样都在（首帧只武装 'arm' 不动手）——真收起动画的过渡帧
 *    高度必变、签名必不同，天然被排除；每会话最多两发（'none'），绝不与 UA 拉锯。
 */
export function resolveStuckKeyboardGeometryAction(input: StuckKeyboardGeometryInput): 'none' | 'arm' | 'escape' {
  if (!input.viewportSettled || input.keyboardStateChanged) return 'none';
  if (!input.keyboardOpenByGeometry || input.inputFocused) return 'none';
  if (input.escapesThisEpisode >= 2) return 'none';
  if (!input.stuckSignature || input.stuckSignature !== input.armedSignature) return 'arm';
  return 'escape';
}

/**
 * 二九〇〇批：假开卡死的逃生武器。对「视口高度卡死」页面侧只剩一根杠杆：往返改写
 * viewport meta 的 content（有 interactive-widget 段就先去掉、强制同步 reflow、再原样
 * 还原；四三五〇拔参后 meta 天生无参，走反向「临时加参→还原」，最终值仍逐字节不变、
 * 临时参绝不落地）——content 属性一变 WebKit 立即按新策略重建布局视口与视觉视口，
 * 卡死的缩水高度随重建作废；对健康视口这是无害往返。随后复用
 * 一〇三〇 forceVisualViewportReclamp() 把可能同时卡着的 offsetTop 残留一并收敛。
 * 只允许在 resolveStuckKeyboardGeometryAction 判 'escape' 的稳定帧调用，
 * 不进滚动回调（五七二拉锯教训不变）；重建成功后几何回真，下一稳定帧走正常
 * 关闭路径（kbPad 归零、kb-open 摘除、五八八归零收尾）。
 */
export function escapeStuckKeyboardViewport(): void {
  try {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const original = meta?.getAttribute('content') || '';
    if (meta && original) {
      const stripped = original
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part && !part.startsWith('interactive-widget'))
        .join(', ');
      meta.setAttribute('content', stripped !== original ? stripped : `${original}, interactive-widget=resizes-content`);
      void document.documentElement.offsetHeight;
      meta.setAttribute('content', original);
      void document.documentElement.offsetHeight;
    }
  } catch { /* meta 不可写就只走下面的重钳制，下一稳定帧还会再判 */ }
  forceVisualViewportReclamp();
}

/**
 * 三七一〇批：关闭态残留「迟发第四发」的开火延迟。500ms 落在 iOS 键盘收起动画
 * （~250ms）与三〇九〇聚焦锚重断言窗之外——此刻还在的残留就是常驻残留，不再是
 * 动画过程量；同时远短于用户下一次操作的感知窗，收回时页面只是"归位"而非"抽动"。
 */
export const LATE_CLOSE_RESTORE_DELAY_MS = 500;

export type LateCloseRestoreInput = {
  /** 到点时刻锁存的键盘开合（重开＝会话已翻页，绝不动）。 */
  keyboardOpen: boolean;
  /** 到点时刻输入框是否已重新聚焦（正在重开键盘，动了就是拽 UA 的露光标滚动）。 */
  inputFocused: boolean;
  /** 到点现量三路残留——与 close-residual 异常口径同源（vt/bp/ds）。 */
  visualOffsetTop: number;
  boxPan: number;
  docScrollTop: number;
  /** 本关闭会话是否已放过迟发（每关闭会话至多一发，翻转帧重置）。 */
  usedThisClose: boolean;
};

/**
 * 三七一〇批：关闭态残留的 500ms 迟发第四发判定（三〇九〇批交接预案转正）。
 * 真机遥测铁证：三〇九〇 blur-assist 上线后，close-residual bp=36/ds=36 在
 * index-9Ig_KypQ/DlcZyCNj 两包依旧 100% 复现——前三发（翻转帧首发、96ms 稳定帧
 * 二发、350ms focusout 三发）全部落在 iOS 收起动画或光标锚重断言的窗口内，写零
 * 被 UA 当帧顶回，六九〇 strikes 三发罢手后残留常驻。第四发的全部价值在"迟"：
 * 500ms 后动画已尽、锚已由 blur-assist 拆除，此刻的写零没有对手。三道闸全过
 * 才开火：①键盘仍关着且输入框未重新聚焦（重开会话绝不插手，防拽掉 UA 的露
 * 光标滚动）；②到点现量残留 ≥24（与 close-residual 阈值同一条；前三发已收干净
 * ＝零动作，绝大多数关闭走这条零成本路径）；③本关闭会话未放过（一次性定时器
 * +每会话一发双保险，绝不与 UA 循环互搏——五七二/六九〇拉锯教训不变）。
 */
export function shouldFireLateCloseRestore(input: LateCloseRestoreInput): boolean {
  if (input.keyboardOpen || input.inputFocused || input.usedThisClose) return false;
  const residual = Math.max(
    0,
    Math.round(input.visualOffsetTop || 0),
    Math.round(input.boxPan || 0),
    Math.round(input.docScrollTop || 0),
  );
  return residual >= 24;
}
