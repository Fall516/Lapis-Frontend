const ALLOWED_TAGS = new Set(['事', '事实', '身份', '偏好', '边界', '关系', '承诺', '情', '续', '重要', '情节']);
// 一〇一六批·情节记忆：E 行是整篇第一人称叙述，上限放宽到 480 字（M 行仍 320），每批只认第一条 E。
const EPISODE_MAX_CHARS = 480;

export interface CommanderMemory {
  id: string;
  tags: string[];
  content: string;
}

function cleanTags(value: string): string[] {
  const out: string[] = [];
  const push = (tag: string) => {
    const t = tag.trim();
    if (ALLOWED_TAGS.has(t) && !out.includes(t)) out.push(t);
  };
  for (const match of value.matchAll(/\[([^\]]+)\]/g)) push(match[1]);
  for (const part of value.replace(/\[[^\]]+\]/g, '').split(/[,，/、\s]+/)) push(part);
  return out;
}

function cleanContent(value: string, max = 320): string {
  return value.replace(/^[-–—•]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Parses the role commander's compact protocol while retaining legacy bullet compatibility. */
export function parseCommanderMemories(text: unknown): CommanderMemory[] {
  const rows: CommanderMemory[] = [];
  const ids = new Set<string>();
  let episodeSeen = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line === '无') continue;
    const structured = /^([ME]\d{1,2})\s*\|\s*([^|]*)\|\s*(.+)$/i.exec(line);
    let id = structured?.[1]?.toUpperCase() || '';
    const episode = id.startsWith('E');
    if (episode) { if (episodeSeen) continue; episodeSeen = true; }
    let tags = structured ? cleanTags(structured[2]) : [];
    if (episode) tags = ['情节', ...tags.filter((tag) => tag !== '情节')];
    let content = structured ? cleanContent(structured[3], episode ? EPISODE_MAX_CHARS : 320) : '';
    if (!structured && /^[-–—•]\s*/.test(line)) {
      id = `M${rows.length + 1}`;
      tags = cleanTags(line);
      content = cleanContent(line.replace(/^(?:[-–—•]\s*)?(?:\[[^\]]+\]\s*)+/, ''));
    }
    if (!id || !content || ids.has(id)) continue;
    ids.add(id);
    rows.push({ id, tags, content });
    if (rows.length >= 24) break;
  }
  return rows;
}

/**
 * The cheap worker may only normalize labels. Every commander item survives, and its body must be
 * byte-for-byte identical after whitespace normalization; invented, rewritten, merged or missing
 * items are ignored instead of being allowed to cool or distort the role's own memory wording.
 */
export function applyMechanicalWorkerLabels(
  commanderRows: CommanderMemory[],
  workerText: unknown,
): CommanderMemory[] {
  const worker = new Map(parseCommanderMemories(workerText).map((row) => [row.id, row]));
  return commanderRows.map((row) => {
    const candidate = worker.get(row.id);
    if (!candidate || cleanContent(candidate.content) !== cleanContent(row.content)) return row;
    return { ...row, tags: candidate.tags.length ? candidate.tags : row.tags };
  });
}

export function commanderMemoryLine(row: CommanderMemory): string {
  const tags = row.tags.length ? row.tags : ['事'];
  return `- ${tags.map((tag) => `[${tag}]`).join('')} ${row.content}`;
}
