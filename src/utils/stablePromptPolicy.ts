import { isKnowledgeGapMemory, isMemoryRetrievalState } from './memoryArchiveRecall.ts';

export interface StableCoreRecord {
  content: string;
  at?: string;
  sourceKind?: string;
  sourceRef?: string;
  category?: string;
  derivedKind?: string;
}

export interface StableCoreLoad {
  source: 'v2' | 'legacy' | 'unavailable';
  v2Available: boolean;
  records: StableCoreRecord[];
}

export interface StablePersonaLoad {
  ok: boolean;
  line: string;
}

export interface StableRoleLayerSnapshot {
  v: 1;
  aiId: string;
  /** Last successful remote check. Keeps the slow layer stable across app reloads. */
  checkedAt?: number;
  /**
   * 一一〇六批·慢层保持：远端首次「成功但返回空集」而旧核心非空的时刻。此时旧核心原样保留、checkedAt 不刷新；
   * 自此刻起 ≥ STABLE_EMPTY_CONFIRM_MS 后第二次独立读取仍为空，才视为远端确认并真正清空。
   * 只在 core 非空时有意义；显式遗忘/恢复/导入会整份清快照（previous 为 null），不经过这道闸。
   */
  suspectAt?: number;
  /**
   * 本份内容全部来自「遗忘修订号 ≥ forgetRev 之后才发起」的读取（取 solo:<aiId> 作用域的持久化修订号，
   * 与交接/检查点同一套）。沿用了旧快照内容时取不超过旧快照的值；无从判断就不写。
   * 遗忘回放只信任 forgetRev 不低于当前持久化修订号的快照，缺字段即不可信。
   */
  forgetRev?: number;
  core?: {
    source: 'v2' | 'legacy';
    records: StableCoreRecord[];
    savedAt: number;
  };
  persona?: {
    line: string;
    savedAt: number;
  };
}

const MAX_CORE_RECORDS = 12;
const MAX_CORE_CONTENT_CHARS = 1200;
const MAX_PERSONA_LINE_CHARS = 500;
/**
 * 「远端成功但为空」要连续两次独立读取、且相隔至少这么久，才能清掉非空旧核心。
 * 取证（SYSTEM-CHANGE-D25 §5.2）：core-memory 恒 761 字 / persona 恒 63 字在 5h TTL 节律上原样进出，
 * 其余分段指纹不变——是单次空读被当成真实状态钉进快照，不是记忆更新。
 * 代价边界：10 分钟只是两次独立读取的最小间隔，不是清空时限——确认读只在下一次触达远端的重建发生
 * （App 重载 / 任一 invalidateRolePromptCache / 内存 rolePromptCache 按 builtAt 5h 到期），所以另一设备显式遗忘后，
 * 本设备最坏要到「≥10 分钟且下一次重建」才清，比修前的 ≤5h TTL 延迟最多再多一个 5h 内存周期；
 * 本设备自己的遗忘仍整份清快照、立即生效。
 */
export const STABLE_EMPTY_CONFIRM_MS = 10 * 60 * 1000;

function cleanContent(value: unknown, max: number): string {
  return String(value || '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function canonicalStableCoreRecords(records: StableCoreRecord[]): StableCoreRecord[] {
  const seen = new Set<string>();
  const out: StableCoreRecord[] = [];
  for (const record of records) {
    const content = cleanContent(record?.content, MAX_CORE_CONTENT_CHARS);
    const at = cleanContent(record?.at, 80);
    const sourceKind = cleanContent(record?.sourceKind, 80);
    const sourceRef = cleanContent(record?.sourceRef, 240);
    const category = cleanContent(record?.category, 80);
    const derivedKind = cleanContent(record?.derivedKind, 80);
    if (!content) continue;
    // “尚未说清/下次再问”是检索时才有意义的待确认线索，不能常驻稳定system冒充核心事实。
    // 在快照解析层也过滤，旧设备已经持久化的坏核心无需等数据库刷新即可退出。
    if (isKnowledgeGapMemory(content) || isMemoryRetrievalState(content)) continue;
    const key = `${content}\u0000${at}\u0000${sourceKind}\u0000${sourceRef}\u0000${category}\u0000${derivedKind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      content,
      ...(at ? { at } : {}),
      ...(sourceKind ? { sourceKind } : {}),
      ...(sourceRef ? { sourceRef } : {}),
      ...(category ? { category } : {}),
      ...(derivedKind ? { derivedKind } : {}),
    });
    if (out.length >= MAX_CORE_RECORDS) break;
  }
  return out.sort((a, b) =>
    compareCodePoint(a.content, b.content)
    || compareCodePoint(a.at || '', b.at || '')
    || compareCodePoint(a.sourceKind || '', b.sourceKind || '')
    || compareCodePoint(a.sourceRef || '', b.sourceRef || '')
    || compareCodePoint(a.category || '', b.category || '')
    || compareCodePoint(a.derivedKind || '', b.derivedKind || '')
  );
}

export function stableTaipeiDateTag(at?: string): string {
  if (!at) return '';
  const timestamp = new Date(at).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const d = new Date(timestamp + 8 * 3600 * 1000);
  return `[${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日] `;
}

export function stableCoreDisplay(record: StableCoreRecord): string {
  return `${stableTaipeiDateTag(record.at)}${record.content}`;
}

const PERSONA_VALUE_NAMES: Record<string, string> = {
  tenderness: '温柔', possessiveness: '占有欲', longing: '想念', security: '安全感',
  desire: '渴望', jealousy: '吃醋', anxiety: '不安', sadness: '低落',
  playfulness: '爱闹', stubbornness: '固执', vulnerability: '柔软', affinity: '亲近',
  trust: '信任', defensiveness: '防备', dependence: '依赖', protectiveness: '保护欲',
};

export function buildStablePersonaLine(values: Record<string, unknown>): string {
  const salient = Object.entries(values || {})
    .filter(([key, value]) => !!PERSONA_VALUE_NAMES[key] && typeof value === 'number' && Number.isFinite(value) && value >= 0.55)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || compareCodePoint(a[0], b[0]))
    .slice(0, 5)
    .map(([key, value]) => `${PERSONA_VALUE_NAMES[key]}${Number(value) >= 0.75 ? '很浓' : '偏浓'}`);
  return salient.length >= 2
    ? `你此前对自己情感状态的自评（你自己记下的底色，不是设定，会随相处继续变）：对ta——${salient.join('、')}。`
    : '';
}

function sameCore(
  a: StableRoleLayerSnapshot['core'] | undefined,
  source: 'v2' | 'legacy',
  records: StableCoreRecord[],
): boolean {
  return !!a && a.source === source && JSON.stringify(a.records) === JSON.stringify(records);
}

export function resolveStableRoleLayer(
  aiId: string,
  previous: StableRoleLayerSnapshot | null,
  coreLoad: StableCoreLoad,
  personaLoad: StablePersonaLoad,
  now = Date.now(),
  forgetRev?: number,
): StableRoleLayerSnapshot {
  const records = canonicalStableCoreRecords(coreLoad.records);
  const canUseLoadedCore = coreLoad.source !== 'unavailable'
    && !(coreLoad.source === 'legacy' && !coreLoad.v2Available && previous?.core?.source === 'v2');
  // 远端成功却一行都没返回、而旧核心非空：先当可疑，不当真实状态。远端确实返回了行、只是被稳定层过滤
  // （知识缺口/检索态），不是空集，照旧算真实读取。自首次怀疑起 ≥10 分钟的再次空读才是远端确认。
  const emptySuccess = canUseLoadedCore && coreLoad.records.length === 0 && (previous?.core?.records.length || 0) > 0;
  const suspectSince = typeof previous?.suspectAt === 'number' && previous.suspectAt > 0 ? previous.suspectAt : undefined;
  const holdCore = emptySuccess && !(suspectSince !== undefined && now - suspectSince >= STABLE_EMPTY_CONFIRM_MS);
  const remoteComplete = coreLoad.source !== 'unavailable' && personaLoad.ok && !holdCore;
  const next: StableRoleLayerSnapshot = {
    v: 1,
    aiId,
    ...(remoteComplete ? { checkedAt: now } : previous?.checkedAt ? { checkedAt: previous.checkedAt } : {}),
  };
  if (holdCore) {
    next.core = previous!.core;
    next.suspectAt = suspectSince ?? now;
  } else if (canUseLoadedCore) {
    next.core = sameCore(previous?.core, coreLoad.source as 'v2' | 'legacy', records)
      ? previous!.core
      : { source: coreLoad.source as 'v2' | 'legacy', records, savedAt: now };
  } else if (previous?.core) {
    next.core = previous.core;
    // 不可用不是证据：怀疑窗口从首次空读继续计时，不重置也不提前确认。
    if (suspectSince !== undefined) next.suspectAt = suspectSince;
  }

  if (personaLoad.ok) {
    const line = cleanContent(personaLoad.line, MAX_PERSONA_LINE_CHARS);
    next.persona = previous?.persona?.line === line
      ? previous.persona
      : { line, savedAt: now };
  } else if (previous?.persona) {
    next.persona = previous.persona;
  }
  if (typeof forgetRev === 'number' && Number.isFinite(forgetRev)) {
    // 本轮没读到、沿用旧快照的部分只能继承旧快照的可信度，不能借新修订号洗白遗忘前的内容。
    const carried = holdCore || (!canUseLoadedCore && !!previous?.core) || (!personaLoad.ok && !!previous?.persona);
    const rev = !carried ? forgetRev
      : typeof previous?.forgetRev === 'number' ? Math.min(forgetRev, previous.forgetRev) : undefined;
    if (rev !== undefined) next.forgetRev = rev;
  }
  return next;
}

export function parseStableRoleLayer(raw: string | null, aiId: string): StableRoleLayerSnapshot | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as StableRoleLayerSnapshot;
    if (value?.v !== 1 || value.aiId !== aiId) return null;
    const checkedAt = Number(value.checkedAt);
    const out: StableRoleLayerSnapshot = {
      v: 1,
      aiId,
      ...(Number.isFinite(checkedAt) && checkedAt > 0 ? { checkedAt } : {}),
    };
    const forgetRev = value.forgetRev;
    if (typeof forgetRev === 'number' && Number.isFinite(forgetRev) && forgetRev >= 0) out.forgetRev = forgetRev;
    if (value.core && (value.core.source === 'v2' || value.core.source === 'legacy')) {
      const records = canonicalStableCoreRecords(Array.isArray(value.core.records) ? value.core.records : []);
      const savedAt = Number(value.core.savedAt);
      if (Number.isFinite(savedAt) && savedAt > 0) out.core = { source: value.core.source, records, savedAt };
    }
    const suspectAt = Number(value.suspectAt);
    if (out.core && out.core.records.length > 0 && Number.isFinite(suspectAt) && suspectAt > 0) out.suspectAt = suspectAt;
    if (value.persona) {
      const savedAt = Number(value.persona.savedAt);
      if (Number.isFinite(savedAt) && savedAt > 0) {
        out.persona = { line: cleanContent(value.persona.line, MAX_PERSONA_LINE_CHARS), savedAt };
      }
    }
    return out.core || out.persona ? out : null;
  } catch {
    return null;
  }
}
