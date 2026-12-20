import { idbGet, idbSet } from './idbStore.ts';
import { bjDayKey } from './bjTime.ts';

export const WEIGHT_IDB_KEY = 'weight-data';
export const WEIGHT_DATA_VERSION = 3;

export const HABIT_DEFS = [
  { key: 'exercise', label: '运动健身', yes: '运动了', no: '没有运动' },
  { key: 'milkTea', label: '喝奶茶', yes: '喝了奶茶', no: '没有喝奶茶' },
  { key: 'highCalorie', label: '高热量食物', yes: '吃了高热量食物', no: '没有吃高热量食物' },
  { key: 'brushedTeeth', label: '刷牙', yes: '刷牙了', no: '没有刷牙' },
  { key: 'waterEnough', label: '饮水达标', yes: '饮水达标', no: '饮水未达标' },
  { key: 'sleepEnough', label: '早睡 / 睡够', yes: '早睡或睡够了', no: '没有早睡或睡够' },
  { key: 'fruitVeg', label: '蔬菜水果', yes: '吃了蔬菜水果', no: '没有吃蔬菜水果' },
] as const;

export type HabitKey = typeof HABIT_DEFS[number]['key'];
export type HabitAnswers = Partial<Record<HabitKey, boolean>>;

export interface CustomCheckInItem {
  id: string;
  label: string;
  placeholder?: string;
  active: boolean;
}

export const DEFAULT_CUSTOM_CHECK_IN_ITEMS: CustomCheckInItem[] = [{
  id: 'study',
  label: '学习',
  placeholder: '今天学了什么、学了多久、哪里卡住了…',
  active: true,
}];

export interface WeightEntry {
  d: string;
  kg: number;
  note?: string;
}

export interface DailyCheckIn {
  d: string;
  reflection?: string;
  habits: HabitAnswers;
  custom: Record<string, string>;
}

export interface WeeklyReport {
  id: string;
  roleId: string;
  from: string;
  to: string;
  createdAt: number;
  text: string;
}

export interface WeightData {
  version: number;
  entries: WeightEntry[];
  checkIns: DailyCheckIn[];
  goalKg: number | null;
  heightCm: number | null;
  allRolesVisible: boolean;
  sharedRoleIds: string[];
  customItems: CustomCheckInItem[];
  weeklyStartedOnByRole: Record<string, string>;
  weeklyReports: WeeklyReport[];
  unit: 'kg' | 'jin';
}

export const EMPTY_WEIGHT_DATA: WeightData = {
  version: WEIGHT_DATA_VERSION,
  entries: [],
  checkIns: [],
  goalKg: null,
  heightCm: null,
  allRolesVisible: true,
  sharedRoleIds: [],
  customItems: DEFAULT_CUSTOM_CHECK_IN_ITEMS.map((item) => ({ ...item })),
  weeklyStartedOnByRole: {},
  weeklyReports: [],
  unit: 'kg',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function fmtLocalDate(dt: Date): string {
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${month}-${day}`;
}

// 三九二〇批：「今天」锚点归队北京日（2930决令）。此前把设备当下喂给 fmtLocalDate=设备日，
// 3620拼串扫描器只逮单表达式内联式，这种先取变量再拼的分步式漏网。
// 注意 addLocalDays/localDayDiff 是正午承载的纯键算术（串进串出、无"现在"语义），时区中立不必动。
export function todayLocal(): string {
  return bjDayKey();
}

function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function addLocalDays(value: string, days: number): string {
  const date = parseLocalDate(value);
  date.setDate(date.getDate() + days);
  return fmtLocalDate(date);
}

export function localDayDiff(later: string, earlier: string): number {
  return Math.round((parseLocalDate(later).getTime() - parseLocalDate(earlier).getTime()) / 86_400_000);
}

function cleanHabits(raw: unknown): HabitAnswers {
  if (!raw || typeof raw !== 'object') return {};
  const result: HabitAnswers = {};
  for (const { key } of HABIT_DEFS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === 'boolean') result[key] = value;
  }
  return result;
}

function cleanCustomItems(raw: unknown): CustomCheckInItem[] {
  const source = Array.isArray(raw) ? raw : [];
  const seenIds = new Set<string>();
  const seenLabels = new Set<string>();
  const result: CustomCheckInItem[] = [];
  for (const item of source) {
    const label = String(item?.label || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!label || seenLabels.has(label.toLocaleLowerCase())) continue;
    let id = String(item?.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!id || seenIds.has(id)) id = `custom-${result.length + 1}-${label.length}`;
    const placeholder = String(item?.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    seenIds.add(id);
    seenLabels.add(label.toLocaleLowerCase());
    result.push({ id, label, active: item?.active !== false, ...(placeholder ? { placeholder } : {}) });
    if (result.length >= 20) break;
  }
  if (!result.some((item) => item.id === 'study' || item.label === '学习')) {
    if (result.length >= 20) result.pop();
    result.unshift({ ...DEFAULT_CUSTOM_CHECK_IN_ITEMS[0] });
  }
  return result;
}

function cleanCustomValues(raw: unknown, allowedIds: Set<string>): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowedIds.has(id)) continue;
    const text = typeof value === 'string' ? value.trim().slice(0, 500) : '';
    if (text) result[id] = text;
  }
  return result;
}

function cleanEntries(raw: unknown): WeightEntry[] {
  if (!Array.isArray(raw)) return [];
  const byDay = new Map<string, WeightEntry>();
  for (const item of raw) {
    const d = String(item?.d || '');
    const kg = Number(item?.kg);
    if (!DATE_RE.test(d) || !Number.isFinite(kg) || kg < 20 || kg > 300) continue;
    const note = typeof item?.note === 'string' ? item.note.trim().slice(0, 240) : '';
    byDay.set(d, { d, kg: Math.round(kg * 10) / 10, ...(note ? { note } : {}) });
  }
  return [...byDay.values()].sort((a, b) => a.d.localeCompare(b.d));
}

function cleanCheckIns(raw: unknown, customItems: CustomCheckInItem[]): DailyCheckIn[] {
  if (!Array.isArray(raw)) return [];
  const allowedIds = new Set(customItems.map((item) => item.id));
  const byDay = new Map<string, DailyCheckIn>();
  for (const item of raw) {
    const d = String(item?.d || '');
    if (!DATE_RE.test(d)) continue;
    const reflection = typeof item?.reflection === 'string' ? item.reflection.trim().slice(0, 500) : '';
    const habits = cleanHabits(item?.habits);
    const custom = cleanCustomValues(item?.custom, allowedIds);
    if (!reflection && !Object.keys(habits).length && !Object.keys(custom).length) continue;
    byDay.set(d, { d, habits, custom, ...(reflection ? { reflection } : {}) });
  }
  return [...byDay.values()].sort((a, b) => a.d.localeCompare(b.d));
}

function cleanReports(raw: unknown): WeeklyReport[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const reports: WeeklyReport[] = [];
  for (const item of raw) {
    const roleId = String(item?.roleId || '').trim();
    const from = String(item?.from || '');
    const to = String(item?.to || '');
    const text = String(item?.text || '').trim().slice(0, 4000);
    if (!roleId || !DATE_RE.test(from) || !DATE_RE.test(to) || !text) continue;
    const id = `${roleId}:${from}:${to}`;
    if (seen.has(id)) continue;
    seen.add(id);
    reports.push({ id, roleId, from, to, text, createdAt: Number(item?.createdAt) || Date.now() });
  }
  return reports.sort((a, b) => a.to.localeCompare(b.to));
}

/** 旧版 shareWithAi 是全局开关；首次打开页面时只迁给当时正在看的角色，避免所有角色意外获权。 */
export function normalizeWeightData(raw: unknown, legacyRoleId = ''): WeightData {
  const src = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const customItems = cleanCustomItems(src.customItems);
  const legacyShared = src.shareWithAi === true && legacyRoleId ? [legacyRoleId] : [];
  const sharedRoleIds = Array.isArray(src.sharedRoleIds)
    ? [...new Set(src.sharedRoleIds.map(String).map((id) => id.trim()).filter(Boolean))]
    : legacyShared;
  const rawStarts = src.weeklyStartedOnByRole && typeof src.weeklyStartedOnByRole === 'object'
    ? src.weeklyStartedOnByRole as Record<string, unknown>
    : {};
  const weeklyStartedOnByRole: Record<string, string> = {};
  for (const roleId of sharedRoleIds) {
    const value = String(rawStarts[roleId] || '');
    // 旧数据升级时从升级当天开始七日周期，不拿几个月前的体重记录突然生成一串历史周报。
    weeklyStartedOnByRole[roleId] = DATE_RE.test(value) ? value : todayLocal();
  }
  for (const [roleId, value] of Object.entries(rawStarts)) {
    if (roleId && DATE_RE.test(String(value || ''))) weeklyStartedOnByRole[roleId] = String(value);
  }
  return {
    version: WEIGHT_DATA_VERSION,
    entries: cleanEntries(src.entries),
    checkIns: cleanCheckIns(src.checkIns, customItems),
    goalKg: Number.isFinite(Number(src.goalKg)) && Number(src.goalKg) > 0 ? Number(src.goalKg) : null,
    heightCm: Number.isFinite(Number(src.heightCm)) && Number(src.heightCm) >= 80 && Number(src.heightCm) <= 250 ? Number(src.heightCm) : null,
    // v3 是用户明确要求的“所有角色都能看”；仍保留旧逐角色名单，关闭全角色后会原样回退。
    allRolesVisible: typeof src.allRolesVisible === 'boolean' ? src.allRolesVisible : true,
    sharedRoleIds,
    customItems,
    weeklyStartedOnByRole,
    weeklyReports: cleanReports(src.weeklyReports),
    unit: src.unit === 'jin' ? 'jin' : 'kg',
  };
}

export async function loadWeightData(legacyRoleId = ''): Promise<WeightData> {
  const raw = await idbGet<unknown>(WEIGHT_IDB_KEY);
  return normalizeWeightData(raw, legacyRoleId);
}

export async function saveWeightData(data: WeightData): Promise<void> {
  await idbSet(WEIGHT_IDB_KEY, normalizeWeightData(data));
}

export function dayHasContent(entry: { kgText?: string; reflection?: string; habits?: HabitAnswers; custom?: Record<string, string> }): boolean {
  return !!String(entry.kgText || '').trim()
    || !!String(entry.reflection || '').trim()
    || Object.values(entry.habits || {}).some((value) => typeof value === 'boolean')
    || Object.values(entry.custom || {}).some((value) => !!String(value || '').trim());
}

export function canRoleReadDailyCheckIn(data: WeightData, roleId: string): boolean {
  return Boolean(roleId) && (data.allRolesVisible || data.sharedRoleIds.includes(roleId));
}

export function completedDays(data: WeightData): string[] {
  return [...new Set([...data.entries.map((entry) => entry.d), ...data.checkIns.map((entry) => entry.d)])].sort();
}

export interface DueWeeklyWindow { from: string; to: string }

/** 每个角色分别按首个有效记录日起算七个自然日；空白日也属于周期，但不会被冒充为“没有做”。 */
export function dueWeeklyWindow(data: WeightData, roleId: string, today = todayLocal()): DueWeeklyWindow | null {
  // 七日周报仍是逐角色、逐通道的主动生成能力；“全角色可见”只扩大只读动态尾，不替用户批量发起模型任务。
  if (!data.sharedRoleIds.includes(roleId)) return null;
  const days = completedDays(data).filter((day) => day <= today);
  if (!days.length) return null;
  const reports = data.weeklyReports.filter((report) => report.roleId === roleId).sort((a, b) => a.to.localeCompare(b.to));
  const from = reports.length
    ? addLocalDays(reports[reports.length - 1].to, 1)
    : (data.weeklyStartedOnByRole[roleId] || days[0]);
  const to = addLocalDays(from, 6);
  return today >= to ? { from, to } : null;
}

function habitText(habits: HabitAnswers): string[] {
  const result: string[] = [];
  for (const def of HABIT_DEFS) {
    const value = habits[def.key];
    if (value === true) result.push(def.yes);
    else if (value === false) result.push(def.no);
  }
  return result;
}

function promptExcerpt(value: string, maxChars: number): string {
  const clean = value.trim().replace(/\s+/g, ' ');
  return clean.length <= maxChars ? clean : `${clean.slice(0, Math.max(1, maxChars - 18))}…（原文较长，请到每日打卡查看）`;
}

function customText(check: DailyCheckIn, data: WeightData, maxValueChars = 260, maxItems = 12): string[] {
  const labels = new Map(data.customItems.map((item) => [item.id, item.label]));
  const filled = Object.entries(check.custom || {}).filter(([, value]) => Boolean(value));
  const result = filled.slice(0, maxItems).map(([id, value]) => `${labels.get(id) || '自定义项目'}：${promptExcerpt(value, maxValueChars)}`);
  if (filled.length > maxItems) result.push(`另有${filled.length - maxItems}个自定义项目已保存，可到每日打卡查看`);
  return result;
}

function weightTrend(entries: WeightEntry[]): string {
  if (!entries.length) return '本段没有填写体重';
  if (entries.length === 1) return `本段只填了1次体重：${entries[0].kg.toFixed(1)}kg`;
  const first = entries[0];
  const last = entries[entries.length - 1];
  const delta = Math.round((last.kg - first.kg) * 10) / 10;
  return `本段体重${entries.length}次，从${first.kg.toFixed(1)}kg到${last.kg.toFixed(1)}kg（${delta > 0 ? '+' : ''}${delta.toFixed(1)}kg）`;
}

export function buildWeeklyDataText(data: WeightData, window: DueWeeklyWindow): string {
  const entries = data.entries.filter((entry) => entry.d >= window.from && entry.d <= window.to);
  const weights = new Map(entries.map((entry) => [entry.d, entry]));
  const checks = new Map(data.checkIns.filter((entry) => entry.d >= window.from && entry.d <= window.to).map((entry) => [entry.d, entry]));
  const rows: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = addLocalDays(window.from, i);
    const weight = weights.get(d);
    const check = checks.get(d);
    const bits: string[] = [];
    if (weight) bits.push(`体重${weight.kg.toFixed(1)}kg${weight.note ? `（${weight.note}）` : ''}`);
    if (check) bits.push(...habitText(check.habits), ...customText(check, data));
    if (check?.reflection && check.reflection !== weight?.note) bits.push(`心得：${check.reflection}`);
    rows.push(`${d}：${bits.length ? promptExcerpt(bits.join('；'), 1200) : '未打卡（未知，不等于“没有做”）'}`);
  }
  const answered = new Map<HabitKey, { yes: number; total: number }>();
  for (const { key } of HABIT_DEFS) answered.set(key, { yes: 0, total: 0 });
  for (const check of checks.values()) {
    for (const { key } of HABIT_DEFS) {
      const value = check.habits[key];
      if (typeof value !== 'boolean') continue;
      const stat = answered.get(key)!;
      stat.total++;
      if (value) stat.yes++;
    }
  }
  const stats = HABIT_DEFS.flatMap((def) => {
    const stat = answered.get(def.key)!;
    return stat.total ? [`${def.label}${stat.yes}/${stat.total}次为“有”`] : [];
  });
  const latestWeight = data.entries[data.entries.length - 1];
  const bmi = latestWeight && data.heightCm ? latestWeight.kg / Math.pow(data.heightCm / 100, 2) : null;
  return [
    `周期：${window.from} 至 ${window.to}`,
    weightTrend(entries),
    data.goalKg ? `目标体重：${data.goalKg.toFixed(1)}kg` : '未设置目标体重',
    data.heightCm ? `身高：${data.heightCm}cm${bmi ? `，按最近体重计算BMI约${bmi.toFixed(1)}` : ''}` : '未填写身高',
    stats.length ? `已填写项目统计：${stats.join('，')}` : '本周期没有填写习惯项目',
    ...rows,
  ].join('\n');
}

function recentWindow(days: number, today: string): { from: string; to: string } {
  return { from: addLocalDays(today, -(days - 1)), to: today };
}

/**
 * 只给明确授权的角色，且只作为每轮动态尾部读取。字段为空就省略；健康相关追问扩到30天，普通聊天只给近7天。
 */
export async function weightJournalContextLine(aiId: string, queryText = ''): Promise<string> {
  try {
    const data = await loadWeightData();
    if (!canRoleReadDailyCheckIn(data, aiId)) return '';
    return buildWeightJournalContext(data, queryText);
  } catch {
    return '';
  }
}

/** 纯格式化入口便于做极端数据压力测试；原始记录不裁剪，只给模型的动态副本有明确上限。 */
export function buildWeightJournalContext(data: WeightData, queryText = '', today = todayLocal()): string {
  const customLabels = data.customItems.map((item) => item.label).filter(Boolean);
  const relevant = /体重|减肥|减脂|增肌|健身|运动|奶茶|热量|饮食|刷牙|睡眠|早睡|喝水|健康|打卡|心得|复盘|学习|周报|BMI/i.test(queryText)
    || customLabels.some((label) => queryText.includes(label));
  const window = recentWindow(relevant ? 30 : 7, today);
  const entries = data.entries.filter((entry) => entry.d >= window.from && entry.d <= window.to);
  const checks = data.checkIns.filter((entry) => entry.d >= window.from && entry.d <= window.to);
  if (!entries.length && !checks.length) return '';
  const dayMap = new Map<string, string[]>();
  const weightNotes = new Map(entries.map((entry) => [entry.d, entry.note || '']));
  for (const entry of entries) dayMap.set(entry.d, [`体重${entry.kg.toFixed(1)}kg${entry.note ? `（${promptExcerpt(entry.note, 180)}）` : ''}`]);
  for (const check of checks) {
    const bits = dayMap.get(check.d) || [];
    bits.push(...habitText(check.habits), ...customText(check, data, 180, 8));
    if (check.reflection && check.reflection !== weightNotes.get(check.d)) bits.push(`心得：${promptExcerpt(check.reflection, 240)}`);
    dayMap.set(check.d, bits);
  }
  const candidates = [...dayMap.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, relevant ? 30 : 7)
    .map(([d, bits]) => `${d} ${promptExcerpt(bits.join('；'), 1050)}`);
  const rows: string[] = [];
  let chars = 0;
  for (const row of candidates) {
    if (chars + row.length + 1 > 3800) break;
    rows.push(row);
    chars += row.length + 1;
  }
  if (rows.length < candidates.length) rows.push(`另有${candidates.length - rows.length}天记录已保存，内容较长，可到每日打卡查看`);
  const allLast = data.entries[data.entries.length - 1];
  const allFirst = data.entries[0];
  const bmi = allLast && data.heightCm ? allLast.kg / Math.pow(data.heightCm / 100, 2) : null;
  const trend = allLast && allFirst
    ? `体重总记录${data.entries.length}次，最早${allFirst.kg.toFixed(1)}kg，最近${allLast.kg.toFixed(1)}kg${data.goalKg ? `，目标${data.goalKg.toFixed(1)}kg` : ''}${data.heightCm ? `，身高${data.heightCm}cm${bmi ? `、BMI约${bmi.toFixed(1)}` : ''}` : ''}`
    : '体重数字没有填写';
  return `（ta已在“每日打卡”里允许你知道这些本机记录${data.allRolesVisible ? '，目前对所有角色可见' : ''}。只把已填项目当事实；空白=未知，绝不能猜成“没有”。自然关心、陪伴和督促，不羞辱、不做医疗诊断，也不要机械复述全表。\n${trend}\n${rows.join('\n')}）`;
}
