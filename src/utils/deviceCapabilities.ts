import { tailOnceEveryMs } from './tailDedup.ts';
import type { RotationProfileName } from '../../shared/conversationModes.mjs';

/** Request-scoped catalog facts, not device execution authorization or an image ban. */
export function directoryCapabilityScopeLine(
  surface: 'private-chat' | 'private-game-assistant' | 'group-chat' | 'group-game-assistant',
  profile: RotationProfileName,
  settings: { stickerMenuOff?: boolean; smartHomeOff?: boolean },
): string {
  const scene = { 'private-chat': '私聊', 'private-game-assistant': '私聊游戏助手',
    'group-chat': '群聊', 'group-game-assistant': '群聊游戏助手' }[surface];
  const mode = { normal: '正常', light: '轻量', game: '游戏陪伴', minimal: '极简' }[profile];
  return `【本轮目录作用域】${scene}/${mode}；表情${settings.stickerMenuOff ? '关闭' : '开启'}、家居${settings.smartHomeOff ? '关闭' : '开启'}。只用本角色本场景的当前完整或增量目录：关闭时不借用其它场景或房间的旧目录，开启时不延续其关闭声明。用户主动发送的图片、识图批注与游戏图像不受目录开关影响；设备执行器仍核验当前角色的真实授权。`;
}

/** Current device permissions are separate from memory retrieval and from stable system text. */
export function deviceCapabilityBlock(...lines: string[]): string {
  const content = lines.filter(Boolean).join('\n\n');
  return content ? `【设备行动权限】\n${content}\n【设备行动权限结束】` : '';
}

export type DevicePermissionSample = { status: 'current' | 'unavailable' | 'not-sampled' | 'off'; text: string };

/**
 * A mode whose smart-home list is off sends no smart-home text, so the volatile read status
 * would only churn the permission block. The scope line already states the list is off;
 * the executor still verifies real authorization.
 */
export function sampleSmartHomePermission(listOff: boolean, sample: () => Promise<DevicePermissionSample>): Promise<DevicePermissionSample> {
  return listOff ? Promise.resolve({ status: 'off', text: '' }) : sample();
}

/** One existing zero-model read; timeout/empty/error never means permission granted or revoked. */
export async function sampleDevicePermission(read: Promise<string>, unavailableText: string, timeoutMs = 3800): Promise<DevicePermissionSample> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unavailable = (): DevicePermissionSample => ({ status: 'unavailable', text: unavailableText });
  try {
    return await Promise.race([
      read.then((text): DevicePermissionSample => text
        ? { status: /【(?:智能家居|iPhone锁屏)不可用】/.test(text) ? 'unavailable' : 'current', text }
        : unavailable(), unavailable),
      new Promise<DevicePermissionSample>(resolve => { timer = setTimeout(() => resolve(unavailable()), timeoutMs); }),
    ]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

/** Machine status is separate for each source; this line grants no device actions. */
export function deviceCapabilitySamplingLine(smartHome: DevicePermissionSample, screenLock: DevicePermissionSample): string {
  return `【设备权限采样】智能家居=${smartHome.status}；锁屏=${screenLock.status}。`;
}

/**
 * 智能家居设备清单逐行去重：只改/新增一台设备就只重发那一行，不再为动一个设备把整份清单
 * (历史实测约5.5k字)整块重写。smartHomeLine 结构：首行【已授权智能家居】/ 末行 footer /
 * 中间 = 说明 header(1行) + 设备行(`- ...`)。设备行逐行走分钟账本(ms，默认5分钟)——
 * 同一台设备在 ms 毫秒内已注过就不再重发；设备一改指纹即变、当轮立刻重发。说明/协议
 * 文字不逐行拆。返回本轮该注入的智能家居块；全部设备都已注过则返回 ''。不可用/未授权态是
 * 单行短句，原样交还外层整块去重。
 */
export function smartHomeDeviceLinesBlock(smartHomeLine: string, dedupKey: string, ms: number): string {
  if (!smartHomeLine) return '';
  if (!smartHomeLine.startsWith('【已授权智能家居】')) return smartHomeLine;
  const lines = smartHomeLine.split('\n');
  const body = lines.slice(1, -1);
  if (!body.length) return smartHomeLine;
  const deviceRows = body.filter((l) => l.startsWith('- '));
  if (!deviceRows.length) return smartHomeLine;
  const fresh = deviceRows.filter((l) => tailOnceEveryMs(dedupKey, 'device-line', l, ms) !== '');
  if (!fresh.length) return '';
  if (fresh.length === deviceRows.length) return smartHomeLine; // 满 N 分钟或首轮：带完整清单
  return `【设备清单更新】设备清单里有变更，下面只列出新增或改动的设备（其余照旧）。\n${fresh.join('\n')}`;
}
