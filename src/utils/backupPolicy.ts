import { APP_DEVICE_ID_STORAGE_KEY } from './deviceIdentity.ts';

/**
 * 只把可从云端重新拉取的页面查询缓存排除在整包外。
 * roaming-data-v2-* 虽含 “-data-”，实际是用户的漫游进度本体，必须保留。
 */
export function isDisposablePageCacheKey(key: string): boolean {
  return key.includes('-data-') && !key.startsWith('roaming-data-');
}

/** 浏览器/PWA 安装身份与短期故障诊断只能留在当前设备，备份不得把它们克隆到另一台设备。 */
export function isLocalOnlyBackupKey(key: string): boolean {
  return key === APP_DEVICE_ID_STORAGE_KEY
    || key === 'pgy-group-runtime-removed-v1' // 本设备删除确认账不能被旧备份回滚。
    || key === 'pgy-launch-history-v1' // 本安装的展示偏好证据，不能随备份把新设备冒充已使用。
    || key === 'pgy-standalone-entry-v1'
    || key === 'pgy-settings-restore-epoch-v1'
    || key === 'settings-cloud-base-v1'
    || key === 'pgy-sys-ai-incidents-v1'
    || key === 'peek-key'; // 接入密钥：进包=凭据多落一处，恢复端本来就要先有钥匙才拉得到（与云设置备份同一纪律）
}

/**
 * 聊天窗口的设备态瞬时键：描述"此刻这台上正在发生什么"（换窗统计、待发件箱、遗忘修订号、
 * 记忆写入暂停倒计时、稳定层 5 小时缓存），不是用户资产。克隆到另一台设备会造成输入框跳动、
 * 记忆写入被误暂停、稳定 system 被旧缓存污染。整库导出恒排除。
 */
export function isChatDeviceStateKey(key: string): boolean {
  return key.startsWith('window-meta-')
    || key === 'xy_pending_stream'
    || key === 'xy_pending_streams'
    || key === 'xy_outbox_v1'          // 待发件箱（settingsCloudBackup 早已点名：绝不能跨设备复活）
    || key === 'xy_cli_rounds'         // 当前会话的 CLI 回合计数，换机清零才对
    || key.startsWith('pgy-context-forget-rev-v1:')
    || key.startsWith('pgy-applied-forget-ledger-v1:') // 本设备已完整应用的遗忘账；克隆到别处会让那台跳过清稳定层。
    || key === 'pgy-manual-window-handoff-v1'
    || key.startsWith('pgy-manual-window-handoff-v2:') // 会话绑定的交接/消除墓碑不能随备份回滚。
    || key.startsWith('pgy-automatic-rotation-display-v1:') // 精确物理窗显示回执不能跨机导入或被旧备份回滚。
    || key.startsWith('pgy-memory-write-pause-v1:')
    || key.startsWith('pgy-distill-paid-receipt-v1:') // 原窗/来源绑定的已付费结果，不把旧设备恢复资格克隆给另一台。
    || key === 'pgy-chat-search-index-v2'
    || key === 'pgy-chat-search-jobs-v1' // 旧续写镜像同样不能跨设备重新授权派发。
    || key.startsWith('pgy-chat-search-job-v2:') // 搜索续写的派发/停止身份只属于原设备，不从备份复活。
    || key.startsWith('pgy-stable-role-layer-v1:');
}
