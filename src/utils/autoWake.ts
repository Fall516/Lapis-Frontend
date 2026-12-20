// 自动唤醒（加性功能·每角色开关 gate）：前端这一半只负责两件事——
//  1) syncAutoWakeConfig：把某个角色「开没开自动唤醒 + 一天几次 + 用哪条通道生成 + 人设/头像/Bark」同步进 Supabase 的 auto_wake_config 表，
//     后端 autoWake.ts 读这张表调度、到点让这个角色主动生成一句话并 ① 直接 Bark 推送(App 关着也能收) ② 写进 auto_wake_inbox 表。
//  2) 轮询 auto_wake_inbox：App 开着时把后端产出的自动唤醒消息「落进」与该角色的聊天窗口(像它主动发的一条 assistant 消息)。
//
// 配置同步仍遵守开关；但 auto_wake_inbox 已是自动唤醒、漫游、外部世界等功能共用的聊天投递箱，
// 因此 App 开着时必须为所有角色认领，不能再被“自动唤醒”开关卡住。
import { supabase } from './supabase';
import { useAppStore, type Role } from '../stores/appStore';
import { useChatStore, noteAutonomousLanding } from '../stores/chatStore';
import { buildRoleIdentityForFeature } from './identityWorldbook';
import { buildInnerVoiceCapabilityInstruction } from './capabilityRegistry';
import { inboxLandedMessageId } from './inboxClaim';
import { decodeRoleCallEnvelopeClient, emitIncomingRoleCall } from './voiceCall/incomingRoleCall';
import { cacheGet } from './cache';
import { findOrphanBackgroundRoleIds } from './backgroundRoleCleanup';
import { publicAvatarNeedsImmutablePath, uploadAvatarPublic } from './avatarHost';

function clampPerDay(n: number | undefined): number {
  // 0 是合法值=「TA自己定」（2026-07-10 唤醒并入漫游：后端见 per_day=0 会让角色自己规划当天醒几次/何时醒）
  const v = Math.round(Number(n ?? 1));
  return isNaN(v) ? 1 : Math.max(0, Math.min(30, v));
}

// 解析这个角色自动唤醒用哪条通道生成消息（和漫游 resolveRoamConn 同一套：优先角色自己的连接/订阅）。
// 只有能被后端调用的通道才行(中转站B / 订阅桥接)。name纯 A(CLI，无自带订阅模型)后端驱动不了 → 返回 null，该角色不参与自动唤醒。
export function resolveConn(role: Role): { baseUrl: string; apiKey: string; model: string } | null {
  const app = useAppStore.getState();
  // 后台省额度通道（一二九批·默认空不启用）：与 roamStore.resolveRoamConn 同一优先级——配了就用它。
  if (role.bgConnectionId) {
    if (role.bgConnectionId === 'sub') {
      const ss = app.subscriptionService;
      const m = role.bgModel || role.subModel;
      if (ss?.baseUrl && ss?.apiKey && m) return { baseUrl: ss.baseUrl, apiKey: ss.apiKey, model: m };
    } else {
      const c = app.apiConnections.find((x) => x.id === role.bgConnectionId);
      if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.bgModel || c.model };
    }
  }
  if (role.transportMode === 'A') {
    // 选了订阅模型(GPT/Gemini/Claude官方桥接)就走桥接——name也一样(以前写死name一律回 CLI，配了官方 Claude 也被排除在自动唤醒外)。
    const ss = app.subscriptionService;
    if (role.subModel && ss?.baseUrl && ss?.apiKey) return { baseUrl: ss.baseUrl, apiKey: ss.apiKey, model: role.subModel };
    if (role.id === 'companion') return null; // name纯 CLI(没选订阅模型)：后端不接管它的自动唤醒生成
  }
  if (role.connectionId) {
    const c = app.apiConnections.find((x) => x.id === role.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.model || c.model };
  }
  return null;
}

// 让自动唤醒「在角色里」：把角色人设 + 在跟谁说话拼成 systemPrompt（和漫游 startRoam 里那段一致）。
export function buildBackgroundIdentityPrompt(role: Role, maxChars = 4000): string {
  const app = useAppStore.getState();
  const heart = buildInnerVoiceCapabilityInstruction(role.innerVoiceEnabled);
  const limit = Math.max(600, Math.min(4000, Math.round(maxChars) || 4000));
  const identity = buildRoleIdentityForFeature(role, app.userProfile, Math.max(400, limit - heart.length - (heart ? 2 : 0)));
  return [identity, heart].filter(Boolean).join('\n\n').slice(0, limit);
}

// 把一个角色的自动唤醒配置写进后端能读到的 auto_wake_config 表。
// enabled 真正为 true 只有在「用户开了 + 该角色解析得到可用通道」时；否则写 enabled=false 让后端停掉它。
// 注意：只 upsert 配置列，不碰 schedule_day / fire_times(后端自己维护的调度状态列)——PostgREST upsert 只更新传入的列。
export async function syncAutoWakeConfig(role: Role): Promise<void> {
  try {
    const app = useAppStore.getState();
    const conn = resolveConn(role);
    const wantEnabled = !!(role.autoWake?.enabled && conn);
    // 自主社交：和唤醒各自独立的开关，只是共用这张表。同样要求解析得到可用通道(纯 A 的name后端驱动不了)。
    const wantSocial = !!(role.autoSocial?.enabled && conn);
    const clampSocial = (n: number | undefined) => Math.max(1, Math.min(10, Math.round(Number(n) || 2)));
    // 推送图标优先用公网托管头像 avatarUrl → 自动唤醒的手机推送也能显示角色的脸；回退助手头像(若是URL)。
    const iconUrl = publicRoleIconUrl(role, app.avatar.assistant);
    // 原有(0009)列：唤醒必需。社交(0010)列单独放，0010 没跑时降级只写原有列，保证唤醒同步不受影响。
    const base: Record<string, any> = {
      ai_id: role.id,
      enabled: wantEnabled,
      per_day: clampPerDay(role.autoWake?.perDay),
      base_url: conn?.baseUrl || null,
      api_key: conn?.apiKey || null,
      model: conn?.model || null,
      bark_key: app.barkKey || null,
      role_name: role.name || null,
      icon_url: iconUrl || null,
      system_prompt: buildBackgroundIdentityPrompt(role) || null,
      updated_at: new Date().toISOString(),
    };
    const social = {
      social_on: wantSocial,
      social_per_day: clampSocial(role.autoSocial?.perDay),
      role_color: role.color || null,
    };
    // 先带上社交列一起写；若 0010 未跑(列不存在)导致失败，回退只写原有列 → 唤醒照常，社交等迁移跑完再生效。
    const { error } = await supabase.from('auto_wake_config').upsert({ ...base, ...social }, { onConflict: 'ai_id' });
    if (error) await supabase.from('auto_wake_config').upsert(base, { onConflict: 'ai_id' });
  } catch { /* 表还没建/网络抖动：静默，不影响其它功能 */ }
}

/** Bark only accepts a public URL. Keeping this resolver shared makes the
 * auto-wake row and an already-running roam row switch avatars together. */
export function publicRoleIconUrl(role: Pick<Role, 'avatarUrl' | 'avatar'>, fallback = ''): string {
  const isUrl = (value?: string) => !!value && /^https?:\/\//.test(value);
  return [role.avatarUrl, role.avatar, fallback].find(isUrl) || '';
}

/**
 * 身份/用户资料保存后的单次后台同步：已有自动唤醒配置和正在漫游的会话都更新同一份身份。
 * 不创建新调度、不启动模型、不增加常驻进程；下一次后台活动自然读取新内容。
 */
export async function syncRoleIdentityPrompts(role: Role): Promise<void> {
  const app = useAppStore.getState();
  const publicIcon = publicRoleIconUrl(role, app.avatar.assistant) || '';
  // 同步一份到Fall服务器自己的通知头像目录。后续 Bark 发送只读云端目录，网页关闭不影响。
  if (publicIcon) {
    void fetch('/api/role-avatar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId: role.id, roleName: role.name || '', iconUrl: publicIcon }),
    }).catch(() => {});
  }
  if (role.autoWake || role.autoSocial) await syncAutoWakeConfig(role);
  try {
    const iconUrl = publicIcon || null;
    // 即使角色当前关闭了“随机醒来”，auto_wake_config 也可能仍保留 Bark
    // 钥匙。只更新已有行的身份字段，不创建新调度、不改 enabled，避免 Bark
    // 目录继续拿到旧头像。
    await supabase.from('auto_wake_config')
      .update({ role_name: role.name || null, icon_url: iconUrl, updated_at: new Date().toISOString() })
      .eq('ai_id', role.id);
    await supabase.from('roam_sessions')
      .update({
        system_prompt: buildBackgroundIdentityPrompt(role) || null,
        role_name: role.name || null,
        icon_url: publicRoleIconUrl(role, app.avatar.assistant) || null,
      })
      .eq('ai_id', role.id);
  } catch { /* 没有漫游表/网络抖动不拦设置保存 */ }
}

// 角色从当前 App 清单消失后，旧版留在云端的唤醒/社交/漫游行不会自己停，因而会出现
// “HTTPS 里根本没有这个角色，TA 却仍从旧网址发消息”。这里只关后台任务，不删记忆、聊天或配置行。
async function disableOrphanBackgroundJobs(currentRoleIds: string[]): Promise<void> {
  try {
    let rows: any[] = [];
    const full = await supabase.from('auto_wake_config').select('ai_id, enabled, social_on');
    if (!full.error && Array.isArray(full.data)) rows = full.data;
    else {
      // 老库还没有 social_on 列时仍至少能收掉自动唤醒残留。
      const legacy = await supabase.from('auto_wake_config').select('ai_id, enabled');
      if (Array.isArray(legacy.data)) rows = legacy.data;
    }
    const orphanIds = findOrphanBackgroundRoleIds(currentRoleIds, rows);
    if (orphanIds.length) {
      const stopped = await supabase.from('auto_wake_config')
        .update({ enabled: false, social_on: false, fire_times: [], social_fire_times: [], updated_at: new Date().toISOString() })
        .in('ai_id', orphanIds);
      if (stopped.error) {
        await supabase.from('auto_wake_config')
          .update({ enabled: false, fire_times: [], updated_at: new Date().toISOString() })
          .in('ai_id', orphanIds);
      }
    }
  } catch { /* 表/列未建或网络抖动，不阻断当前角色同步 */ }

  try {
    const active = await supabase.from('roam_sessions').select('ai_id, active').eq('active', true);
    const orphanRoamIds = findOrphanBackgroundRoleIds(currentRoleIds,
      (active.data || []).map((row: any) => ({ ...row, enabled: row.active })));
    if (orphanRoamIds.length) {
      await supabase.from('roam_sessions')
        .update({ active: false, next_run_at: null })
        .in('ai_id', orphanRoamIds);
    }
  } catch { /* 漫游表不存在/网络抖动不拦启动 */ }
}

// App 启动时调一次：把所有「用户碰过自动唤醒或自主社交」的角色配置推给后端，
// 再做一轮有界只读对表；全关时只有对表，除非发现旧网址孤儿任务才写停用。
export async function syncAllAutoWake(): Promise<void> {
  const roles = useAppStore.getState().roles;
  for (const r of roles) {
    let current = r;
    // Bark 可能忽略 ?v= 查询参数并缓存旧版固定头像路径。若本地仍有原图，启动时把旧 URL
    // 自动迁移为全新的不可变对象路径，再同步漫游与自动唤醒；用户无需重新选一遍头像。
    if (r.avatar?.startsWith('data:image/') && publicAvatarNeedsImmutablePath(r.id, r.avatarUrl)) {
      const immutableUrl = await uploadAvatarPublic(r.id, r.avatar);
      if (immutableUrl) {
        useAppStore.getState().updateRole(r.id, { avatarUrl: immutableUrl });
        current = useAppStore.getState().roles.find((role) => role.id === r.id) || r;
      }
    }
    // 六二六〇批：不只修有自动唤醒开关的行。纯漫游角色同样把 Bark 图标冻结在
    // roam_sessions；启动时逐角色做一次有界对表，旧头像无需用户重新保存即可自愈。
    await syncRoleIdentityPrompts(current);
  }
  await disableOrphanBackgroundJobs(roles.map((role) => role.id));
}

// ── auto_wake_inbox 轮询：App 开着时把自动唤醒消息落进对应角色的聊天窗口 ──
let inboxTimer: ReturnType<typeof setInterval> | null = null;
let claiming = false;

async function pollInbox(): Promise<void> {
  const roleIds = useAppStore.getState().roles.map((r) => r.id);
  if (!roleIds.length) return;
  await claimInboxFor(roleIds);
}

// 认领指定角色的收件箱消息落进聊天窗口。2026-07-11 抽出来单独导出：漫游消息现在也走 auto_wake_inbox
// （否则聊天历史里没有那条、角色下次聊天不记得自己发过）——漫游轮询(roamStore)会带着正在漫游的角色ID来调，
// 不依赖"开了自动唤醒"的角色列表，漫游角色没开唤醒也能收到。
// 二五六批·认领崩溃保险：云端行删掉→本地IndexedDB写完之间被杀App，这条主动消息两头都没了。
// 认领到的行先同步暂存localStorage，落地几秒后清；启动时发现暂存=上次半途被杀，重新落地(走普通判重防双落)。
const PENDING_CLAIM_KEY = 'xy-inbox-claim-pending';
const MINECRAFT_REMOTE_CHAT_PREFIX = '\u2063PGY_REMOTE_CHAT_V1:';

interface RemoteChatEnvelope {
  kind: 'user' | 'assistant';
  content: string;
  id: string;
  at: number;
  sameSession: boolean;
}

function decodeRemoteChat(raw: unknown): RemoteChatEnvelope | null {
  const text = String(raw || '');
  if (!text.startsWith(MINECRAFT_REMOTE_CHAT_PREFIX)) return null;
  try {
    const body = text.slice(MINECRAFT_REMOTE_CHAT_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    const padded = body + '='.repeat((4 - body.length % 4) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    const kind = parsed?.kind === 'user' ? 'user' : parsed?.kind === 'assistant' ? 'assistant' : '';
    const content = String(parsed?.content || '').trim().slice(0, 4000);
    const id = String(parsed?.id || '').replace(/[^A-Za-z0-9:_\-.]/g, '_').slice(0, 180);
    const at = Number(parsed?.at);
    if (!kind || !content || !id) return null;
    return { kind, content, id, at: Number.isFinite(at) && at > 0 ? at : Date.now(), sameSession: parsed?.sameSession === true };
  } catch { return null; }
}

function landInboxContent(aiId: string, rawContent: string, rowId: string, rowTimestamp: number): { id: string; autonomousText: string } {
  const callEnv = decodeRoleCallEnvelopeClient(rawContent);
  if (callEnv) {
    if (callEnv.kind === 'ring') {
      const createdAt = Date.parse(callEnv.createdAt) || rowTimestamp || Date.now();
      const ringUntil = Date.parse(callEnv.ringUntil) || (createdAt + 75_000);
      emitIncomingRoleCall({ id: callEnv.id, fromAiId: callEnv.fromAiId || aiId, text: callEnv.text, createdAt, ringUntil, revision: callEnv.revision });
      return { id: `ring-${callEnv.id}`, autonomousText: '' };
    }
    useChatStore.getState().pushAssistantMessage(aiId, callEnv.text, undefined, true, false, undefined, rowTimestamp, callEnv.messageId);
    noteAutonomousLanding(aiId, callEnv.text);
    return { id: callEnv.messageId, autonomousText: callEnv.text };
  }
  const remote = decodeRemoteChat(rawContent);
  if (remote) {
    if (remote.kind === 'user') useChatStore.getState().pushRemoteUserMessage(aiId, remote.content, remote.at, remote.id);
    else useChatStore.getState().pushAssistantMessage(aiId, remote.content, undefined, true, false, undefined, remote.at, remote.id);
    return { id: remote.id, autonomousText: remote.kind === 'assistant' && !remote.sameSession ? remote.content : '' };
  }
  const id = `inbox-${rowId}`;
  useChatStore.getState().pushAssistantMessage(aiId, rawContent, undefined, true, false, undefined, rowTimestamp, id);
  return { id, autonomousText: rawContent };
}

// 三五二〇批·多实例可见性：认领从「先删行独占」改为「先幂等落地、宽限期后清行」——
// 判定纯函数与宽限期常量都在 inboxClaim.ts（零依赖，契约直跑），这里只接线。
export function recoverPendingClaims(): void {
  try {
    const raw = JSON.parse(localStorage.getItem(PENDING_CLAIM_KEY) || '[]');
    if (Array.isArray(raw)) {
      for (const r of raw) {
        if (r && r.ai_id && r.content) {
          // 不带 allowDuplicate：上次其实落成了的话，10分钟内容判重会拦住，不出双气泡
          const sentAt = Date.parse(String(r.created_at || ''));
          landInboxContent(String(r.ai_id), String(r.content), String(r.id || ''), Number.isFinite(sentAt) ? sentAt : Date.now());
        }
      }
    }
    localStorage.removeItem(PENDING_CLAIM_KEY);
  } catch { /* 坏档清掉即可 */ try { localStorage.removeItem(PENDING_CLAIM_KEY); } catch { /* 忽略 */ } }
}
export async function claimInboxFor(ids: string[]): Promise<void> {
  if (claiming || !ids.length) return;
  claiming = true;
  try {
    // auto_wake_inbox 已锁掉 anon SELECT；浏览器直读会得到 42501，却曾被 catch 静默吞掉，
    // 造成 Bark 已到而聊天框永远没有。现在统一走带接入密钥的Fall服务器收件口。
    // 最多翻4页，避免宽限期内已经落过的旧行占满第一页、把刚到的新消息堵15分钟。
    // 旧积压超过200条时，服务端会先清理本轮已过宽限期的页，下一次30秒轮询继续接，不丢行。
    const data: any[] = [];
    const pageSize = 50;
    for (let page = 0; page < 4; page++) {
      const response = await fetch(`/api/role-inbox?aiIds=${encodeURIComponent(ids.join(','))}&limit=${pageSize}&offset=${page * pageSize}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`role-inbox HTTP ${response.status}`);
      const payload = await response.json().catch(() => ({}));
      const rows = Array.isArray(payload?.rows) ? payload.rows : [];
      data.push(...rows);
      if (rows.length < pageSize) break;
    }
    if (!data || !data.length) return;
    // 二五九批·自审修正：pending用旧档播种——上一会话半途被杀留下的未消费存档(消息唯一副本)
    // 以前会被这次认领的setItem整个盖掉(3秒恢复还没跑就没了)。先合并再追加，谁都不丢。
    const pending: Array<{ id?: string; ai_id: string; content: string; created_at?: string }> = (() => {
      try { const o = JSON.parse(localStorage.getItem(PENDING_CLAIM_KEY) || '[]'); return Array.isArray(o) ? o : []; } catch { return []; }
    })();
    let landed = 0;
    for (const row of data as any[]) {
      const content = String(row.content || '').trim();
      if (!content) continue;
      // 三五二〇批·幂等落地代替删行独占：本实例已有同ID消息=这行只是还没过宽限期，跳过——
      // 绝不重复落地、绝不重复记「落地回灌」账。先查内存态；冷启动首轮可能跑在 loadCache 装回之前，
      // 内存看不见≠没落过，再查一次本地库(同键)。查库失败按"没落过"放行(同键覆盖零副作用，绝不丢消息)。
      const callEnv = decodeRoleCallEnvelopeClient(content);
      if (callEnv?.kind === 'ring') {
        const createdAt = Date.parse(callEnv.createdAt) || Date.now();
        const ringUntil = Date.parse(callEnv.ringUntil) || (createdAt + 75_000);
        emitIncomingRoleCall({ id: callEnv.id, fromAiId: callEnv.fromAiId || String(row.ai_id), text: callEnv.text, createdAt, ringUntil, revision: callEnv.revision });
        continue;
      }
      const remote = decodeRemoteChat(content);
      const landedId = callEnv?.messageId || remote?.id || inboxLandedMessageId(String(row.id));
      if (useChatStore.getState().messages.some((m) => m.id === landedId)) continue;
      if (await cacheGet('messages', landedId).then((v) => !!v).catch(() => false)) continue;
      // 每一行 inbox 都是一件独立发生的事；即使两趟回程文字碰巧相同，也不能被普通聊天的10分钟内容去重吞掉。
      pending.push({ id: String(row.id), ai_id: String(row.ai_id), content, created_at: String(row.created_at || '') || undefined });
      try { localStorage.setItem(PENDING_CLAIM_KEY, JSON.stringify(pending)); } catch { /* 存不进保险就裸奔这一条 */ }
      const sentAt = Date.parse(String(row.created_at || ''));
      if (remote || callEnv) {
        landInboxContent(row.ai_id, content, String(row.id), Number.isFinite(sentAt) ? sentAt : Date.now());
      } else {
        // 普通漫游/唤醒保留既有逐字接线，避免 Minecraft 信封分支改变原投递的幂等与崩溃保险顺序。
        useChatStore.getState().pushAssistantMessage(row.ai_id, content, undefined, true, false, undefined, Number.isFinite(sentAt) ? sentAt : undefined, `inbox-${String(row.id)}`);
        // 二二一批·落地回灌：续用型通道(CLI/桥接resume)的官方会话里没有这条——记账，下一轮开口时告知TA一次
        noteAutonomousLanding(row.ai_id, content);
      }
      landed++;
    }
    // 清理也交给服务端：它只删除已过15分钟宽限期的行；宽限期内各设备都能拿到同一稳定ID。
    // 即使本实例已经落过，仍需 ack，让服务端在行龄到线后完成幂等清理。
    if (data.length) {
      void fetch('/api/role-inbox/ack', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: data.map((row: any) => String(row.id)) }),
      }).catch(() => {});
    }
    // IDB写入是异步的，给它几秒落稳再撤保险；这几秒内被杀=下次启动 recoverPendingClaims 补落
    if (landed) setTimeout(() => { try { localStorage.removeItem(PENDING_CLAIM_KEY); } catch { /* 忽略 */ } }, 6000);
  } catch { /* 网络抖动忽略 */ } finally {
    claiming = false;
  }
}

// 回前台立即拉一次(2026-07-10 治"切后台回来恢复慢")：后台时浏览器把定时器全冻结，
// 回来要干等下一个30秒周期。现在一回前台马上拉，唤醒/漫游发的消息秒级落进聊天。
export function pokeInboxNow(): void { void pollInbox(); }

// inbox 是多个功能共用的投递箱：App 启动后始终轻量轮询，否则没开自动唤醒的角色收不到“从小镇回来了”。
export function ensureAutoWakeInbox(): void {
  if (!inboxTimer) {
    // 二五八批：接上二五六批写好却忘了接线的认领崩溃保险——延迟3秒等loadCache把消息装回来，
    // 判重才有据可依(太早跑=消息列表还空,补落会双气泡)。
    setTimeout(() => { try { recoverPendingClaims(); } catch { /* 保险失败不拦轮询 */ } }, 3000);
    pollInbox();
    inboxTimer = setInterval(() => { pollInbox().catch(() => {}); }, 30000);
  }
}
