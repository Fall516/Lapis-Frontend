import { create } from 'zustand';

// ── 系统AI健康状态（第九十六批·用户点名"系统AI失灵要显示不可用+切到保底还必须让我看见"）──
// 健康灯与本次调用汇总仍是纯内存态；另把脱敏后的失败类别保留7天，用户下次打开也能查清原因。
// 界面两处消费：①顶部 SysAiBanner 横幅（被切到保底/完全不可用都会亮出来，绝不静默换人）
// ②设置→系统AI 卡片里的状态行。
interface SysAiHealthState {
  primaryDown: boolean; // 主系统AI当前被判定失灵
  downSince: number;    // 本轮失灵从什么时候开始（横幅按"这一轮"去重，关掉横幅后同一轮不再弹）
  lastEvent: { at: number; kind: 'fallback' | 'unavailable'; detail: string } | null;
  ledger: SysAiCallRecord[]; // 一九一〇批：近 N 单后台调用的透明账（见下方说明）
  incidents: SysAiIncident[]; // 最近7天的失败/保底接管原因；只存白话分类与脱敏短句
  markDown: (kind: 'fallback' | 'unavailable', detail: string, restartCooldown?: boolean) => void;
  markUp: () => void;
  noteCall: (rec: SysAiCallRecord) => void;
  noteIncident: (rec: SysAiIncident) => void;
}

// ── 一九一〇批·后台通道透明账（一四三〇售后）──
// 用户0812主诉「动不动就切保底」修完降频后，剩下的信任问题是"我怎么知道它现在切没切、切了几次"：
// 以前设置页只在判死那一刻亮红条，平时零可见。现在 sysAiComplete 每单在四个出口记一笔
// （主成功/主真失败/保底成功/保底也没成），设置→系统AI 常显一行汇总（几次主通道、平均几秒、保底顶了几次）。
// 账本只记自动后台调用：手动"试一下"是诊断动作不入账；不耐烦短超时(≤10秒,一三三批语义)是调用方等不起
// 不是通道的错，同样不入账。纯内存态跟随本 store 哲学（"本次打开以来"的账，不落盘不吃存储）。
export interface SysAiCallRecord {
  at: number;
  via: 'primary' | 'fallback';
  ok: boolean;
  ms: number;
  note?: string; // 失败时的白话死因（截短）
}
export const SYS_AI_LEDGER_CAP = 20;

export type SysAiIncidentCause = 'timeout' | 'busy' | 'auth' | 'access-key' | 'model' | 'network' | 'config' | 'cooldown' | 'request' | 'upstream';
export interface SysAiIncident {
  at: number;
  via: 'primary' | 'fallback';
  outcome: 'failed' | 'recovered';
  cause: SysAiIncidentCause;
  ms: number;
  purpose: string;
  model: string;
}
export const SYS_AI_INCIDENT_CAP = 40;
export const SYS_AI_INCIDENT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SYS_AI_INCIDENT_LS = 'pgy-sys-ai-incidents-v1';
const SYS_AI_CAUSES: SysAiIncidentCause[] = ['timeout', 'busy', 'auth', 'access-key', 'model', 'network', 'config', 'cooldown', 'request', 'upstream'];

function safeIncidentModel(value: unknown): string {
  const raw = String(value || '').trim();
  // 模型名只接受普通标识；URL、查询串或疑似长密钥一律不进持久诊断账。
  if (/https?:|[?&#=]|(?:sk|key|token)-[a-z0-9_-]{12,}/i.test(raw)) return '已配置模型';
  return raw.replace(/[^\p{L}\p{N}._:/@+-]/gu, '').slice(0, 80);
}

function loadIncidents(now = Date.now()): SysAiIncident[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const rows = JSON.parse(localStorage.getItem(SYS_AI_INCIDENT_LS) || '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter((row) => row && Number(row.at) >= now - SYS_AI_INCIDENT_TTL_MS)
      .slice(0, SYS_AI_INCIDENT_CAP)
      .map((row) => ({
        at: Number(row.at) || now,
        via: row.via === 'fallback' ? 'fallback' : 'primary',
        outcome: row.outcome === 'recovered' ? 'recovered' : 'failed',
        cause: (SYS_AI_CAUSES.includes(row.cause)
          ? row.cause
          : classifySysAiFailure(row.note)) as SysAiIncidentCause,
        ms: Math.max(0, Math.floor(Number(row.ms) || 0)),
        purpose: String(row.purpose || '').slice(0, 64),
        model: safeIncidentModel(row.model),
      }));
  } catch { return []; }
}

function saveIncidents(rows: SysAiIncident[]): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(SYS_AI_INCIDENT_LS, JSON.stringify(rows)); } catch { /* 诊断账写不下不影响后台任务 */ }
}

export function classifySysAiFailure(value: unknown, timeout = false): SysAiIncidentCause {
  const text = String(value || '');
  if (timeout || /timeout|abort|超时|没响应|上游超时/i.test(text)) return 'timeout';
  if (/429|rate.?limit|too many|busy|overload|排队|限流|繁忙/i.test(text)) return 'busy';
  if (/这台设备还没填接入密钥|appLock|接入密钥/i.test(text)) return 'access-key';
  if (/401|403|unauthori[sz]ed|forbidden|api.?key|鉴权|认证|密钥/i.test(text)) return 'auth';
  if (/model.{0,20}(?:not found|不存在|不可用)|404.{0,20}model|没选模型/i.test(text)) return 'model';
  if (/fetch|network|econn|enotfound|socket|dns|断网|网络/i.test(text)) return 'network';
  if (/没配置|没设保底|不能当系统AI|不能当保底|不可用通道/i.test(text)) return 'config';
  if (/冷却/i.test(text)) return 'cooldown';
  if (/HTTP\s*(?:400|409|413|422)|bad.?request|invalid.?request|context.{0,20}(?:long|length|window)|上下文.{0,12}(?:过长|超限)|请求.{0,12}(?:过大|被拒)/i.test(text)) return 'request';
  return 'upstream';
}

/** 请求形状/内容被拒只说明这一项没做成，不能据此把一条刚刚自检成功的通道判死。 */
export function sysAiFailureAffectsChannel(cause: SysAiIncidentCause): boolean {
  return cause !== 'request' && cause !== 'cooldown';
}

export function sysAiIncidentCauseLabel(incident?: Pick<SysAiIncident, 'cause' | 'ms'> | null): string {
  if (!incident) return '原因已记在设置里';
  const waited = incident.ms >= 1000 ? `（等了${Math.max(1, Math.round(incident.ms / 1000))}秒）` : '';
  if (incident.cause === 'timeout') return `排队或超时，等满仍没回${waited}`;
  if (incident.cause === 'busy') return '上游限流或正在繁忙排队';
  if (incident.cause === 'auth') return '通道鉴权失败，请检查通道密钥';
  if (incident.cause === 'access-key') return '这台设备缺少 App 接入密钥';
  if (incident.cause === 'model') return '所选模型不存在或暂不可用';
  if (incident.cause === 'network') return '网络或上游连接中断';
  if (incident.cause === 'config') return '系统AI/保底配置不完整';
  if (incident.cause === 'cooldown') return '主通道在90秒冷却期';
  if (incident.cause === 'request') return '这项任务的请求被上游拒绝，不能据此判定通道不可用';
  return '上游返回了错误';
}

export function sysAiPurposeLabel(purpose: string): string {
  const clean = String(purpose || 'background');
  if (clean === 'assistant') return '独立游戏助手';
  if (clean.includes('room-digest')) return '群聊摘要';
  if (clean.includes('sentinel')) return '语义哨兵';
  if (clean.includes('inspect')) return '系统巡检';
  if (clean.includes('fishing')) return '钓鱼导演';
  if (clean.includes('persona')) return '人格匣子整理';
  if (clean.includes('fold')) return '记忆整理';
  if (clean.includes('distill')) return '记忆蒸馏';
  return clean === 'background' ? '后台任务' : clean.slice(0, 32);
}

// ── 一四三〇批·连击宽限（用户0812「后端动不动就切保底——我配的免费模型24小时可用，只是有点慢」）──
// 主通道单次真失败（给满耐心仍超时/硬报错）不再立即判失灵：那一单让保底接住，下一单照旧先试主通道；
// 连续第二次真失败才 markDown（横幅+90秒冷却）。任何一次主通道成功（含手动"试一下"）即清零连击。
// 计数只在这里管，sysAiComplete 通过 noteSysAiPrimaryStrike 报账——防多处调用点各记各的账。
export const SYS_AI_PRIMARY_STRIKE_LIMIT = 2;
let sysAiPrimaryStrikes = 0;
let sysAiPrimaryLastSuccessAt = 0;
let sysAiPrimaryStrikeScope = '';
let sysAiPrimaryLastFailureAt = 0;
export function noteSysAiPrimaryStrike(scope = 'global', requestStartedAt = Date.now()): number {
  // 并发后台任务会一起出发、一起失败；它们是一轮故障，不能在几毫秒内冒充“连续两次”。
  // 只有同通道+同模型+同用途的新请求确实在上一轮失败之后才开始，才算下一击。
  const sequential = scope === sysAiPrimaryStrikeScope && requestStartedAt > sysAiPrimaryLastFailureAt;
  sysAiPrimaryStrikes = sequential ? sysAiPrimaryStrikes + 1 : 1;
  sysAiPrimaryStrikeScope = scope;
  sysAiPrimaryLastFailureAt = Date.now();
  return sysAiPrimaryStrikes;
}
export function sysAiPrimaryStrikeCount(): number { return sysAiPrimaryStrikes; }
export function noteSysAiPrimarySuccess(at = Date.now()): void {
  sysAiPrimaryLastSuccessAt = Math.max(sysAiPrimaryLastSuccessAt, at);
  sysAiPrimaryStrikes = 0;
  sysAiPrimaryStrikeScope = '';
  sysAiPrimaryLastFailureAt = 0;
}
// 旧后台请求可能早于手动“试一下”发出，却更晚才失败。新测试既已成功，
// 这笔迟到失败只能留在明细里，不能反过来重新点亮异常横幅。
export function isCurrentSysAiPrimaryFailure(startedAt: number): boolean {
  return startedAt >= sysAiPrimaryLastSuccessAt;
}

export const useSysAiHealth = create<SysAiHealthState>((set, get) => ({
  primaryDown: false,
  downSince: 0,
  lastEvent: null,
  ledger: [],
  incidents: loadIncidents(),
  markDown: (kind, detail, restartCooldown = false) =>
    set((s) => {
      const now = Date.now();
      return {
      primaryDown: true,
      // 保底状态在同一冷却轮里变化不能续钟；90秒后真实重试主路又失败，必须从这次失败重新冷却。
      downSince: restartCooldown || !s.primaryDown ? now : s.downSince,
      lastEvent: { at: now, kind, detail },
      };
    }),
  markUp: () => {
    noteSysAiPrimarySuccess(); // 清零连击，并使更早发出的迟到失败失效
    if (get().primaryDown) set({ primaryDown: false, downSince: 0, lastEvent: null });
  },
  // 新的在前、封顶即弃尾：设置页只关心"最近的账"，20 条够画像又不至于常驻大数组。
  noteCall: (rec) => set((s) => ({ ledger: [rec, ...s.ledger].slice(0, SYS_AI_LEDGER_CAP) })),
  noteIncident: (rec) => set((s) => {
    const now = Date.now();
    const clean: SysAiIncident = {
      at: Math.min(now + 5 * 60 * 1000, Number(rec.at) || now),
      via: rec.via === 'fallback' ? 'fallback' : 'primary',
      outcome: rec.outcome === 'recovered' ? 'recovered' : 'failed',
      cause: SYS_AI_CAUSES.includes(rec.cause) ? rec.cause : 'upstream',
      ms: Math.max(0, Math.floor(Number(rec.ms) || 0)),
      purpose: String(rec.purpose || '').slice(0, 64),
      model: safeIncidentModel(rec.model),
    };
    const recent = s.incidents.filter((row) => row.at >= now - SYS_AI_INCIDENT_TTL_MS);
    // 冷却期里的多个后台小任务会连续走同一保底；五分钟内同任务/同原因只更新最近时刻，避免详情被复读刷满。
    // 主失败与保底结果会交替写两行，不能只和队首比较；否则每一单都能绕过去重刷满40条。
    const duplicateAt = recent.findIndex((row) => now - row.at < 5 * 60 * 1000
      && row.via === clean.via && row.outcome === clean.outcome && row.cause === clean.cause
      && row.purpose === clean.purpose && row.model === clean.model);
    const incidents = [clean, ...recent.filter((_row, index) => index !== duplicateAt)].slice(0, SYS_AI_INCIDENT_CAP);
    saveIncidents(incidents);
    return { incidents };
  }),
}));

// 主通道冷却：刚失灵过的 90 秒内不再去撞它（每次都先等一次超时会拖慢所有后台活），直接用保底。
export const SYS_AI_PRIMARY_COOLDOWN_MS = 90_000;
export function sysAiPrimaryInCooldown(): boolean {
  const s = useSysAiHealth.getState();
  // lastEvent 可以从“已用保底”切成“保底也失败”，只影响横幅措辞；冷却永远从主路首次判死的 downSince 算。
  return s.primaryDown && Date.now() - s.downSince < SYS_AI_PRIMARY_COOLDOWN_MS;
}
