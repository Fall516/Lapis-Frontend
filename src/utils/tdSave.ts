// 二三四四批：字里塔防中途续守——快照编解码与严格校验（纯函数，localStorage 归 store 管）。
// 背景：斗地主2343收档后，塔防是长对局家族剩下的一个——守到第七八波要十来分钟，
// 页面卸载 reset 直接清光。塔防天然有稳定点：波与波之间的「备战」（场上无怪、无定时器悬空），
// 只在备战拍存档；波进行中不存（怪阵/出怪队列是瞬态，续守一律从整波开头打）。
// 纪律与 ecoSave/ddzSave 同款：conn/persona 不落盘；坏账一律 null 整拒；wave>1 才值得留档
// （第一波还没打=没有可丢的进度，不留噪音档）。
import { BASE_HP, MAX_WAVE } from './towerdef.ts';

export const TD_SAVE_KEY = 'pgy-td-save-v1';

export interface TdSnapshot {
  wave: number;                          // 2..MAX_WAVE（下一波打第几波）
  baseHP: number;                        // 1..BASE_HP（0=已输，不该有档）
  coins: number;
  towers: { arrow: number; cannon: number };
  aiId: string; name: string; color?: string;
  sessionKey?: string;                   // 二二四一批桥接会话钥匙随局存续——续守后喊话接原线程
  /** 二七九〇批：开局冻结的往局回忆行随档存续——续守喊话的 system 与原线程字节一致。可选=老档兼容。 */
  echo?: string;
  savedAt: number;
}

const isCount = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

export function encodeTdSnapshot(s: TdSnapshot): string {
  return JSON.stringify({ wave: s.wave, baseHP: s.baseHP, coins: s.coins, towers: { arrow: s.towers.arrow, cannon: s.towers.cannon }, aiId: s.aiId, name: s.name, color: s.color, sessionKey: s.sessionKey, echo: s.echo, savedAt: s.savedAt });
}

export function decodeTdSnapshot(raw: string | null | undefined): TdSnapshot | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (!isCount(j?.wave, 2, MAX_WAVE)) return null;
    if (!isCount(j?.baseHP, 1, BASE_HP)) return null;
    if (!isCount(j?.coins, 0, 999999)) return null;
    if (!isCount(j?.towers?.arrow, 0, 999) || !isCount(j?.towers?.cannon, 0, 999)) return null;
    if (typeof j.aiId !== 'string' || !j.aiId || typeof j.name !== 'string' || !j.name) return null;
    return {
      wave: j.wave, baseHP: j.baseHP, coins: j.coins,
      towers: { arrow: j.towers.arrow, cannon: j.towers.cannon },
      aiId: j.aiId, name: j.name, color: typeof j.color === 'string' ? j.color : undefined,
      sessionKey: typeof j.sessionKey === 'string' && j.sessionKey ? j.sessionKey.slice(0, 40) : undefined,
      echo: typeof j.echo === 'string' && j.echo ? j.echo.slice(0, 300) : undefined,
      savedAt: typeof j.savedAt === 'number' && Number.isFinite(j.savedAt) ? j.savedAt : 0,
    };
  } catch { return null; }
}
