// ── 二七四〇批·chat-compact 短承接护送标记（二四一〇批设备实账机制推广）──
// 八六〇批 chat-compact 对 ≤24 字短消息剥掉整个动态尾；二四一〇批为手机实账开了「标记块随短消息
// 送达」的先例（utils/phoneContextPolicy.ts 的 PHONE_FACT_BLOCK_MARK）。本批把同款护送补给其余
// 三类「本轮不送达就答不上/就永久丢」的块：
//   ①落地消息对账 landedLine——TA漫游/唤醒主动发的消息，take 即销账，被剥=TA永远不知道自己发过；
//   ②跨板块事实对账 crossFeatureFactLine——刚结算的真实数据，用户短问「赚了多少」正是它要答的；
//   ③个人记账本 personalLedgerContext——关键词门控的确定性账目，「这月花了多少」6字即触发；
//   ④跨设备衔接 buildCrossDeviceChatBlock——专为短承接轮设计的另一台设备聊天差值（三六七/六四〇批），
//     被 compact 剥掉等于整个功能在其目标场景失效。
// 桥接侧同字面常量在 cli-bridge/claudeStructuredPromptPolicy.mjs（跨侧契约锁，改一边必须同步另一边）。
// 标记对模型可见，措辞取「对账/衔接」语感与块内文案一致；对普通轮零影响（块不在场=零字节变化）。
export const ASK_FACT_BLOCK_MARK = '【随问实账】';
export const CROSS_DEVICE_BLOCK_MARK = '【跨设备衔接】';
// 二八四〇批·第三批乘客：
//   ⑤时间跳跃提醒 buildTimeGapLine——隔夜回来一句「早」被剥=TA不知道隔了一夜（归【随问实账】）；
//   ⑥钓鱼/农场邀请引路 fishing/farmingChatPrimer——「去钓鱼吗」4字即触发，块里带真实存档+
//     本轮行动指令，被剥=六一八九批单轮行程流程整个失灵。引路块常超千字且指令在块尾，
//     不能与随问实账共用1000字封顶（截尾=指令被砍出畸形行动），单独立标记与3200字规则；
//   ⑦创作规则 buildCreativeRulesBlock——「续写」「写首诗」恰恰≤24字触发；不新增标记，桥接直接
//     认块自带标题「【本次创作规则】」（identityWorldbook.ts），改那个标题必须同步桥接侧规则。
export const ACTION_PRIMER_BLOCK_MARK = '【行动引路】';
// 三五三〇批·第四批乘客（短消息省额全面审计补漏）：
//   ⑧世界书动态块 scanTriggeredWorldbook——关键词触发即在构建时烧掉 tailOnce 8轮账和
//     sticky/cooldown 计时账；短承接轮被剥后同一条目最长8轮不再重建（连后续长消息也失明），
//     与一二七〇批记忆被剥同病。护送=送达即真账，两个病灶一并治。
//     块用空行拼接多条目，而桥接切块到空行为止：chatStore 两处（单聊/群聊）打标时必须把
//     块内空行收拢成单换行（跨侧契约的一部分，见桥接 sliceMarkedBlocks 头注释）。
//     字面沿用酒馆卡侧既有措辞（tavernCard.ts）；只在 chatStore 动态尾打标，
//     scanTriggeredWorldbook 本身零改动（小游戏/工具等其他调用方不受影响）。
export const WORLDBOOK_LIVE_BLOCK_MARK = '【世界书·本轮相关】';

// 游戏租约/旧额度策略曾误把“更短、更简洁”留进热会话。风格复位也必须在短消息轮护送：
// 构建侧 tailOnce 已经把它记为送过，若 chat-compact 再剥掉，它会在百万轮内永久失踪。
export const QUOTA_STYLE_RESET_BLOCK_MARK = '【表达风格复位】';

// 2026-08-20·点名召回证据闭合块：本轮检索确实命中用户话题时，命中的动态记忆整块打标。
// bridge 只可去重块外已送达过的机器尾巴，开始/结束之间逐行禁止剥离。两个字面常量与
// cli-bridge/claudeStructuredPromptPolicy.mjs 构成跨侧契约，修改必须同步。
export const RECALL_MEMORY_BLOCK_START = '【本轮召回证据·开始】';
// 只有本轮原件/词面确实直击问题时才带这行；支持性语义候选可受闭合块保护，但不能据此冒充
// “直接命中”并触发模型质量核对话术。
export const RECALL_MEMORY_DIRECT_HIT_MARK = '【本轮召回证据·直接命中】';
export const RECALL_MEMORY_BLOCK_END = '【本轮召回证据·结束】';
