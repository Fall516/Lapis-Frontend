// 一三五四批（巡检件）·/api/sub-quota 统一客户端：额度卡开机秒显 + 重复请求去重。
// 病根（2026-08-12 线上实测）：开机同秒内主页额度卡、聊天角标、Layout 顶条各自
// fetch('/api/sub-quota')，上游桥接一次查询要 1.6~5.2s——同样的查询白跑多次，
// 且卡片没有"上次读数"概念，每次开机都要空等一轮网络才有数字。
// 修法：① 进行中请求按【完整请求体】去重合并（换血台账 ledger 体与普通体天然分键，
//        绝不误合）；② 每键在 localStorage 落一份「上次读数」快照，卡片挂载先吃
//        快照秒显、网络返回再对新——快照只存 response.ok 且无 error 标记的载荷，
//        身份敏感字段（claudeAuth 等）随载荷原样存取，消费端沿用自己的身份纪律
//        （七九〇：setup-token 不复用 OAuth 名字）。
// 一七〇〇批：去重+快照机制抽入 quotaClientCore 供 relay-quota 复用；本端点对外
// 行为与 localStorage 键格式（前缀+键序归一化完整 JSON）与一三五四完全一致，
// 线上已落的快照继续可读。
// 二〇二〇批：入库白名单裁剪。线上体积审计实测三个快照键各 42KB（合计 126KB），
// 大头全是水化根本不读的诊断/轮换元数据（codex.recentTurns 回合明细 5.2KB、stats
// 6.8KB、rotationMeta 4KB、rotatedAt 2.7KB……）。白名单以水化消费方为准：
//   parseClaudeQuotaPayload → claudeAuth / claude5h / stats.runtime / usageDebug / hint
//   parseCodexQuotaPayload  → codexQuota / ok / hint
//   GptQuotaCard 续聊账     → codex 的小标量（input/cacheRead/resume/full…）
//   genericSubscriptionText → ok / badge / reset
// 裁剪后单快照 <1KB。旧 42KB 快照是新形态的超集，读取双向兼容，不 bump 版本号，
// 线上已有快照的开机秒显不断档；fetchQuota 返回值仍是完整载荷（真实应答路径的
// 台账喂养 updateClaudeQuotaWindowAudit、OAuth 账户名等吃全量，纪律不变）。

// 二二五〇批：白名单补录二〇〇〇「额度去哪了」面板这个水化消费方（二〇二〇推导时漏记，
// 快照秒显对面板失效，更糟的是缓存渲染缺 economy 会把「✓没发现异常烧账」的陈旧全绿
// 闪现几秒、盖住真红旗）。补录仍守瘦身纪律：
//   QuotaBurnPanel → stats.daily(限最近两天，面板只读今天，留昨天防跨零点空窗)
//                    / stats.live 只留 economy(旗+轮数实测) 与 byPurpose(今天账的回退榜)
//                    / codex.byPurpose(GPT累计榜回退) 与 codex.daily(同限两天)
// 二〇八〇批：为右上角解释真实消耗，Claude/GPT/API逐轮与任务/尝试链各只留最近20条；
// 仍不恢复旧版无界明细，历史聚合账继续由 daily/byPurpose 承担。

import { createQuotaClient, type QuotaBody, type QuotaCacheHit } from './quotaClientCore.ts';
import { noteClaudeCacheLeaseDisabled } from './claudeCacheLeasePlanner.ts';

type SubQuotaBody = QuotaBody;

/** 日账瘦身：只留键序最大的两天（今天+昨天）。面板只读今天；跨零点旧快照自然退空。 */
const slimDailyLedger = (daily: any): any => {
  if (!daily || typeof daily !== 'object' || !daily.days || typeof daily.days !== 'object') return daily;
  const keep = Object.keys(daily.days).sort().slice(-2);
  const days: Record<string, unknown> = {};
  for (const k of keep) days[k] = daily.days[k];
  return { ...daily, days };
};

/** 快照白名单：等价性由契约锁死（parse(裁剪(x)) 必须 === parse(x)，见二〇二〇契约）。 */
export const subQuotaSnapshotShape = (payload: any): any => {
  if (!payload || typeof payload !== 'object') return payload;
  const { ok, hint, badge, reset, claudeAuth, claude5h, leaseDisabled, currentSession, usageDebug, codexQuota, stats, codex, apiUsage, requestAttempts, usageAttempts } = payload;
  return {
    ok, hint, badge, reset, claudeAuth, claude5h, leaseDisabled, currentSession, usageDebug, codexQuota,
    // 二三四〇批：API计费通道台账（透视卡第三通道）。榜与旗都小；最近笔明细出局同瘦身纪律
    apiUsage: apiUsage && typeof apiUsage === 'object'
      ? { ...apiUsage, recent: Array.isArray(apiUsage.recent) ? apiUsage.recent.slice(-20) : apiUsage.recent }
      : apiUsage,
    requestAttempts: Array.isArray(requestAttempts) ? requestAttempts.slice(-20) : requestAttempts,
    usageAttempts: Array.isArray(usageAttempts) ? usageAttempts.slice(-20) : usageAttempts,
    // stats：runtime（busy/代理保险丝判定）+透视卡要吃的 daily 近两天与 live 的
    // economy/byPurpose；live.turns 逐轮明细只走真实应答（瘦身大头）
    stats: stats && typeof stats === 'object'
      ? {
        runtime: stats.runtime,
        daily: slimDailyLedger(stats.daily),
        live: stats.live && typeof stats.live === 'object'
          ? { economy: stats.live.economy, byPurpose: stats.live.byPurpose, turns: Array.isArray(stats.live.turns) ? stats.live.turns.slice(-20) : undefined }
          : stats.live,
      }
      : stats,
    // codex 保留小标量（续聊/全量/缓存命中账）+分用途榜（透视卡GPT回退榜）+近两天日账；
    // 回合明细 recentTurns 照旧出局
    codex: codex && typeof codex === 'object'
      ? { ...codex, recentTurns: Array.isArray(codex.recentTurns) ? codex.recentTurns.slice(-20) : undefined, daily: slimDailyLedger(codex.daily) }
      : codex,
  };
};

const client = createQuotaClient({ endpoint: '/api/sub-quota', cachePrefix: 'pgy:subquota:v1:', snapshotOf: subQuotaSnapshotShape, maxLocalSnapshotBytes: 16 * 1024 });

export type SubQuotaCacheHit = QuotaCacheHit;

/** 读上次成功读数（无缓存/损坏返回 null，绝不抛错阻塞渲染）。 */
export function readSubQuotaCache(body: SubQuotaBody): SubQuotaCacheHit | null {
  return client.readCache(body);
}

/**
 * 统一取数：同一请求体的并发调用共享同一网络往返；成功载荷落快照供下次开机秒显。
 * 载荷/错误语义与直接 fetch 完全一致（json 解析失败回 {}，网络错误向上抛）。
 */
export function fetchSubQuota(body: SubQuotaBody): Promise<any> {
  return client.fetchQuota(body).then((payload) => {
    // D4（0911）：桥接宣告缓存短租约整体停用 → 保温计划器直接不排期；
    // 旧桥接没有该字段时显式回落，保持旧行为。
    noteClaudeCacheLeaseDisabled(payload?.leaseDisabled === true);
    return payload;
  });
}

/** 仅测试用：清空进行中表，避免用例间串味。 */
export function __resetSubQuotaInflightForTest() {
  client.resetInflightForTest();
}
