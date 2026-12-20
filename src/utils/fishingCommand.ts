/**
 * TA常把“卖掉这几条”写成 `sell id1 id2 id3`，而上游引擎一条sell只接受一个目标。
 * 这里只展开明确的实例ID列表；species/item/all保持原样，绝不擅自扩大出售范围。
 */
export function expandMultiSell(parts: string[], maxCommands = 8): string[] | null {
  const expanded: string[] = [];
  for (const part of parts) {
    const m = part.match(/^sell\s+(.+)$/i);
    const target = m?.[1]?.trim() || '';
    if (m && !/^(?:all|species\b|item\b)/i.test(target)) {
      const ids = target.split(/[\s,，、]+/).filter(Boolean);
      if (ids.length > 1 && ids.every((id) => /^[a-z0-9_]+$/i.test(id))) {
        expanded.push(...ids.map((id) => `sell ${id}`));
        if (expanded.length > maxCommands) return null;
        continue;
      }
    }
    expanded.push(part);
    if (expanded.length > maxCommands) return null;
  }
  return expanded;
}

export interface FishingCommandContext {
  catches?: Array<{ instance_id?: string; fish_id?: string; fish?: { name?: string } }>;
  encyclopedia?: Array<{ id?: string; name?: string }>;
  locations?: Array<{ id?: string; name?: string }>;
}

const FISH_HEAD = /^(?:status|shop|ration|buy|cast|dive|choose|surface|goto|inventory|sell|open|encyclopedia|look|状态|商店|救急|领饵|购买|买|抛竿|下竿|钓|潜水|选择|上浮|回水面|前往|去|换到|鱼篓|背包|卖|开箱|打开宝箱|图鉴|查看)/i;

/** `动作|动作|一句打算` 中，只有最后一段不像动作时才把它当备注；旧逻辑无条件
 * 把最后一段弹掉，导致 `cast 3|sell all` 真正只执行第一段。 */
export function splitFishingActionMarker(value: unknown): { command: string; note: string } {
  let text = String(value || '').normalize('NFKC').trim();
  text = text.replace(/^[\s[【(（]*钓鱼行动\s*[:：]?/i, '').replace(/[\]】)）]\s*$/, '');
  const pieces = text.split(/[|｜]/).map((x) => x.trim()).filter(Boolean);
  let note = '';
  if (pieces.length > 1 && !FISH_HEAD.test(pieces[pieces.length - 1])) note = (pieces.pop() || '').slice(0, 120);
  return { command: (pieces.length ? pieces.join('; ') : text).trim(), note };
}

const SAFE_COMMAND = /^(status|shop|ration|buy\s+(basic_worm|glow_bait|golden_lure|oxygen)(\s+\d+)?|cast(\s+(basic_worm|glow_bait|golden_lure|\d+|stop=(new|rare|event)(,(new|rare|event))*))*|dive(\s+(\d+|stop=(new|rare|event)(,(new|rare|event))*))*|choose\s+[1-9]\d*|surface|goto(\s+[a-z_]+)?|inventory|sell\s+([a-z0-9_]+|all|species\s+[a-z0-9_]+|item\s+[a-z0-9_]+)|open\s+[a-z0-9_]+|encyclopedia|look\s+[^;\n]+)(\s*;\s*(status|shop|ration|buy\s+(basic_worm|glow_bait|golden_lure|oxygen)(\s+\d+)?|cast(\s+(basic_worm|glow_bait|golden_lure|\d+|stop=(new|rare|event)(,(new|rare|event))*))*|dive(\s+(\d+|stop=(new|rare|event)(,(new|rare|event))*))*|choose\s+[1-9]\d*|surface|goto(\s+[a-z_]+)?|inventory|sell\s+([a-z0-9_]+|all|species\s+[a-z0-9_]+|item\s+[a-z0-9_]+)|open\s+[a-z0-9_]+|encyclopedia|look\s+[^;\n]+))*$/i;

const BAIT_ALIASES: Record<string, string> = {
  '蚯蚓': 'basic_worm', '普通蚯蚓': 'basic_worm', '基础蚯蚓': 'basic_worm',
  '发光饵': 'glow_bait', '荧光饵': 'glow_bait', '金色拟饵': 'golden_lure', '金色鱼饵': 'golden_lure',
  '氧气': 'oxygen', '氧气包': 'oxygen',
};

function normalizePart(part: string, game?: FishingCommandContext | null): string {
  let p = part.normalize('NFKC').trim()
    .replace(/^(?:[-*•·]|\d+[.)、])\s*/, '')
    .replace(/^(?:指令|行动|命令)\s*[:：=]\s*/i, '')
    .replace(/[。！!]+$/g, '').trim();
  p = p
    .replace(/^(?:状态|查看状态)$/i, 'status')
    .replace(/^(?:商店|看商店)$/i, 'shop')
    .replace(/^(?:救急饵|领取?救急饵|领饵|领蚯蚓)$/i, 'ration')
    .replace(/^(?:购买|买)\s*/i, 'buy ')
    .replace(/^(?:抛竿|下竿|钓鱼?|甩竿)\s*/i, 'cast ')
    .replace(/^(?:潜水|下潜)\s*/i, 'dive ')
    .replace(/^(?:选择|选)\s*/i, 'choose ')
    .replace(/^(?:上浮|浮上来|回到?水面|返回水面)$/i, 'surface')
    .replace(/^(?:前往|换到|去)\s*/i, 'goto ')
    .replace(/^(?:鱼篓|背包|库存)$/i, 'inventory')
    .replace(/^(?:卖掉|出售|卖)\s*/i, 'sell ')
    .replace(/^(?:开箱|打开宝箱|开宝箱)\s*/i, 'open ')
    .replace(/^(?:图鉴|查看图鉴)$/i, 'encyclopedia')
    .replace(/^(?:查看|看看)\s*/i, 'look ');
  for (const [zh, id] of Object.entries(BAIT_ALIASES)) p = p.replace(new RegExp(zh, 'g'), id);
  p = p
    .replace(/\b(?:次数|数量|qty|count|x)\s*[:：=]?\s*(\d+)/gi, '$1')
    .replace(/\b(?:steps?|步数)\s*[:：=]?\s*(\d+)/gi, '$1')
    .replace(/^choose\s+(?:option\s*[:：=]?\s*)?(\d+).*$/i, 'choose $1')
    .replace(/^open\s+(?:id\s*[:：=]?\s*)/i, 'open ')
    .replace(/^goto\s+(?:id\s*[:：=]?\s*)/i, 'goto ')
    .replace(/^sell\s+species\s*[:：=]\s*/i, 'sell species ')
    .replace(/^sell\s+item\s*[:：=]\s*/i, 'sell item ')
    .replace(/stop\s*[:：=]\s*(?:新鱼|new)/gi, 'stop=new')
    .replace(/stop\s*[:：=]\s*(?:稀有|rare)/gi, 'stop=rare')
    .replace(/stop\s*[:：=]\s*(?:事件|event)/gi, 'stop=event');

  if (game) {
    const fishByName = new Map<string, string>();
    for (const c of game.catches || []) if (c.fish?.name && c.fish_id) fishByName.set(c.fish.name, c.fish_id);
    for (const f of game.encyclopedia || []) if (f.name && f.id) fishByName.set(f.name, f.id);
    const locationByName = new Map((game.locations || []).filter((l) => l.name && l.id).map((l) => [l.name as string, l.id as string]));
    p = p.replace(/^sell\s+(?:species\s*)?(.+)$/i, (all, label) => {
      const target = String(label).trim();
      const id = fishByName.get(target);
      return id ? `sell species ${id}` : all;
    });
    p = p.replace(/^goto\s+(.+)$/i, (_all, label) => `goto ${locationByName.get(String(label).trim()) || String(label).trim()}`);
  }
  // “buy 5 basic_worm”与“buy basic_worm x5”都归一到引擎顺序。
  p = p.replace(/^buy\s+(\d+)\s+(basic_worm|glow_bait|golden_lure|oxygen)$/i, 'buy $2 $1')
    .replace(/^buy\s+(basic_worm|glow_bait|golden_lure|oxygen)\s*[xX×]\s*(\d+)$/i, 'buy $1 $2')
    .replace(/^cast\s*[xX×]\s*(\d+)/i, 'cast $1')
    .replace(/^dive\s*[xX×]\s*(\d+)/i, 'dive $1')
    .replace(/\s+/g, ' ').trim();
  return p;
}

/**
 * 宽容解析只修表达：中文动作、全角标点、逗号/换行/竖线、参数顺序、中文鱼名与地点名。
 * 最终仍过白名单、动作数、抛竿数和潜水步数硬闸，绝不把格式放宽变成任意命令执行。
 */
export function normalizeFishingCommand(value: unknown, game?: FishingCommandContext | null): string {
  const marker = splitFishingActionMarker(value);
  let text = marker.command.normalize('NFKC')
    .replace(/\r?\n+/g, ';')
    .replace(/；/g, ';')
    .replace(/(?:\s+然后\s+|\s+接着\s+|\s+再然后\s+)/g, ';')
    .replace(/[,，、]\s*(?:(?:然后|接着|再然后)\s*)?(?=(?:status|shop|ration|buy|cast|dive|choose|surface|goto|inventory|sell|open|encyclopedia|look|状态|商店|买|抛竿|下竿|潜水|选择|上浮|前往|去|鱼篓|卖|开箱|图鉴|查看))/gi, ';')
    .replace(/[`"“”]/g, '').slice(0, 700);
  const sourceParts = text.split(';').map((part) => part.trim()).filter(Boolean);
  if (!sourceParts.length || sourceParts.length > 4) return '';
  const normalized = sourceParts.map((part) => normalizePart(part, game));
  const expanded = expandMultiSell(normalized, 8);
  if (!expanded) return '';
  const command = expanded.join('; ');
  if (!SAFE_COMMAND.test(command)) return '';
  let casts = 0;
  for (const part of expanded) {
    if (/^cast\b/i.test(part)) {
      const n = part.split(/\s+/).map(Number).find((v) => Number.isFinite(v));
      casts += n || 1;
    }
    if (/^dive\b/i.test(part)) {
      const n = part.split(/\s+/).map(Number).find((v) => Number.isFinite(v));
      if ((n || 1) > 8) return '';
    }
  }
  return casts <= 10 ? command : '';
}
