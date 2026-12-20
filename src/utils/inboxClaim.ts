// ── 三五二〇批·auto_wake_inbox 认领纯函数层（零依赖：契约测试可直跑） ──
// 病根实案（2026-08-13 台北11:48）：漫游日志说「给你发了消息」，用户却没看见——旧认领=谁先轮询到
// 谁删行独吞，消息只落那一个实例的本地库；用户同时开着旧网址PWA/新安全网址（二四八〇批搬家=
// 接入密钥整套克隆）、Safari页签/主屏App等多个实例时，消息常落在「没在看的那台」。
// 修法（接线在 autoWake.claimInboxFor）：行在宽限期内保留，期间每个打开着的实例都各落一份
// （inbox-<id> 稳定ID天然防重）；行龄过宽限期后由任一实例顺手清库。
// 「App几天没开，回来仍能收到」旧语义零回退：没人打开=没人清行（healthSentinel 14天保鲜兜底不变）。
export const INBOX_CLAIM_GRACE_MS = 15 * 60_000;

// 落进聊天的消息ID与 chatStore.pushAssistantMessage 对 sourceIdentity 的清洗完全同式——
// 认领前用它查「本实例落过没有」。两边字面必须一致（契约锁死），否则幂等判定失效=重复气泡。
export function inboxLandedMessageId(rowId: string): string {
  return `inbox-${String(rowId)}`.replace(/[^A-Za-z0-9:_\-.]/g, '_').slice(0, 180);
}

// 纯判定：这批行里哪些已过宽限期、轮到打扫。created_at 缺失/不可解析的行永不判stale——
// 看不清年龄的行宁可留给服务端14天保鲜，绝不误删还没送到的消息。
export function staleInboxRows<T extends { created_at?: string | null }>(rows: T[], now: number, graceMs = INBOX_CLAIM_GRACE_MS): T[] {
  return (rows || []).filter((row) => {
    const at = Date.parse(String(row?.created_at || ''));
    return Number.isFinite(at) && now - at > graceMs;
  });
}
