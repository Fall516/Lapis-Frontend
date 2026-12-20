// 大件上行登记表（1111）：可能一次性发出 >256KB 请求体的前端发送点。
// 跨境上行实测 66–250KB/s，大件整包一发就会被整体截止截断、从 0 重传（11-11 私聊 2.7MB 晚 102 秒）。
// 共同出口是分片通道（frontend/src/utils/uploadBlobChannel.ts + server/src/uploadBlobStore.ts）。
//   channel       已走分片通道；
//   pending-step2 线上已见大件或必然带图，第二步接入同一通道；
//   watch         请求里带图片/快照/头像字样，线上 14 天未见该路径 >256KB 中断，巡检一见即红旗。
// 合同测试 frontend/tests/largeUploadContract1111.test.ts 扫描前端发送点，未登记即失败；
// 巡检 scripts/upload-abort-audit.mjs 用同一份表给线上中断分类。
export const LARGE_BODY_BYTES = 256 * 1024;

export const LARGE_UPLOAD_SEND_POINTS = [
  { path: '/api/chat/deferred-send', file: 'frontend/src/utils/preparedChatTransport.ts', status: 'channel',
    note: '私聊完整件：14 天中断 148 次，p50 1.02MB、最大 2.70MB' },
  { path: '/api/settings-backup', file: 'frontend/src/utils/settingsCloudBackup.ts', status: 'channel',
    note: '设置云备份：application/json 快照超过 256KB 时分片上传，再提交带 baseVersion 的 CAS 小件' },
  { path: '/api/settings-backup/conflict-copies', file: 'frontend/src/utils/settingsCloudBackup.ts', status: 'channel',
    note: '设置冲突原件通过 application/json 分片保存；内容寻址、副本隔离于主档 CAS' },
  { path: '/api/chat/group-plan', file: 'frontend/src/stores/chatStore.ts', status: 'pending-step2',
    note: '群聊云计划：线上最大 147KB，可带图' },
  { path: 'ws:sendGroupTurn', file: 'frontend/src/utils/ws.ts', status: 'pending-step2',
    note: '群聊/WS 整轮：maxPayload 20MB，群聊带图走同一“先传附件再发引用”' },
  { path: '/api/homecoming/plan', file: 'frontend/src/components/HomecomingCard.tsx', status: 'watch', note: '归家计划快照' },
  { path: '/api/dayplan/schedule', file: 'frontend/src/pages/DailyPlanPage.tsx', status: 'watch', note: '日程带头像字段' },
  { path: '/api/parlor/admin/open', file: 'frontend/src/pages/ParlorPage.tsx', status: 'watch', note: '会客厅开放带头像字段' },
  { path: '/api/role-avatar', file: 'frontend/src/utils/avatarHost.ts', status: 'watch', note: '角色头像上传' },
  { path: '/api/role-avatar', file: 'frontend/src/utils/autoWake.ts', status: 'watch', note: '角色头像补传' },
  { path: '/api/relay-image', file: 'frontend/src/utils/imageGen.ts', status: 'watch', note: '生图中转' },
  { path: '/api/image-materialize', file: 'frontend/src/utils/keptImages.ts', status: 'watch', note: '保留图片落地' },
  { path: '/api/minecraft-play/role-snapshot', file: 'frontend/src/utils/minecraftEffectiveMode.ts', status: 'watch', note: '我的世界角色快照' },
  { path: '/api/minecraft-play/role-skin', file: 'frontend/src/utils/minecraftEffectiveMode.ts', status: 'watch', note: '我的世界皮肤' },
  { path: '/api/stardew-play/role-snapshot', file: 'frontend/src/utils/stardewEffectiveMode.ts', status: 'watch', note: '星露谷角色快照' },
];

/** 线上路径 → 登记状态；未登记返回 'unregistered'。分片通道自己的口返回 'upload-channel'。 */
export function largeUploadStatusOf(path) {
  const clean = String(path || '').split('?')[0];
  if (clean.startsWith('/api/upload-blob/')) return 'upload-channel';
  const row = LARGE_UPLOAD_SEND_POINTS.find((point) => point.path === clean || clean.startsWith(`${point.path}/`));
  return row ? row.status : 'unregistered';
}
