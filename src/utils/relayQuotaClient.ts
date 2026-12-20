// 一七〇〇批（巡检件）·/api/relay-quota 统一客户端：API 余额卡/角标开机秒显 + 去重。
// 一三五四把三张订阅卡治好后，第四张卡（自定义 API 通道的余额卡）与聊天角标的
// 中转余额仍是裸 fetch：开机与换角色都要空等一轮上游（中转站计费接口普遍 1~3s）
// 才有数字，且卡片与角标同秒各查一次。此处复用 quotaClientCore 同款机制补齐。
// 键做摘要而不用完整 JSON：请求体含 apiKey 明文，不往 localStorage 键名里复写一份
// （连接数为个位数，双哈希+长度指纹的碰撞概率可忽略；显示层缓存即使误合并，
// 后果也只是余额短暂串显、下一拍真实应答立即纠正）。
// 上游查不到余额时，服务端自己的真实调用账仍可秒显；只有余额和调用账都没有才不落快照。

import { createQuotaClient, sortedBodyKey, type QuotaBody, type QuotaCacheHit } from './quotaClientCore.ts';

type RelayQuotaBody = QuotaBody;

const digestKey = (body: RelayQuotaBody): string => {
  const raw = sortedBodyKey(body);
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    h1 = ((h1 * 33) ^ code) >>> 0;
    h2 = (h2 * 31 + code) >>> 0;
  }
  return `${h1.toString(36)}-${h2.toString(36)}-${raw.length.toString(36)}`;
};

const client = createQuotaClient({
  endpoint: '/api/relay-quota',
  // v4 丢弃 v3 里仍可能保存的 9,999,994（全9上限扣过少量用量）占位快照。
  cachePrefix: 'pgy:relayquota:v4:',
  keyOf: digestKey,
  cacheIf: (payload) => (
    (payload?.available != null && !isRelayQuotaPlaceholder(payload.available))
    || Number(payload?.usage?.calls) > 0
  ),
});

export type RelayQuotaCacheHit = QuotaCacheHit;

/** 读上次成功余额（无缓存/损坏返回 null，绝不抛错阻塞渲染）。 */
export function readRelayQuotaCache(body: RelayQuotaBody): RelayQuotaCacheHit | null {
  return client.readCache(body);
}

/**
 * 统一取数：同一 {baseUrl,apiKey} 的并发调用共享同一网络往返；
 * available!=null 的载荷落快照供下次开机/换角色秒显。
 */
export function fetchRelayQuota(body: RelayQuotaBody): Promise<any> {
  return client.fetchQuota(body);
}

/** 99999 / 9999994 这类接近全9的数是部分中转站的占位上限，不是真实可用余额。 */
export function isRelayQuotaPlaceholder(value: unknown): boolean {
  const normalized = String(value ?? '').trim().replace(/[$,\s]/g, '');
  if (/^9{5,}(?:\.0+)?$/.test(normalized)) return true;
  const numeric = Number(normalized);
  if (Number.isFinite(numeric) && numeric >= 0) {
    const whole = Math.floor(numeric);
    const digits = String(whole).length;
    if (digits >= 5 && digits <= 15) {
      const allNines = (10 ** digits) - 1;
      if (allNines - whole >= 0 && allNines - whole <= 100) return true;
    }
  }
  // 客户端再兜一层：真实可核对的 API 余额不应以十亿计；这个阈值也覆盖
  // 老服务端把 9999999999999999 / 500000 换成约 200 亿后留下的载荷。
  return Number.isFinite(numeric) && numeric >= 1_000_000_000;
}

/** 成功载荷的展示文案；占位值与查不到都返回 null，绝不再把 9999999 冒充余额。 */
export function relayBalanceLabel(payload: any): string | null {
  return payload?.available != null && !isRelayQuotaPlaceholder(payload.available)
    ? `余额 ${payload.unit === 'USD' ? '$' : ''}${payload.available}`
    : null;
}

function compactTokenCount(value: number): string {
  const n = Math.max(0, Math.floor(value || 0));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}m`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return String(n);
}

/**
 * API 没有统一的“剩余百分比”。按次连接显示真实调用次数；按量连接优先显示平台真余额，
 * 查不到余额时显示服务器从真实应答 usage 累计的 token。两种都不靠估算伪造剩余数。
 */
export function relayQuotaDisplay(payload: any, requestedMode?: 'token' | 'request'): { label: string; sub?: string; note?: string } {
  const mode = requestedMode === 'token' || payload?.billingMode === 'token' ? 'token' : 'request';
  const usage = payload?.usage || {};
  const calls = Math.max(0, Math.floor(Number(usage.calls) || 0));
  const tokens = Math.max(0, Math.floor((Number(usage.in) || 0) + (Number(usage.out) || 0) + (Number(usage.read) || 0)));
  const missing = Math.max(0, Math.floor(Number(usage.usageMissing) || 0));
  // 这里是服务端从当前 API 连接真实模型应答 usage 累加的数字；有缺失回合时明确写“≥”，不把下限冒充精确总数。
  const tokenLabel = `${missing > 0 ? '≥' : ''}${compactTokenCount(tokens)} token`;
  const balance = relayBalanceLabel(payload);
  const placeholder = payload?.placeholder || isRelayQuotaPlaceholder(payload?.available);
  if (placeholder) {
    return {
      label: mode === 'request' ? `按次 ${calls}次 · ${tokenLabel}` : `按量 · ${tokenLabel}`,
      sub: '余额暂不可读',
      note: `平台返回的是接近全 9 的占位上限；它不是真实余额，也不能据此判断是否不限额。${missing ? ` 另有${missing}笔站方没回 usage，token 只显示已知下限。` : ''}`,
    };
  }
  const placeholderNote = '';
  if (mode === 'request') {
    return {
      label: `按次 ${calls}次 · ${tokenLabel}`,
      sub: balance || undefined,
      note: [`token 来自当前 API 连接的真实模型应答 usage；次数从云端记账上线后累计。${missing ? ` 有${missing}笔站方没回 usage，所以这里是已知下限。` : ''}`, '不会为省 token 改写回复。', placeholderNote].filter(Boolean).join(' '),
    };
  }
  if (balance) {
    return {
      label: `按量 · ${tokenLabel}`,
      sub: balance,
      note: [`云端已记 ${calls} 次真实模型应答。${missing ? ` 另有${missing}笔站方没回 usage，token 只显示已知下限。` : ''}`, placeholderNote].filter(Boolean).join(' '),
    };
  }
  return {
    label: `按量 · ${tokenLabel}`,
    note: [`平台未提供可核对余额；这里是云端从当前 API 连接真实模型应答 usage 累计的输入、输出和缓存读取量。${missing ? ` 有${missing}笔站方没回 usage，所以显示“≥”已知下限。` : ''}`, placeholderNote].filter(Boolean).join(' '),
  };
}

/** 仅测试用：清空进行中表，避免用例间串味。 */
export function __resetRelayQuotaInflightForTest() {
  client.resetInflightForTest();
}
