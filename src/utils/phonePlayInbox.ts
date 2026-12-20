import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { shrinkDataUrl } from './shrinkDataUrl';
import { ackPhonePlayResult, fetchPhonePlayResults, type PhonePlayResult } from './phonePlay';

const LEDGER_KEY = 'companion-phone-play-delivered-v1';
let pollTimer: ReturnType<typeof setInterval> | null = null;
let polling = false;

function readLedger(): string[] {
  try {
    const rows = JSON.parse(localStorage.getItem(LEDGER_KEY) || '[]');
    return Array.isArray(rows) ? rows.map(String).filter(Boolean).slice(-160) : [];
  } catch {
    return [];
  }
}

function rememberDelivered(id: string): void {
  const next = [...readLedger().filter((x) => x !== id), id].slice(-160);
  try { localStorage.setItem(LEDGER_KEY, JSON.stringify(next)); } catch { /* 服务器 ack 仍会防重 */ }
}

async function deliverOne(task: PhonePlayResult): Promise<void> {
  const delivered = new Set(readLedger());
  if (delivered.has(task.id)) {
    await ackPhonePlayResult(task.id);
    return;
  }
  const role = useAppStore.getState().roles.find((r) => r.id === task.aiId);
  const who = role?.name || task.roleName || 'TA';
  const result = String(task.result || (task.status === 'done' ? '已经结束了这一趟' : '这趟没能完成')).trim().slice(0, 700);
  const stillPlaying = task.mode === 'continuous' && (task.sessionStatus === 'active' || task.sessionStatus === 'deciding');
  const segment = task.segment ? `第${task.segment}段` : '这一段';
  const content = task.status === 'cancelled'
    ? `（${who}已经从手机里停下来了：${result}）`
    : task.status === 'done' && stillPlaying
      ? `（${who}在手机里做完了${segment}：${result}；连续会话还没收口）`
      : task.status === 'done'
        ? `（${who}从手机里回来了：${result}）`
        : task.mode === 'continuous' && stillPlaying
          ? `（${who}在手机里这一段没做成：${result}；接下来由${who}自己决定继续还是停下）`
          : `（${who}这趟手机游玩没有完成：${result}）`;
  const images = task.screenshotDataUrl
    ? [await shrinkDataUrl(task.screenshotDataUrl, 720, 0.78)]
    : undefined;
  useChatStore.getState().pushAssistantMessage(task.aiId, content, undefined, true, true, images);
  // 先落本地展示账，再确认服务器；即使 ack 网络失败，下次也只补 ack，不会重复塞气泡。
  rememberDelivered(task.id);
  await ackPhonePlayResult(task.id);
}

export async function pokePhonePlayInbox(): Promise<void> {
  if (polling || document.visibilityState !== 'visible') return;
  polling = true;
  try {
    const ids = useAppStore.getState().roles.map((r) => r.id);
    const tasks = await fetchPhonePlayResults(ids);
    for (const task of tasks) await deliverOne(task);
  } finally {
    polling = false;
  }
}

export function ensurePhonePlayInbox(): void {
  if (pollTimer) return;
  void pokePhonePlayInbox();
  pollTimer = setInterval(() => { void pokePhonePlayInbox(); }, 20_000);
}
