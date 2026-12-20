// 二三四三批：斗地主中途续局——快照编解码与严格校验（纯函数，localStorage 归 store 管）。
// 背景：重游戏四家（平行时空2051前身/跑团/游戏卡2052/生态瓶2051）都有存档后，斗地主是家族里
// 最后一个裸奔的长对局：一局十几分钟，页面卸载 useEffect 直接 reset 清局，中途退出全丢。
// 纪律与 ecoSave 同款：conn/persona 刻意不落盘（续局时从角色表现配，密钥不进 localStorage）；
// 坏账（缺键/类型不对/牌点越界/牌型烂）一律 null——入口按「没有存档」处理，绝不半局恢复。
import { parseCombo } from './doudizhu.ts';

export const DDZ_SAVE_KEY = 'pgy-ddz-save-v1';
export const DDZ_LOG_MAX = 30;

export interface DdzSavedPlayer {
  aiId: string; name: string; isUser: boolean; color?: string;
  hand: number[];
  /** 桌面上它最近出的牌：null=不要，undefined=本圈还没动过 */
  lastCards?: number[] | null;
  /** 二七〇〇批：开局冻结的往局回忆行（只AI座有；随档保真=续局 system 字节不变）。坏了只丢字段不连坐。 */
  echo?: string;
}
export interface DdzSavedLog { player: number; text: string }

export interface DdzSnapshot {
  players: DdzSavedPlayer[];   // 恰3人：0=用户，1、2=AI
  landlord: number;            // 0..2（只存 playing 阶段，地主必已定）
  bottom: number[];            // 底牌3张（结算展示用）
  turn: number;                // 0..2 轮到谁
  lastPlayer: number | null;   // 要压过的那手是谁出的（null=自由出）
  lastCards: number[] | null;  // 那手的牌点（恢复时 parseCombo 重建牌型；与 lastPlayer 同生同灭）
  log: DdzSavedLog[];          // 流水尾（封顶 DDZ_LOG_MAX）
  sessionKey?: string;         // 二二四一批桥接会话钥匙随局存续——续局后两个AI接原线程，不重付人设
  savedAt: number;
}

const isCard = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 3 && v <= 17;
const isHand = (h: unknown, min: number): h is number[] => Array.isArray(h) && h.length >= min && h.length <= 20 && h.every(isCard);
const isSeat = (v: unknown): v is number => v === 0 || v === 1 || v === 2;

export function encodeDdzSnapshot(s: DdzSnapshot): string {
  return JSON.stringify({
    players: s.players.map((p) => ({ aiId: p.aiId, name: p.name, isUser: p.isUser, color: p.color, hand: p.hand, lastCards: p.lastCards, echo: p.echo })),
    landlord: s.landlord, bottom: s.bottom, turn: s.turn,
    lastPlayer: s.lastPlayer, lastCards: s.lastCards,
    log: s.log.slice(-DDZ_LOG_MAX), sessionKey: s.sessionKey, savedAt: s.savedAt,
  });
}

/** 坏账一律 null。手牌全≥1张（有人打空=对局已结束，不该有档）。 */
export function decodeDdzSnapshot(raw: string | null | undefined): DdzSnapshot | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    const ps = j?.players;
    if (!Array.isArray(ps) || ps.length !== 3) return null;
    if (ps[0]?.isUser !== true || ps[1]?.isUser !== false || ps[2]?.isUser !== false) return null;
    const players: DdzSavedPlayer[] = [];
    let total = 0;
    for (const p of ps) {
      if (typeof p?.aiId !== 'string' || !p.aiId || typeof p?.name !== 'string' || !p.name) return null;
      if (!isHand(p.hand, 1)) return null;
      total += p.hand.length;
      // lastCards：null/缺省照收；给了就必须全是合法牌点（烂了整档拒收，不猜）
      let lastCards: number[] | null | undefined;
      if (p.lastCards === null) lastCards = null;
      else if (Array.isArray(p.lastCards)) { if (!p.lastCards.every(isCard)) return null; lastCards = p.lastCards; }
      players.push({
        aiId: p.aiId, name: p.name, isUser: p.isUser === true, color: typeof p.color === 'string' ? p.color : undefined,
        hand: [...p.hand].sort((a, b) => a - b), lastCards,
        // 回忆行是佐料：类型不对只丢这个字段，不整档拒收（对齐 eco history 容忍纪律）
        echo: typeof p.echo === 'string' && p.echo ? p.echo.slice(0, 300) : undefined,
      });
    }
    if (total > 54) return null;
    if (!isSeat(j.landlord) || !isSeat(j.turn)) return null;
    if (!Array.isArray(j.bottom) || j.bottom.length !== 3 || !j.bottom.every(isCard)) return null;
    // 场上要压的那手：要么都空（自由出），要么都在且牌型必须能重新解析成合法牌
    let lastPlayer: number | null = null; let lastCards: number[] | null = null;
    if (j.lastPlayer !== null && j.lastPlayer !== undefined) {
      if (!isSeat(j.lastPlayer) || !Array.isArray(j.lastCards) || !j.lastCards.every(isCard)) return null;
      if (parseCombo(j.lastCards).type === 'invalid') return null;
      lastPlayer = j.lastPlayer; lastCards = [...j.lastCards].sort((a: number, b: number) => a - b);
    } else if (j.lastCards !== null && j.lastCards !== undefined) return null;
    const log: DdzSavedLog[] = Array.isArray(j.log)
      ? j.log.filter((it: any) => isSeat(it?.player) && typeof it?.text === 'string' && it.text)
        .slice(-DDZ_LOG_MAX).map((it: any) => ({ player: it.player, text: String(it.text).slice(0, 160) }))
      : [];
    return {
      players, landlord: j.landlord, bottom: [...j.bottom].sort((a: number, b: number) => a - b), turn: j.turn,
      lastPlayer, lastCards, log,
      sessionKey: typeof j.sessionKey === 'string' && j.sessionKey ? j.sessionKey.slice(0, 40) : undefined,
      savedAt: typeof j.savedAt === 'number' && Number.isFinite(j.savedAt) ? j.savedAt : 0,
    };
  } catch { return null; }
}
