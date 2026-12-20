import type { GameAssistantScript, Role, RoleGameAssistant, Room } from '../stores/appStore';

export const GAME_ASSISTANT_DEFAULTS: RoleGameAssistant = {
  enabled: false, templates: true, variables: true, contentInjection: true,
  promptInjection: true, helperScripts: true,
};

/** 与发送入口一样，房间总闸优先，成员保留自己已有的子设置。 */
export function gameAssistantForSurface(role: Role | undefined, room?: Pick<Room, 'gameAssistantEnabled'>): RoleGameAssistant {
  const cfg = { ...GAME_ASSISTANT_DEFAULTS, ...role?.gameAssistant };
  return { ...cfg, enabled: room ? !!room.gameAssistantEnabled : cfg.enabled };
}

export function gameAssistantFrameSettings(role: Role | undefined, roomId: string | undefined, rooms: Room[]): RoleGameAssistant {
  const room = roomId ? rooms.find((row) => row.id === roomId) : undefined;
  const cfg = gameAssistantForSurface(role, room);
  return { ...cfg, enabled: !!role && cfg.enabled && (!roomId || !!room?.memberIds.includes(role.id))
    && cfg.rendering?.html !== false && cfg.rendering?.javascript !== 'off' };
}

export function dispatchGameAssistantPrompt(sender: {
  sendMessage: (text: string, images?: string[], opts?: { forAiId?: string }) => unknown;
  sendGroupMessage: (roomId: string, text: string) => unknown;
}, roleId: string, roomId: string | undefined, prompt: string): unknown {
  return roomId ? sender.sendGroupMessage(roomId, prompt) : sender.sendMessage(prompt, undefined, { forAiId: roleId });
}

export function gameAssistantScriptCode(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return [...raw].reverse().find((v) => typeof v === 'string' && v.trim()) || '';
  if (!raw || typeof raw !== 'object') return '';
  const row = raw as GameAssistantScript;
  return [row.content, row.script, row.code].find((v) => typeof v === 'string' && v.trim()) || '';
}

export function gameAssistantScriptIssue(code: string): string | undefined {
  if (/^\s*(?:import(?:\s|['"{*])|export\s)/m.test(code) || /\bimport\s*\(/.test(code)) return '依赖 ES 模块：原代码已保留，当前隔离运行器不加载模块。';
  if (/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(|https?:\/\//i.test(code)) return '包含网络依赖：隔离脚本不能联网，请使用已内嵌的代码或素材。';
  if (/\b(?:SillyTavern|executeSlashCommandsWithOptions)\b|parent\.(?:document|SillyTavern)/.test(code)) return '依赖酒馆宿主接口：需要适配，不能当作已兼容。';
  return undefined;
}

/** Tavern Helper 的 folder.scripts 与本项目历史 children 共用一条读取路径。 */
export function gameAssistantScriptChildren(raw: unknown): GameAssistantScript[] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const row = raw as GameAssistantScript;
  if (Array.isArray(row.children)) return row.children;
  return row.type === 'folder' && Array.isArray(row.scripts) ? row.scripts : undefined;
}

/** 仅规范脚本包装，保留未知作者字段和文件夹结构。 */
export function normalizeGameAssistantScripts(value: unknown): GameAssistantScript[] {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? ((value as any).type === 'folder' ? value : ((value as any).scripts ?? (value as any).tavern_helper?.scripts ?? value)) : value;
  const rows = Array.isArray(source) ? source : [source];
  return rows.filter((raw) => raw != null).map((raw, index) => {
    const row = typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
    const code = gameAssistantScriptCode(raw);
    const children = gameAssistantScriptChildren(row);
    if (!code && !children) throw new Error(`第 ${index + 1} 项没有脚本代码或子脚本`);
    return {
      ...row,
      name: row.name || (Array.isArray(raw) && typeof raw[0] === 'string' ? raw[0] : `脚本 ${index + 1}`),
      enabled: row.enabled !== false,
      ...(code ? { content: code } : {}),
      ...(children ? { children: normalizeGameAssistantScripts(children) } : {}),
    };
  });
}

/** 新文件仅作为数据导入。旧存档和 normalize 的开关语义保持不变。 */
export function prepareGameAssistantScriptImport(text: string, filename: string): GameAssistantScript[] {
  const input = /\.json$/i.test(filename)
    ? JSON.parse(text.replace(/^\uFEFF/, '')) : { name: filename, content: text };
  const rows = normalizeGameAssistantScripts(input);
  if (!rows.length) throw new Error('文件中没有脚本');
  return rows.map((row) => ({ ...row, enabled: false }));
}

export function updateGameAssistantScript(rows: GameAssistantScript[], path: number[], patch: Partial<GameAssistantScript>): GameAssistantScript[] {
  return rows.map((row, index) => index !== path[0] ? row : path.length === 1
    ? { ...row, ...patch } : { ...row, children: updateGameAssistantScript(gameAssistantScriptChildren(row) || [], path.slice(1), patch) });
}
