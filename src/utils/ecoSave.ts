// 瓶中生态 · 续瓶存档（二〇五一批）。
// 病根：页面卸载钩子直接 reset()——切页/误触返回/更新重载=整瓶清零零提示；平行世界/跑团/游戏卡
// 三家早有"每回合落档+继续上一局"，生态瓶是漏网之鱼。本模块只管快照的编解码与严格校验（纯函数，
// node 可直测）；localStorage 读写留在 store 侧。纪律与 coc 存档同款：**不存 conn/persona**——
// 恢复时从当前角色表重建通道与人设，钥匙绝不落盘。
import type { Pond } from './ecosystem';

export const ECO_SAVE_KEY = 'pgy-eco-save-v1';

/** 二三四一批：瓶史一条——第几回合出的什么大事（灭绝/爆发）。 */
export interface EcoHistoryItem { tick: number; text: string }
export const ECO_HISTORY_MAX = 6;

export interface EcoSnapshot {
  pond: Pond;
  aiId: string;
  name: string;
  color?: string;
  savedAt: number;
  /** 二二四一批：桥接会话钥匙随瓶存续——续瓶后点评接着同一条线程，不用重付人设。可选=老档兼容。 */
  sessionKey?: string;
  /** 二三四一批：近几条大事随瓶存续（新→旧）——auto模式1.2秒一拍事件转瞬即逝，续瓶回来得知道瓶里发生过什么。可选=老档兼容。 */
  history?: EcoHistoryItem[];
  /** 二七九〇批：开局冻结的往局回忆行随瓶存续——续瓶点评的 system 与原线程字节一致。可选=老档兼容，坏了只丢字段。 */
  echo?: string;
}

export function encodeEcoSnapshot(s: EcoSnapshot): string {
  return JSON.stringify({ pond: s.pond, aiId: s.aiId, name: s.name, color: s.color, savedAt: s.savedAt, sessionKey: s.sessionKey, history: s.history, echo: s.echo });
}

/** 瓶史宽容校验：整体烂/条目烂只丢瓶史不废整瓶（与 sessionKey 同款「可选字段坏了不连坐」纪律）。 */
function sanitizeHistory(raw: unknown): EcoHistoryItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: EcoHistoryItem[] = [];
  for (const it of raw) {
    if (out.length >= ECO_HISTORY_MAX) break;
    const tick = (it as any)?.tick; const text = (it as any)?.text;
    if (typeof tick !== 'number' || !Number.isFinite(tick) || tick < 0) continue;
    if (typeof text !== 'string' || !text) continue;
    out.push({ tick, text: text.slice(0, 60) });
  }
  return out.length ? out : undefined;
}

const isCount = (v: unknown, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= hi;

/** 坏账（缺键/类型不对/越界/JSON烂）一律返回 null——入口按"没有存档"处理，绝不半瓶恢复。 */
export function decodeEcoSnapshot(raw: string | null | undefined): EcoSnapshot | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    const p = j?.pond;
    if (!p || !isCount(p.algae, 120) || !isCount(p.small, 999) || !isCount(p.big, 999)) return null;
    if (typeof p.tick !== 'number' || !Number.isFinite(p.tick) || p.tick < 0) return null;
    if (typeof j.aiId !== 'string' || !j.aiId || typeof j.name !== 'string' || !j.name) return null;
    return {
      pond: { algae: p.algae, small: p.small, big: p.big, tick: p.tick },
      aiId: j.aiId,
      name: j.name,
      color: typeof j.color === 'string' ? j.color : undefined,
      savedAt: typeof j.savedAt === 'number' && Number.isFinite(j.savedAt) ? j.savedAt : 0,
      sessionKey: typeof j.sessionKey === 'string' && j.sessionKey ? j.sessionKey.slice(0, 40) : undefined,
      history: sanitizeHistory(j.history),
      echo: typeof j.echo === 'string' && j.echo ? j.echo.slice(0, 300) : undefined,
    };
  } catch { return null; }
}

/** 值得留档吗：一回合没走又什么都没投过（原封初始瓶）不留，避免"继续上一瓶"卡对空瓶弹脸。 */
export function worthSaving(pond: Pond): boolean {
  return pond.tick > 0 || pond.algae !== 40 || pond.small !== 10 || pond.big !== 2;
}
