// 一〇二六批·「在途工作」只读汇总：给陈旧分包静默换版的第五道闸用——页面上还压着
// 任何「一刷新就丢、或正在烧额度」的活儿时，绝不自动换版，沿用原恢复卡+手动横幅。
// 来源全部只读，不发起任何请求、不改任何状态：
//  ①chatRuntime —— chatStore 注册的内存真源：流式回复槽（私聊+群聊每个成员格）、
//    待发件箱与正在装配的件、房间回合循环、服务端持久群聊计划、手动会话复位握手；
//  ②pendingReplies —— chatStore 写进 localStorage 的「正在生成」持久标记
//    （xy_pending_streams，私聊/群聊成员格/隐藏续写同一份账），扛页面重开；
//  ③queuedOutbox —— 持久发件箱 xy_outbox_v1 还有没发完的件（含固定群聊本地格）；
//  ④manualWindow —— 手动安全开新窗口任务仍在 running（manualWindowTask）；
//  ⑤manualCompact —— 手动同窗压缩 running 或完成回执未确认 unknown（manualCompactTask）；
//  ⑥composerBusy —— 输入区 DOM 上的在途标记：录音/转写中、已附未发文件与表情、
//    生图/截图在途（MessageInput/VoiceMoments 打 data-pgy-user-inflight）。
// 任何一处读不出来=分不清有没有在途，按「有」挡导航（宁可退回手动，绝不赌用户数据）。
import { getManualWindowTaskSnapshot } from './manualWindowTask.ts';
import { isManualCompactTaskInFlight } from './manualCompactTask.ts';

// chatStore 体量大且只该在浏览器应用里加载；它启动时把自己的内存真源注册进来。
// 没注册（例如纯 node 单测直接调本模块）时该源按「没有在途」计——其余持久/DOM源仍生效。
let chatRuntimeProbe: (() => boolean) | null = null;
export function registerChatInFlightProbe(probe: (() => boolean) | null): void {
  chatRuntimeProbe = probe;
}

// ── 以下为逐源纯函数，读入对象全部注入，可脱离浏览器单测 ──────────────────────────

// 与 chatStore 的 PENDING_KEY/MAX_PENDING_MS 同口径（只读同一本账，不搬逻辑）。
export const INFLIGHT_PENDING_STREAMS_KEY = 'xy_pending_streams';
export const INFLIGHT_OUTBOX_KEY = 'xy_outbox_v1';
const PENDING_STREAM_MAX_MS = 72 * 60 * 60 * 1000;

/** 「正在生成」持久标记里还有活着的条目？私聊回复、群聊成员格、隐藏续写共用此账。
 *  compactDeferred 条目与 chatStore 一样不受 72h 窗限制——压缩未确认的在途请求一直在途。 */
export function pendingRepliesInFlight(storage: Pick<Storage, 'getItem'> | null | undefined, now: number = Date.now()): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(INFLIGHT_PENDING_STREAMS_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw);
    if (!map || typeof map !== 'object') return false;
    return Object.values(map as Record<string, any>).some((v) => v && typeof v.since === 'number'
      && (v.compactDeferred != null || now - v.since < PENDING_STREAM_MAX_MS));
  } catch { return true; } // 账读不出来就当有在途，不抢导航
}

/** 持久发件箱还有没发完的件？（排队消息/固定群聊本地格/静默件都算——装配途中刷新会重复发车） */
export function queuedOutboxInFlight(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(INFLIGHT_OUTBOX_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw);
    return Array.isArray(list) && list.length > 0;
  } catch { return true; }
}

/** 输入区/录音件的 DOM 在途标记（[data-pgy-user-inflight]）。无 DOM 环境=没有可丢的 UI 工作。 */
export function composerBusyDom(doc: Pick<Document, 'querySelector'> | null | undefined): boolean {
  if (!doc) return false;
  try { return !!doc.querySelector('[data-pgy-user-inflight]'); } catch { return true; }
}

export interface InFlightWorkReaders {
  chatRuntime?: () => boolean;
  pendingReplies?: () => boolean;
  queuedOutbox?: () => boolean;
  manualWindow?: () => boolean;
  manualCompact?: () => boolean;
  composerBusy?: () => boolean;
}

function safeStore(): Pick<Storage, 'getItem'> | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/**
 * 汇总判定：任一路为真=有在途工作，调用方不得自动导航。
 * readers 供测试逐源注入；缺省全部走真实来源。单个读者自身抛错也按「在途」计。
 */
export function hasInFlightWork(readers: InFlightWorkReaders = {}): boolean {
  const store = safeStore();
  const checks: Array<() => boolean> = [
    readers.chatRuntime || (() => { try { return chatRuntimeProbe?.() === true; } catch { return true; } }),
    readers.pendingReplies || (() => (store ? pendingRepliesInFlight(store) : false)),
    readers.queuedOutbox || (() => (store ? queuedOutboxInFlight(store) : false)),
    readers.manualWindow || (() => { try { return getManualWindowTaskSnapshot().phase === 'running'; } catch { return true; } }),
    readers.manualCompact || (() => { try { return isManualCompactTaskInFlight(); } catch { return true; } }),
    readers.composerBusy || (() => composerBusyDom(typeof document === 'undefined' ? null : document)),
  ];
  for (const check of checks) {
    try { if (check()) return true; } catch { return true; }
  }
  return false;
}
