// 生图统一入口（2026-07-06 通道能力修复⑦）：
// 梦境页"画出这个梦" / 聊天自动生图([画图:]/[自拍:]) / 漫游明信片 三处共用这一份
// "生图服务可用性判断 + 调用"，行为一致——生图服务(设置→生图服务)与聊天通道完全解耦，
// 用户聊天用哪条通道(gpt5.5订阅/中转站/CLI)都不影响画图，只看生图服务本身配没配好。
import { useAppStore } from '../stores/appStore';

export const IMG_HINT_NOT_CONFIGURED = '还没配置生图服务：到「设置 → 生图服务」选一条中转站 API 通道和生图模型';
export const IMG_HINT_BRIDGE = '生图服务当前选的是「订阅·桥接」通道（GPT/Claude 命令行），它不能生图：到「设置 → 生图服务」换成一条中转站 API 通道';

/** 订阅·桥接(CLI)的地址特征：8787 端口。桥接只有聊天接口，没有 /images/generations。 */
export function isBridgeUrl(u?: string): boolean {
  return /:8787(\/|$)/.test(String(u || ''));
}

export type ImageServiceCheck =
  | { ok: true; svc: { baseUrl: string; apiKey: string; model: string } }
  | { ok: false; reason: string };

/** 生图服务当前能不能用。不能用时给出明确的中文原因(直接可显示给用户)。 */
export function checkImageService(): ImageServiceCheck {
  const svc = useAppStore.getState().imageService;
  if (!svc?.baseUrl || !svc?.apiKey || !svc?.model) return { ok: false, reason: IMG_HINT_NOT_CONFIGURED };
  if (isBridgeUrl(svc.baseUrl)) return { ok: false, reason: IMG_HINT_BRIDGE };
  return { ok: true, svc: { baseUrl: svc.baseUrl, apiKey: svc.apiKey, model: svc.model } };
}

/** 把不同中转站的额度错误统一成人能看懂的提示；403 也可能是余额不足，不能一概报成 key 失效。 */
export function normalizeImageError(raw: unknown, status?: number): string {
  const detail = typeof raw === 'string' ? raw : '';
  if (status === 402 || status === 429 || /INSUFFICIENT[_ -]?BALANCE|insufficient\s+(?:account\s+)?balance|余额不足|额度不足|quota\s+exceeded|billing/i.test(detail)) {
    return '生图通道的额度或余额不足了，请充值或换一条可用的生图 API 通道';
  }
  return detail || '生图失败';
}

/** 生一张图：统一走后端 /api/relay-image。失败时 msg 一定是句能看懂的中文。 */
export async function genImage(prompt: string, opts?: { size?: string }): Promise<{ ok: boolean; url?: string; msg?: string }> {
  const chk = checkImageService();
  if (!chk.ok) return { ok: false, msg: chk.reason };
  try {
    const r = await fetch('/api/relay-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: chk.svc.baseUrl, apiKey: chk.svc.apiKey, model: chk.svc.model, prompt, size: opts?.size }),
    });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok || !d?.url) return { ok: false, msg: normalizeImageError(d?.error, r.status) };
    return { ok: true, url: d.url };
  } catch (e: any) {
    return { ok: false, msg: e?.message || '生图失败（网络问题）' };
  }
}
