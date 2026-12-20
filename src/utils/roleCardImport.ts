import type { TavernRoleTheme } from '../stores/appStore';
import { applyCardMacros, cardMacroContext, normalizeCard, type GameCard } from './tavernCard.ts';

/** 角色卡稳定人格的本机装配上限。原文件不改；只限制进入每轮稳定 system 的副本，避免重型卡无限撑大缓存。 */
export const TAVERN_ROLE_PERSONA_MAX_CHARS = 48_000;

export interface TavernRoleImportPlan {
  card: Omit<GameCard, 'id' | 'importedAt' | 'cover'>;
  persona: string;
  theme?: TavernRoleTheme;
  chatBackground?: string;
  creatorNotes?: string;
  alternateGreetings: string[];
  firstMessage: string;
}

function finiteNumber(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Tavo/Flutter 导出的 32-bit ARGB 数字 → 浏览器 rgba。 */
export function argbToCss(value: unknown): string | undefined {
  const n = finiteNumber(value);
  if (n == null) return undefined;
  const u = n >>> 0;
  const a = (u >>> 24) & 0xff;
  const r = (u >>> 16) & 0xff;
  const g = (u >>> 8) & 0xff;
  const b = u & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
}

function bubbleTheme(bubble: any, font: any): NonNullable<TavernRoleTheme['userBubble']> | undefined {
  if (!bubble && !font) return undefined;
  const blur = finiteNumber(bubble?.blur);
  const radius = finiteNumber(bubble?.radius);
  const fontSize = finiteNumber(font?.fontSize);
  const fontWeight = finiteNumber(font?.fontWeight);
  return {
    background: argbToCss(bubble?.color),
    text: argbToCss(font?.color),
    blur: blur == null ? undefined : Math.max(0, Math.min(40, blur)),
    radius: radius == null ? undefined : Math.max(0, Math.min(48, radius)),
    fontSize: fontSize == null ? undefined : Math.max(9, Math.min(30, fontSize)),
    fontWeight: fontWeight == null ? undefined : Math.max(100, Math.min(900, Math.round(fontWeight / 100) * 100)),
  };
}

/** 只收 Tavo Theme v1 的轻量视觉字段；卡内大背景单独返回给 Role.chatBackground/IDB。 */
export function extractTavoRoleTheme(json: any): { theme?: TavernRoleTheme; chatBackground?: string } {
  const data = json?.data || json || {};
  const raw = data?.extensions?.tavo?.theme;
  if (!raw || typeof raw !== 'object') return {};
  const userBubble = bubbleTheme(raw.user_bubble, raw.user_bubble_font);
  const characterBubble = bubbleTheme(raw.character_bubble, raw.character_bubble_font);
  const bg = raw.background?.image;
  return {
    theme: {
      name: typeof raw.name === 'string' ? raw.name : undefined,
      userBubble,
      characterBubble,
    },
    chatBackground: typeof bg === 'string' && /^(data:image\/|https?:\/\/)/i.test(bg) ? bg : undefined,
  };
}

function boundedJoin(parts: string[], maxChars: number): string {
  const out: string[] = [];
  let used = 0;
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const sep = out.length ? 2 : 0;
    const left = maxChars - used - sep;
    if (left <= 0) break;
    if (part.length <= left) {
      out.push(part);
      used += sep + part.length;
    } else {
      out.push(part.slice(0, left).trimEnd());
      break;
    }
  }
  return out.join('\n\n');
}

/** 卡字段 → 主聊天已有的稳定人格层。世界书与正则不在这里重复，它们会作为独立资源绑定到角色。 */
export function buildTavernRolePersona(card: Pick<GameCard, 'systemPrompt' | 'description' | 'personality' | 'scenario' | 'mesExample' | 'postHistory'>): string {
  return boundedJoin([
    card.systemPrompt ? `【角色卡·系统提示】\n${stripGameAssistantTemplateCode(card.systemPrompt)}` : '',
    card.description ? `【角色卡·定义】\n${stripGameAssistantTemplateCode(card.description)}` : '',
    card.personality ? `【角色卡·性格】\n${stripGameAssistantTemplateCode(card.personality)}` : '',
    card.scenario ? `【角色卡·场景】\n${stripGameAssistantTemplateCode(card.scenario)}` : '',
    card.mesExample ? `【角色卡·对话示例】\n${stripGameAssistantTemplateCode(card.mesExample)}` : '',
    card.postHistory ? `【角色卡·后置要求】\n${stripGameAssistantTemplateCode(card.postHistory)}` : '',
  ], TAVERN_ROLE_PERSONA_MAX_CHARS);
}

/** 助手关闭时也不把 EJS 代码原样喂给模型；只保留模板里的普通文字与插值占位说明。 */
export function stripGameAssistantTemplateCode(text: string): string {
  return String(text || '')
    .replace(/<%[-_]?([\s\S]*?)[-_]?%>/g, (_all, body) => {
      const raw = String(body || '').trim();
      if (raw.startsWith('=') || raw.startsWith('-')) return '';
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function gameAssistantSourceFromCard(card: Pick<GameCard, 'systemPrompt' | 'description' | 'personality' | 'scenario' | 'mesExample' | 'postHistory'>) {
  return {
    systemPrompt: card.systemPrompt,
    description: card.description,
    personality: card.personality,
    scenario: card.scenario,
    mesExample: card.mesExample,
    postHistory: card.postHistory,
  };
}

export function createTavernRoleImportPlan(json: any, userName = '用户'): TavernRoleImportPlan {
  const card = normalizeCard(json);
  const visual = extractTavoRoleTheme(json);
  return {
    card,
    persona: buildTavernRolePersona(card),
    theme: visual.theme,
    chatBackground: visual.chatBackground,
    creatorNotes: card.notes,
    alternateGreetings: card.alternateGreetings,
    // 一〇二六批：开场白按全量宏展开（卡字段/变量初始快照/随机）；导入此刻无角色 id，
    // 变量读卡自带 helperVariables 初值，写宏不入库（角色落账后由聊天路的 stat_data 接管）。
    // V3 nickname：{{char}}/<BOT> 角色名优先昵称。
    firstMessage: applyCardMacros(card.firstMes, userName, card.nickname || card.name, cardMacroContext(card, userName, { vars: JSON.parse(JSON.stringify(card.helperVariables ?? {})) })),
  };
}
