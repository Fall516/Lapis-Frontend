import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bjDayKey, bjDayIndex, bjShift } from '../utils/bjTime.ts';
import {
  Archive, Box, Brain, ChevronDown, Clock, Footprints, Gift, Heart, Layers, Orbit,
  Link2, Pencil, RefreshCw, RotateCcw, Search, Sparkles, Users,
} from 'lucide-react';
import { supabase } from '../utils/supabase';
import { claimDailyRefresh, getCache, markDailyRefresh, releaseDailyRefresh, setCache } from '../utils/dataCache';
import { cacheGet } from '../utils/cache';
import {
  COGNITIVE_TYPE_LABEL, CONSOLIDATION_STAGE_LABEL, fetchMemoryItemsV2, fetchMemorySources, MEMORY_KIND_LABEL,
  getMemoryEventOutboxStatus, retryMemoryEventOutbox, reviseMemory, setMemoryStatus,
  type CognitiveType, type MemoryEventOutboxStatus, type MemoryKind, type MemoryStatus, type MemoryV2Item,
} from '../utils/memoryV2';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { ModuleSummary } from '../components/ModuleSummary';
import { StarlightConstellation, FallMark } from '../components/StarlightConstellation';
import { RoleAvatar } from '../components/RoleAvatar';
import { RolePickerModal } from '../components/RolePickerModal';
import { ALL_ROLES_VIEW } from '../components/RoleViewPicker';
import { useAppStore } from '../stores/appStore';
import { Expl } from '../components/Expl';
import { OverlayCloseButton } from '../components/OverlayCloseButton';
import { SearchField } from '../components/SearchField';
import {
  getMemoryWriteOutboxStatus, retryMemoryWriteOutbox, type MemoryWriteOutboxStatus,
} from '../utils/memoryService';
import {
  dedupeSemanticHits, semanticMemorySearch, SIMILAR_DUP_FLOOR, similarToMemory, type SemanticSearchRow,
} from '../utils/memorySemanticSearch';

type MemoryTab = 'all' | 'recent' | 'growing' | 'deep' | 'important' | 'about' | 'archive' | 'ombre';
interface CategoryStats { category: string; count: number }
interface MemoryListCache { items: MemoryV2Item[]; hasMore: boolean; sims?: Record<string, number> }
interface LibraryStats {
  total: number; active: number; concrete: number; resting: number; organized: number; ombreOrigin: number;
  activeCreated7d?: number; oldLowActive30d?: number; foldedSourcesCovered7d?: number;
}
interface MemoryGroup { key: string; label: string; items: MemoryV2Item[] }
interface MemoryStatsCache {
  stats: CategoryStats[];
  stageCounts: Record<string, number>;
  libraryStats: LibraryStats;
  tabCounts: Partial<Record<MemoryTab, number>>;
  ombreCount: number;
}
interface RoleMemoryStats {
  aiId: string;
  name: string;
  active: number;
  created7d: number;
  oldLowActive30d: number;
}

const FOLD_CATEGORIES = new Set(['折叠摘要', '核心折叠', '老化沉淀', '归拢']);
const ABOUT_KINDS = new Set<MemoryKind>(['preference', 'feeling', 'relationship', 'promise', 'reflection']);
const ABOUT_TYPES = new Set<CognitiveType>(['affective', 'relational', 'preference_boundary', 'prospective', 'procedural', 'reflective', 'self_model']);

/** Ombre先后导入过两代命名：Ombre·*（新）和ombre_*（旧），两者都是同一批旧大脑资料。 */
function isOmbreMemory(m: Partial<MemoryV2Item> & { category?: string | null }): boolean {
  const category = String(m.legacy_category || m.category || '');
  return m.source_kind === 'ombre'
    || category.startsWith('Ombre·')
    || category.startsWith('ombre_')
    || String(m.source_ref || '').startsWith('ombre:');
}

function legacyKind(category: string): MemoryKind {
  if (['preference', '偏好'].includes(category)) return 'preference';
  if (['companion_felt', '感受'].includes(category)) return 'feeling';
  if (['relationship', 'st_relation', '角色印象'].includes(category)) return 'relationship';
  if (['promise', 'follow_up', 'st_plan', 'companion_daily_plan', '约定'].includes(category)) return 'promise';
  if (['fact', '事实', 'st_archive'].includes(category)) return 'fact';
  if (['演变记忆', '人格档案'].includes(category)) return 'reflection';
  if (category === 'hold' || category === 'ombre_permanent' || /^Ombre·.*permanent/i.test(category)) return 'anchor';
  return 'episode';
}
function legacyDerived(category: string, sourceId?: string): MemoryV2Item['derived_kind'] {
  const sid = sourceId || '';
  if (FOLD_CATEGORIES.has(category) || /^(fold|lightfold|age|cluster):/.test(sid)) return 'folded';
  if (category === '演变记忆' || sid.startsWith('evolve:')) return 'evolved';
  if (category.startsWith('st_') || category.startsWith('Ombre·') || category.startsWith('ombre_') || sid.startsWith('ombre:')) return 'imported';
  if (sid === 'manual') return 'manual';
  if (/^(distill|distill-room|turngate):/.test(sid)) return 'distilled';
  return 'original';
}
function legacyToV2(row: any): MemoryV2Item {
  const category = String(row.category || '');
  const derived = legacyDerived(category, row.source_id);
  return {
    id: `legacy-${row.id}`, legacy_id: Number(row.id), ai_id: row.ai_id || 'companion', kind: legacyKind(category),
    content: String(row.content || ''), status: row.archived ? 'archived' : 'active',
    pinned: category === 'hold' || category === 'ombre_permanent' || /^Ombre·.*permanent/i.test(category), importance: Number(row.importance || 0),
    strength: Math.min(1, Number(row.importance || 3) / 10 + 0.2), confidence: derived === 'folded' ? 0.68 : derived === 'imported' ? 0.72 : 0.88,
    event_at: row.created_at, source_kind: category.startsWith('Ombre·') || category.startsWith('ombre_') ? 'ombre' : category,
    source_ref: row.source_id || null, derived_kind: derived, last_recalled_at: row.last_recalled_at || null,
    created_at: row.created_at, updated_at: row.created_at,
    cognitive_type: legacyKind(category) === 'relationship' ? 'relational'
      : legacyKind(category) === 'preference' ? 'preference_boundary'
      : legacyKind(category) === 'feeling' ? 'affective'
      : legacyKind(category) === 'promise' ? 'prospective'
      : legacyKind(category) === 'reflection' ? 'reflective'
      : legacyKind(category) === 'anchor' ? 'self_model'
      : legacyKind(category) === 'fact' ? 'semantic' : 'episodic',
    consolidation_stage: derived === 'evolved' ? 'schema'
      : category === 'hold' || category === 'ombre_permanent' || /^Ombre·.*permanent/i.test(category) ? 'deep'
      : Number(row.importance || 0) >= 6 ? 'settled' : 'growing',
  };
}
function importanceScore(m: MemoryV2Item): number {
  const ageDays = Math.max(0, (Date.now() - new Date(m.event_at || m.created_at).getTime()) / 86400000);
  const recency = Math.max(0, 3 - Math.log10(ageDays + 1) * 1.6);
  const recalled = m.last_recalled_at ? Math.max(0, 1.5 - (Date.now() - new Date(m.last_recalled_at).getTime()) / (90 * 86400000)) : 0;
  const derivedPenalty = m.derived_kind === 'folded' ? 4 : m.derived_kind === 'imported' ? 5 : 0;
  const retention = Number(m.retention_score ?? 0.45) * 7;
  const access = Number(m.access_score ?? 0.5) * 3;
  const deep = m.consolidation_stage === 'deep' || m.consolidation_stage === 'schema' ? 2 : 0;
  return m.importance * 1.8 + m.strength * 3 + retention + access + deep + recency + recalled - derivedPenalty;
}
function fmtDate(iso: string): string {
  const t = Date.parse(iso); if (isNaN(t)) return '';
  return bjDayKey(t);
}

function dateGroupLabel(iso: string): string {
  const t = Date.parse(iso); if (isNaN(t)) return '更早的记忆';
  const diff = bjDayIndex() - bjDayIndex(t);
  if (diff === 0) return '今天'; if (diff === 1) return '昨天'; if (diff < 7) return `${diff}天前`;
  const d = bjShift(t);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`;
}

function groupLabelFor(tab: MemoryTab, m: MemoryV2Item): string {
  if (tab === 'all') {
    if (m.status === 'superseded') return '被修正过的旧版';
    if (m.status !== 'active' || m.consolidation_stage === 'dormant') return '沉睡与收纳';
    if (['folded', 'imported'].includes(m.derived_kind) || isOmbreMemory(m)) return '整理、导入与旧资料';
    return '现在仍在生长的具体记忆';
  }
  if (tab === 'recent' || tab === 'ombre') return dateGroupLabel(m.event_at || m.created_at);
  if (tab === 'growing') return CONSOLIDATION_STAGE_LABEL[m.consolidation_stage || 'growing'] || '正在形成';
  if (tab === 'deep') return m.consolidation_stage === 'schema' ? '融合成的认识' : '深层原记忆';
  if (tab === 'important') return m.importance >= 8 ? '非常重要 · 8～10颗' : m.importance >= 5 ? '重要 · 5～7颗' : '有分量 · 1～4颗';
  if (tab === 'about') return m.cognitive_type ? COGNITIVE_TYPE_LABEL[m.cognitive_type] : MEMORY_KIND_LABEL[m.kind] || '关于我们';
  if (m.status === 'superseded') return '被修正过的旧版';
  if (m.consolidation_stage === 'dormant') return '暂时沉睡';
  return '已经收纳';
}

const TAB_META: Record<Exclude<MemoryTab, 'ombre'>, { label: string; note: string; icon: any }> = {
  all: { label: '全部记忆', note: '当前记忆与完整历史总账', icon: Brain },
  recent: { label: '最近发生', note: '真实经历', icon: Clock },
  growing: { label: '正在形成', note: '从痕迹到稳定', icon: Layers },
  deep: { label: '深层记忆', note: '自动沉淀与融合', icon: Brain },
  important: { label: '最重要', note: '四芒星与当前分量', icon: Sparkles },
  about: { label: '关于我们', note: '关系、感受与默契', icon: Heart },
  archive: { label: '沉睡与旧版', note: '淡去但没有删除', icon: Box },
};

export function MemoryCenter() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const memoryCapacityTarget = useAppStore((s) => s.memoryCapacityTarget ?? 32_000);
  const [selectedAi, setSelectedAi] = useState(currentAiId || 'companion');
  const [showRolePick, setShowRolePick] = useState(false);
  const [tab, setTab] = useState<MemoryTab>('all');
  const [query, setQuery] = useState('');
  // 八八〇批·按意思找：默认关（默认行为=旧版纯关键词一字不变），开关记住上次选择。
  const [semanticOn, setSemanticOn] = useState(() => { try { return localStorage.getItem('xy-memcenter-semantic-v1') === '1'; } catch { return false; } });
  const [semSims, setSemSims] = useState<Record<string, number>>({});
  const [semFail, setSemFail] = useState(false);
  // 八八二批：记录当前 items/semSims 属于哪个搜索视图——自动展开只在数据就位后执行，
  // 否则 query 刚变、防抖中的 280ms 窗口里 effect 会拿上一版旧列表抢跑并把视图标记为已展开，
  // 语义组（意思相近的记忆）的 key 那时还不存在，真数据落地后就再也不会被自动打开。
  const [loadedView, setLoadedView] = useState('');
  const [items, setItems] = useState<MemoryV2Item[]>([]);
  const [stats, setStats] = useState<CategoryStats[]>([]);
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({});
  const [libraryStats, setLibraryStats] = useState<LibraryStats>({ total: 0, active: 0, concrete: 0, resting: 0, organized: 0, ombreOrigin: 0 });
  const [tabCounts, setTabCounts] = useState<Partial<Record<MemoryTab, number>>>({});
  const [ombreCount, setOmbreCount] = useState(0);
  const [roleStats, setRoleStats] = useState<RoleMemoryStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionNote, setActionNote] = useState('');
  const [showInternal, setShowInternal] = useState(false);
  const [delCat, setDelCat] = useState<CategoryStats | null>(null);
  const [sourceItem, setSourceItem] = useState<MemoryV2Item | null>(null);
  const [sourceRows, setSourceRows] = useState<any[]>([]);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [revisionItem, setRevisionItem] = useState<MemoryV2Item | null>(null);
  const [revisionText, setRevisionText] = useState('');
  const [revisionSaving, setRevisionSaving] = useState(false);
  // 八八四批·找相似：simRows null=向量线不可用，[]=正常但没有相近记忆。
  const [simItem, setSimItem] = useState<MemoryV2Item | null>(null);
  const [simRows, setSimRows] = useState<SemanticSearchRow[] | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const [showOverview, setShowOverview] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(48);
  const [hasMore, setHasMore] = useState(false);
  const [pipeline, setPipeline] = useState<any>(null);
  const [writeOutbox, setWriteOutbox] = useState<MemoryWriteOutboxStatus>(() => getMemoryWriteOutboxStatus());
  const [eventOutbox, setEventOutbox] = useState<MemoryEventOutboxStatus>(() => getMemoryEventOutboxStatus());
  const loadSeq = useRef(0);
  // 九〇〇批：统计请求也要有和列表同样的角色闸门。快速切换角色时，旧 RPC/兜底
  // 可能晚到；旧响应只能留在网络层，不能覆盖新角色的数字或写入新角色缓存。
  const statsLoadSeq = useRef(0);
  const roleStatsLoadSeq = useRef(0);
  const latestSelectedAi = useRef(selectedAi);
  latestSelectedAi.current = selectedAi;

  const aiIds = useCallback(() => selectedAi === 'all'
    ? [...new Set([currentAiId, 'companion', ...roles.map((r) => r.id)].filter(Boolean))]
    : [selectedAi], [selectedAi, currentAiId, roles]);
  const semanticActive = semanticOn && query.trim().length >= 2;
  const cacheKey = `memory-center-v8:${selectedAi}:${tab}:${query.trim()}:${visibleLimit}${semanticActive ? ':sem' : ''}`;
  // 搜索视图签名（八八二批）：故意不含 visibleLimit——「再展开」翻页不该重触自动展开、更不该收掉用户手动开的组。
  const searchView = `${selectedAi}:${tab}:${query.trim()}:${semanticActive ? 1 : 0}`;
  // v9：统计口径/失败态已收紧，旧 v8 可能存过假 0；只换统计镜像键，不清理记忆正文。
  const statsCacheKey = `memory-center-stats-v9:${selectedAi}`;
  const pipelineCacheKey = 'memory-center-pipeline-v1';

  // 九〇一批：管理视图只读复用已有容量聚合 RPC，按角色补一张小水位表。
  // 不拉记忆正文、不写表、不调用模型；单角色视图不发额外请求。
  const loadRoleStats = useCallback(async () => {
    const requestSeq = ++roleStatsLoadSeq.current;
    if (selectedAi !== 'all') { setRoleStats([]); return; }
    const targets = [...new Map(roles.filter((role) => role.id).map((role) => [role.id, role])).values()];
    if (!targets.length) { setRoleStats([]); return; }
    const rows = await Promise.all(targets.map(async (role) => {
      try {
        const result = await supabase.rpc('memory_capacity_stats', { p_ai_id: role.id });
        if (result.error) return null;
        const payload = result.data as any;
        if (payload?.scopeAiId != null && String(payload.scopeAiId) !== String(role.id)) return null;
        const totals = payload?.totals || {};
        const growth = payload?.growth || {};
        const active = Number(totals.active);
        const created7d = Number(growth.activeCreated7d);
        const oldLowActive30d = Number(growth.oldLowActive30d);
        if (![active, created7d, oldLowActive30d].every((n) => Number.isFinite(n) && n >= 0)) return null;
        return { aiId: role.id, name: role.name || role.id, active, created7d, oldLowActive30d };
      } catch { return null; }
    }));
    if (requestSeq !== roleStatsLoadSeq.current || latestSelectedAi.current !== 'all') return;
    setRoleStats(rows.filter((row): row is RoleMemoryStats => row !== null));
  }, [roles, selectedAi]);

  useEffect(() => {
    const refreshStatus = () => setWriteOutbox(getMemoryWriteOutboxStatus());
    const refreshEventStatus = () => setEventOutbox(getMemoryEventOutboxStatus());
    window.addEventListener('pgy:memory-outbox-changed', refreshStatus);
    window.addEventListener('pgy:memory-event-outbox-changed', refreshEventStatus);
    return () => {
      window.removeEventListener('pgy:memory-outbox-changed', refreshStatus);
      window.removeEventListener('pgy:memory-event-outbox-changed', refreshEventStatus);
    };
  }, []);

  const fetchV2Scope = useCallback(async (status: MemoryStatus, limit = 260): Promise<MemoryV2Item[] | null> => {
    const fetchPaged = async (aiId?: string) => {
      const rows: MemoryV2Item[] = [];
      for (let offset = 0; offset < limit; offset += 300) {
        const take = Math.min(300, limit - offset);
        const page = await fetchMemoryItemsV2({ aiId, status, search: query, limit: take, offset });
        if (page === null) return null;
        rows.push(...page);
        if (page.length < take) break;
      }
      return rows;
    };
    if (selectedAi === 'all') return fetchPaged();
    const all = await Promise.all(aiIds().map((aiId) => fetchPaged(aiId)));
    if (all.some((r) => r === null)) return null;
    return all.flatMap((r) => r || []);
  }, [aiIds, query, selectedAi]);

  // 二二六〇批（w8f1留观·2210同款病）：旧表兜底也要认error——supabase查询失败不抛异常，
  // 以前 (data||[]) 把失败装成空列表，V2线和兜底线双双"成功返回[]"时空账落缓存钉死一天。
  // 失败返回 null（与 fetchV2Scope 同约定），由 load 统一退当日名额。
  const fetchLegacyFallback = useCallback(async (status: MemoryStatus): Promise<MemoryV2Item[] | null> => {
    let q: any = supabase.from('companion_memory').select('id,ai_id,category,content,importance,created_at,archived,source_id,last_recalled_at')
      .eq('archived', status !== 'active').order('created_at', { ascending: false }).limit(260);
    if (selectedAi !== 'all') q = q.eq('ai_id', selectedAi);
    if (query.trim()) q = q.ilike('content', `%${query.trim().replace(/[%_]/g, '')}%`);
    const { data, error } = await q;
    if (error) return null;
    return (data || []).map(legacyToV2);
  }, [selectedAi, query]);

  const fetchOmbreScope = useCallback(async (limit = 260): Promise<MemoryV2Item[] | null> => {
    const rows: MemoryV2Item[] = [];
    for (let offset = 0; offset < limit; offset += 300) {
      const take = Math.min(300, limit - offset);
      let q: any = supabase.from('companion_memory')
        .select('id,ai_id,category,content,importance,created_at,archived,source_id,last_recalled_at')
        .or('category.like.Ombre·%,category.like.ombre_%')
        .order('created_at', { ascending: false }).range(offset, offset + take - 1);
      if (selectedAi !== 'all') q = q.eq('ai_id', selectedAi);
      if (query.trim()) q = q.ilike('content', `%${query.trim().replace(/[%_]/g, '')}%`);
      const { data, error } = await q;
      if (error) return null; // 二二六〇批：读取失败≠没数据，交由 load 退当日名额
      const page = (data || []).map(legacyToV2);
      rows.push(...page);
      if (page.length < take) break;
    }
    return rows;
  }, [query, selectedAi]);

  const loadStats = useCallback(async (force = false) => {
    const targetSelectedAi = selectedAi;
    const statsSeq = ++statsLoadSeq.current;
    const isCurrentStatsRequest = () => statsSeq === statsLoadSeq.current && latestSelectedAi.current === targetSelectedAi;
    if (!force) {
      const cached = getCache<MemoryStatsCache>(statsCacheKey);
      if (cached && isCurrentStatsRequest()) {
        setStats(cached.stats); setStageCounts(cached.stageCounts); setLibraryStats(cached.libraryStats);
        setTabCounts(cached.tabCounts); setOmbreCount(cached.ombreCount);
      }
      if (!claimDailyRefresh(statsCacheKey)) return;
    } else markDailyRefresh(statsCacheKey);
    // 容量聚合在 Supabase 内完成，只回一个不含正文的小 JSON。即使未来有6万/60万条，
    // 手机也不会为了统计拉5000条元数据；旧五路查询只保留为迁移尚未落地时的兼容退路。
    // 网络层 reject 与 { error } 都代表“这次没读到”，不能让异常中断 loadStats，
    // 否则每日刷新名额会被占住、旧缓存也会一直停在半截状态。先把 RPC 读失败
    // 归一成 null，再走下面的旧表兼容退路（仍然只读，不会把失败冒充成 0）。
    let capacityRes: { data?: any; error?: unknown } | null = null;
    try {
      capacityRes = await supabase.rpc('memory_capacity_stats', {
        p_ai_id: selectedAi === 'all' ? null : selectedAi,
      });
    } catch { /* 网络拒绝/超时：交给旧表只读退路 */ }
    const capacity: any = capacityRes?.error ? null : capacityRes?.data;
    const finiteCount = (value: unknown) => {
      const n = Number(value);
      return value != null && Number.isFinite(n) && n >= 0;
    };
    const completeCountMap = (value: unknown) => value && typeof value === 'object'
      && Object.values(value as Record<string, unknown>).every(finiteCount);
    const completeGrowth = ['created7d', 'activeCreated7d', 'oldLowActive30d', 'foldedSourcesCovered7d']
      .every((key) => finiteCount(capacity?.growth?.[key]));
    const completeCapacity = capacity?.totals && capacity?.tabs && capacity?.stages
      && Array.isArray(capacity?.categories)
      && ['total', 'active', 'archived', 'concrete', 'organized', 'ombre'].every((key) => finiteCount(capacity.totals[key]))
      && completeCountMap(capacity.tabs) && completeCountMap(capacity.stages)
      && capacity.categories.every((row: any) => row && finiteCount(row.count))
      && completeGrowth;
    if (capacity?.totals && capacity?.tabs && capacity?.stages && Array.isArray(capacity?.categories) && completeCapacity) {
      if (!isCurrentStatsRequest()) return;
      const totals = capacity.totals;
      const growth = capacity.growth || {};
      const nextStats = capacity.categories.map((row: any) => ({
        category: String(row.category || ''), count: Number(row.count || 0),
      })).filter((row: CategoryStats) => row.category);
      const stages = Object.fromEntries(Object.entries(capacity.stages).map(([key, value]) => [key, Number(value || 0)]));
      const active = Number(totals.active || 0); const total = Number(totals.total || 0);
      const ombre = Number(totals.ombre || 0);
      const nextLibraryStats: LibraryStats = {
        total, active, concrete: Number(totals.concrete || 0), organized: Number(totals.organized || 0),
        ombreOrigin: ombre, resting: Math.max(0, Number(totals.archived ?? total - active)),
        activeCreated7d: Number(growth.activeCreated7d || 0),
        oldLowActive30d: Number(growth.oldLowActive30d || 0),
        foldedSourcesCovered7d: Number(growth.foldedSourcesCovered7d || 0),
      };
      const nextTabCounts = Object.fromEntries(Object.entries(capacity.tabs).map(([key, value]) => [key, Number(value || 0)])) as Partial<Record<MemoryTab, number>>;
      setStats(nextStats); setStageCounts(stages); setLibraryStats(nextLibraryStats);
      setTabCounts(nextTabCounts); setOmbreCount(ombre);
      setCache<MemoryStatsCache>(statsCacheKey, { stats: nextStats, stageCounts: stages, libraryStats: nextLibraryStats, tabCounts: nextTabCounts, ombreCount: ombre });
      return;
    }
    let q: any = supabase.from('companion_memory').select('category').eq('archived', false);
    if (selectedAi !== 'all') q = q.eq('ai_id', selectedAi);
    let v2q: any = supabase.from('memory_items_v2')
      .select('status,consolidation_stage,derived_kind,source_kind,source_ref,legacy_category,kind,cognitive_type,evidence_count,importance')
      .eq('status', 'active');
    let totalQ: any = supabase.from('memory_items_v2').select('id', { count: 'exact', head: true });
    let activeQ: any = supabase.from('memory_items_v2').select('id', { count: 'exact', head: true }).eq('status', 'active');
    let ombreQ: any = supabase.from('companion_memory').select('id', { count: 'exact', head: true })
      .or('category.like.Ombre·%,category.like.ombre_%');
    if (selectedAi !== 'all') {
      v2q = v2q.eq('ai_id', selectedAi); totalQ = totalQ.eq('ai_id', selectedAi);
      activeQ = activeQ.eq('ai_id', selectedAi); ombreQ = ombreQ.eq('ai_id', selectedAi);
    }
    let legacyResults: any[];
    try {
      legacyResults = await Promise.all([q, v2q.limit(5000), totalQ, activeQ, ombreQ]);
    } catch {
      // 与查询返回 error 同口径：释放当天名额，保留已有缓存/显示，下一次再核对。
      releaseDailyRefresh(statsCacheKey);
      return;
    }
    const [dRes, v2Res, totalRes, activeRes, ombreRes] = legacyResults;
    // 二二六〇批：五路任一带error→本轮不落账+退回当日名额。以前只看主表data，v2/count线失败时
    // (v2rows||[])和(count||0)把失败折成"全0"照常落缓存——统计卡整天顶着假零。
    const legacyShapeOk = Array.isArray(dRes.data) && Array.isArray(v2Res.data)
      && [totalRes.count, activeRes.count, ombreRes.count].every(finiteCount);
    if (dRes.error || v2Res.error || totalRes.error || activeRes.error || ombreRes.error || !dRes.data) {
      releaseDailyRefresh(statsCacheKey);
      return;
    }
    if (!legacyShapeOk) {
      releaseDailyRefresh(statsCacheKey);
      return;
    }
    if (!isCurrentStatsRequest()) return;
    const data = dRes.data; const v2rows = v2Res.data;
    const local = data.filter((r: any) => !isOmbreMemory({ category: r.category }));
    const counts: Record<string, number> = {};
    for (const r of local) counts[r.category] = (counts[r.category] || 0) + 1;
    const nextStats = Object.entries(counts).map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count);
    setStats(nextStats);
    const stages: Record<string, number> = {};
    const activeRows = (v2rows || []) as any[];
    for (const r of activeRows) {
      const key = String(r.consolidation_stage || 'growing'); stages[key] = (stages[key] || 0) + 1;
    }
    setStageCounts(stages);
    const isConcrete = (r: any) => !['folded', 'imported'].includes(r.derived_kind) && !isOmbreMemory(r);
    const total = Number(totalRes.count); const active = Number(activeRes.count);
    const concrete = activeRows.filter(isConcrete).length;
    const organized = activeRows.filter((r) => ['folded', 'imported'].includes(r.derived_kind)).length;
    const ombre = Number(ombreRes.count);
    const nextLibraryStats = { total, active, concrete, organized, ombreOrigin: ombre, resting: Math.max(0, total - active) };
    const nextTabCounts: Partial<Record<MemoryTab, number>> = {
      all: total,
      recent: activeRows.filter((r) => isConcrete(r) && r.consolidation_stage !== 'dormant').length,
      growing: activeRows.filter((r) => isConcrete(r) && ['trace', 'growing', 'settled'].includes(r.consolidation_stage || 'growing')).length,
      deep: activeRows.filter((r) => isConcrete(r) && ['deep', 'schema'].includes(r.consolidation_stage || '')
        && (r.consolidation_stage !== 'schema' || r.derived_kind !== 'evolved' || Number(r.evidence_count || 0) >= 2)).length,
      important: concrete,
      about: activeRows.filter((r) => isConcrete(r) && (ABOUT_KINDS.has(r.kind) || ABOUT_TYPES.has(r.cognitive_type))).length,
      archive: Math.max(0, total - active) + (stages.dormant || 0),
      ombre,
    };
    setOmbreCount(ombre); setLibraryStats(nextLibraryStats); setTabCounts(nextTabCounts);
    setCache<MemoryStatsCache>(statsCacheKey, { stats: nextStats, stageCounts: stages, libraryStats: nextLibraryStats, tabCounts: nextTabCounts, ombreCount: ombre });
  }, [selectedAi, statsCacheKey]);

  const load = useCallback(async (force = false) => {
    const seq = ++loadSeq.current;
    const cached = !force ? getCache<MemoryListCache>(cacheKey) : null;
    if (cached) { setItems(cached.items); setHasMore(cached.hasMore); setSemSims(cached.sims || {}); setLoadedView(searchView); setLoading(false); } else setLoading(true);
    if (!force && !claimDailyRefresh(cacheKey)) { if (!cached) setLoading(false); return; }
    if (force) markDailyRefresh(cacheKey);
    // 八八〇批·按意思找：语义线和关键词线并行跑；语义线失败只回退、绝不拖垮关键词结果。
    const semanticPromise = semanticActive ? semanticMemorySearch(aiIds(), query) : null;
    const fetchTarget = Math.min(5000, Math.max(360, visibleLimit + 180));
    let rows: MemoryV2Item[] | null;
    if (tab === 'ombre') {
      rows = await fetchOmbreScope(fetchTarget);
    } else if (tab === 'all') {
      const [activeRows, archivedRows, supersededRows] = await Promise.all([
        fetchV2Scope('active', fetchTarget), fetchV2Scope('archived', fetchTarget), fetchV2Scope('superseded', fetchTarget),
      ]);
      rows = activeRows === null || archivedRows === null || supersededRows === null ? null : [...activeRows, ...archivedRows, ...supersededRows];
      if (rows === null) {
        const [activeLegacy, archivedLegacy] = await Promise.all([fetchLegacyFallback('active'), fetchLegacyFallback('archived')]);
        rows = activeLegacy === null || archivedLegacy === null ? null : [...activeLegacy, ...archivedLegacy];
      }
    } else if (tab === 'archive') {
      const [a, s, dormant] = await Promise.all([
        fetchV2Scope('archived', fetchTarget), fetchV2Scope('superseded', fetchTarget), fetchV2Scope('active', Math.min(600, fetchTarget)),
      ]);
      rows = a === null || s === null || dormant === null ? null : [...a, ...s, ...dormant.filter((m) => m.consolidation_stage === 'dormant')];
      if (rows === null) rows = await fetchLegacyFallback('archived');
    } else {
      rows = await fetchV2Scope('active', fetchTarget);
      if (rows === null) rows = await fetchLegacyFallback('active');
    }
    // 二二六〇批：V2线和旧表兜底线**双双**失败才算这轮真失败（在语义并入前定格——语义命中是加菜不是主粮）。
    const coreFailed = rows === null;
    // 语义命中并入关键词结果（去重后走和关键词行完全同一套栏目过滤，不给语义结果开任何后门）。
    const semMap: Record<string, number> = {};
    let semFailed = false;
    if (semanticPromise) {
      const hits = await semanticPromise;
      if (hits === null) semFailed = true;
      else {
        for (const r of dedupeSemanticHits(hits, rows || [])) {
          if (r.archived && tab !== 'all' && tab !== 'archive') continue;
          const v = legacyToV2(r);
          semMap[v.id] = r.similarity;
          rows = [...(rows || []), v];
        }
      }
    }
    if (seq !== loadSeq.current) return;
    setSemFail(semFailed);
    let filtered = rows || [];
    if (tab === 'recent') filtered = filtered.filter((m) => !['folded', 'imported'].includes(m.derived_kind) && !isOmbreMemory(m) && m.consolidation_stage !== 'dormant');
    else if (tab === 'growing') filtered = filtered.filter((m) => ['trace', 'growing', 'settled'].includes(m.consolidation_stage || 'growing') && !isOmbreMemory(m) && !['folded', 'imported'].includes(m.derived_kind));
    else if (tab === 'deep') filtered = filtered.filter((m) => {
      if (!['deep', 'schema'].includes(m.consolidation_stage || '') || isOmbreMemory(m) || m.derived_kind === 'imported') return false;
      if (m.derived_kind === 'folded') return false; // 折叠摘要只在内部整理里，不冒充深层记忆
      if (m.consolidation_stage === 'schema' && m.derived_kind === 'evolved') return Number(m.evidence_count || 0) >= 2;
      return ['original', 'manual', 'distilled', 'evolved'].includes(m.derived_kind);
    });
    else if (tab === 'important') filtered = filtered.filter((m) => !isOmbreMemory(m) && !['folded', 'imported'].includes(m.derived_kind)).sort((a, b) => importanceScore(b) - importanceScore(a));
    else if (tab === 'about') filtered = filtered.filter((m) => (ABOUT_KINDS.has(m.kind) || !!m.cognitive_type && ABOUT_TYPES.has(m.cognitive_type)) && !isOmbreMemory(m) && m.consolidation_stage !== 'dormant');
    else if (tab === 'archive') filtered = filtered.filter((m) => m.status !== 'active' || m.consolidation_stage === 'dormant');
    else if (tab === 'ombre') filtered = filtered.filter(isOmbreMemory);
    filtered.sort(tab === 'important' ? (a, b) => importanceScore(b) - importanceScore(a) : (a, b) => new Date(b.event_at).getTime() - new Date(a.event_at).getTime());
    // 搜索态排序：字面命中在前（用户就是打的这几个字），意思相近的按相似度降序跟在后面。
    if (semanticActive) filtered = [...filtered.filter((m) => semMap[m.id] == null), ...filtered.filter((m) => semMap[m.id] != null).sort((a, b) => semMap[b.id] - semMap[a.id])];
    const more = filtered.length > visibleLimit || (rows?.length || 0) >= fetchTarget;
    filtered = filtered.slice(0, visibleLimit);
    setSemSims(semMap); setHasMore(more); setLoadedView(searchView);
    // 二二六〇批（w8f1留观·2210同款病）：真失败时①空账不盖已显示的缓存内容②不落缓存
    // （失败[]落进TTL=0的缓存=永久空账）③退回当日核对名额（下次进页立刻重试而非钉死到明天）。
    if (filtered.length || !coreFailed) {
      setItems(filtered);
      if (!coreFailed) setCache(cacheKey, { items: filtered, hasMore: more, sims: semanticActive ? semMap : undefined });
    }
    if (coreFailed) releaseDailyRefresh(cacheKey);
    setLoading(false);
  }, [aiIds, cacheKey, searchView, query, semanticActive, tab, fetchV2Scope, fetchLegacyFallback, fetchOmbreScope, visibleLimit]);

  useEffect(() => { void loadStats(false); }, [loadStats]);
  useEffect(() => { void loadRoleStats(); }, [loadRoleStats]);
  useEffect(() => {
    const cached = getCache<any>(pipelineCacheKey); if (cached) setPipeline(cached);
    if (!claimDailyRefresh(pipelineCacheKey)) return;
    // 二二六〇批：拿不到（非200/超时/形状不对）退回当日名额，下次进页重试而非钉死一天。
    void fetch('/api/memory-pipeline/status', { signal: AbortSignal.timeout(8000) })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        if (d && (d.fold || d.evolve || d.relations)) { setPipeline(d); setCache(pipelineCacheKey, d); }
        else releaseDailyRefresh(pipelineCacheKey);
      })
      .catch(() => releaseDailyRefresh(pipelineCacheKey));
  }, [pipelineCacheKey]);
  useEffect(() => {
    const t = setTimeout(() => { void load(false); }, query ? 280 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const refresh = async () => {
    setRefreshing(true);
    try { await Promise.all([load(true), loadStats(true)]); }
    finally { setRefreshing(false); }
  };
  const note = (s: string) => { setActionNote(s); setTimeout(() => setActionNote(''), 5000); };

  const moveStatus = async (item: MemoryV2Item, status: MemoryStatus) => {
    let ok = false;
    if (item.id.startsWith('legacy-') && item.legacy_id != null) {
      const archived = status !== 'active';
      const { error } = await supabase.from('companion_memory').update(archived ? { archived: true, embedding: null } : { archived: false }).eq('id', item.legacy_id);
      ok = !error;
    } else ok = await setMemoryStatus(item, status);
    note(ok ? (status === 'active' ? '已经恢复到记忆里' : '已经收进收纳箱，原件仍在') : '操作失败，原件没有改变');
    if (ok) await Promise.all([load(true), loadStats(true)]);
  };
  const saveRevision = async () => {
    if (!revisionItem || revisionSaving) return;
    if (revisionText.trim().length < 2) { note('修正后的内容太短了'); return; }
    setRevisionSaving(true);
    const r = await reviseMemory(revisionItem, revisionText);
    setRevisionSaving(false);
    if (!r.ok) { note(r.error || '修正失败，旧版没有改变'); return; }
    void import('../stores/chatStore').then((m) => m.invalidateRolePromptCache(revisionItem.ai_id)).catch(() => {});
    setRevisionItem(null); setRevisionText('');
    note('修正好了；旧版已保留在收纳箱，新版开始生效');
    await Promise.all([load(true), loadStats(true)]);
  };
  const archiveCategory = async (s: CategoryStats) => {
    let q: any = supabase.from('companion_memory').update({ archived: true, embedding: null }).eq('category', s.category).eq('archived', false);
    if (selectedAi !== 'all') q = q.eq('ai_id', selectedAi);
    const { error } = await q; setDelCat(null);
    note(error ? '收纳失败，原件没有改变' : `已把「${s.category}」收进收纳箱，原件可恢复`);
    if (!error) await Promise.all([load(true), loadStats(true)]);
  };
  const scanExactDuplicates = async () => {
    let q: any = supabase.from('companion_memory').select('ai_id,content').eq('archived', false);
    if (selectedAi !== 'all') q = q.eq('ai_id', selectedAi);
    const { data } = await q; const seen = new Set<string>(); let n = 0;
    for (const r of data || []) { const k = `${r.ai_id}|${String(r.content || '').trim()}`; if (seen.has(k)) n++; else seen.add(k); }
    note(n ? `发现${n}条逐字重复候选；没有自动删除，可去夜间巡检逐项确认` : '没有发现逐字重复记忆');
  };
  const showSources = async (item: MemoryV2Item) => {
    setSourceItem(item); setSourceRows([]); setSourceLoading(true);
    let rows = item.id.startsWith('legacy-') ? [] : await fetchMemorySources(item.id);
    if (!rows.length && item.source_ref) rows = [{ source_kind: item.source_kind, source_ref: item.source_ref }];
    const enriched = await Promise.all(rows.slice(0, 24).map(async (r: any) => {
      if (!r.source_msg_id) return r;
      try { return { ...r, message: await cacheGet<any>('messages', r.source_msg_id) }; } catch { return r; }
    }));
    setSourceRows(enriched); setSourceLoading(false);
  };

  // 八八四批：以这条记忆为原点找意思相近的原件——优先用行内已存向量（零嵌入调用），纯只读。
  const showSimilar = async (item: MemoryV2Item) => {
    setSimItem(item); setSimRows(null); setSimLoading(true);
    const rows = await similarToMemory(item);
    // 归档行防御性过滤：正常情况下收纳行向量已置空不会被命中。
    setSimRows(rows === null ? null : rows.filter((r) => !r.archived));
    setSimLoading(false);
  };

  const scopeRole = roles.find((r) => r.id === selectedAi);
  const scopeName = selectedAi === 'all' ? '全部角色（管理视图）' : scopeRole?.name || '当前角色';
  // 五六四〇批：主卡入口补能力足迹。带着中枢正在看的角色（全部角色→足迹页的「全部」），零 fetch 零模型。
  const goCapabilityFootprint = () => {
    const st = useAppStore.getState();
    st.setPageRoleView('capability-footprint', selectedAi === 'all' ? ALL_ROLES_VIEW : selectedAi);
    st.setPage('capability-footprint');
  };
  const processingStats = useMemo(() => stats.filter((s) => FOLD_CATEGORIES.has(s.category) || s.category === '演变记忆'), [stats]);
  const stageVisuals = useMemo(() => {
    const memories = (matches: (item: MemoryV2Item) => boolean) => items
      .filter(matches)
      .sort((a, b) => importanceScore(b) - importanceScore(a) || Date.parse(b.event_at || b.created_at) - Date.parse(a.event_at || a.created_at))
      .slice(0, 20)
      .map((item) => ({
        id: item.id,
        label: (MEMORY_KIND_LABEL[item.kind] || '记忆') + ` · ${item.importance || 0}颗`,
        value: Math.max(.5, importanceScore(item)),
        detail: item.content,
        details: [item.content],
      }));
    const stage = (key: string, label: string, value: number, color: string, matches: (item: MemoryV2Item) => boolean) => {
      const children = memories(matches);
      return { key, label, value, color, details: children.slice(0, 4).map((item) => item.detail), children };
    };
    return [
      stage('forming', '正在形成', (stageCounts.trace || 0) + (stageCounts.growing || 0), '#c2a8db', (item) => ['trace', 'growing'].includes(item.consolidation_stage || 'growing')),
      stage('settled', '已经稳定', stageCounts.settled || 0, '#d6ad70', (item) => item.consolidation_stage === 'settled'),
      stage('deep', '深层认识', (stageCounts.deep || 0) + (stageCounts.schema || 0), '#8fa0c0', (item) => ['deep', 'schema'].includes(item.consolidation_stage || '')),
      stage('dormant', '暂时沉睡', stageCounts.dormant || 0, '#aaa096', (item) => item.consolidation_stage === 'dormant' || item.status !== 'active'),
    ];
  }, [items, stageCounts]);
  const stageSlices = useMemo(() => {
    const total = Math.max(1, stageVisuals.reduce((n, s) => n + s.value, 0));
    let offset = 0;
    return stageVisuals.map((s) => {
      const pct = s.value / total * 100;
      const slice = { ...s, pct, offset };
      offset += pct;
      return slice;
    });
  }, [stageVisuals]);
  const pipeAgo = (s: any) => {
    const t = new Date(s?.lastOkAt || s?.lastRunAt || '').getTime(); if (!t || isNaN(t)) return '还没跑过';
    const days = Math.floor((Date.now() - t) / 86400000); return days <= 0 ? '今天' : `${days}天前`;
  };
  const itemGroups = useMemo<MemoryGroup[]>(() => {
    const grouped = new Map<string, MemoryV2Item[]>();
    for (const item of items) {
      // 按意思找时改按命中方式分组：字面命中的一组、意思相近的一组，一眼分得清哪些是语义找回来的。
      const label = semanticActive ? (semSims[item.id] != null ? '意思相近的记忆' : '字面命中的记忆') : groupLabelFor(tab, item);
      const list = grouped.get(label) || []; list.push(item); grouped.set(label, list);
    }
    return [...grouped.entries()].map(([label, groupItems]) => ({ key: `${tab}:${label}`, label, items: groupItems }));
  }, [items, tab, semanticActive, semSims]);
  const sortedRoleStats = useMemo(() => [...roleStats].sort((a, b) => b.active - a.active || b.created7d - a.created7d || a.name.localeCompare(b.name)), [roleStats]);
  const hasRoleOverFiveThousand = sortedRoleStats.some((role) => role.active >= 5000);
  const autoOpenedView = useRef('');
  useEffect(() => {
    // 八八二批：loadedView 闸——只有当前列表确实是这个视图的数据时才自动展开。
    // 没有这道闸时，query 一变 effect 立刻拿旧列表抢跑并标记视图，「意思相近的记忆」组
    // 的 key 在语义结果落地前不存在，等它出现时视图已被标记、永远折叠着出场。
    if (!query.trim() || loadedView !== searchView || !itemGroups.length || autoOpenedView.current === searchView) return;
    autoOpenedView.current = searchView;
    setOpenGroups(new Set(semanticActive ? itemGroups.map((g) => g.key) : [itemGroups[0].key]));
  }, [itemGroups, query, searchView, loadedView, semanticActive]);
  const selectTab = (next: MemoryTab) => {
    setTab(next); setVisibleLimit(48); setExpandedIds(new Set()); setOpenGroups(new Set());
  };
  const toggleMemory = (id: string) => setExpandedIds((prev) => {
    const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next;
  });

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5 geo-pattern">
      <EditorialHeader
        kicker="Memory Home" title="记忆中心"
        icon={<Brain size={22} className="text-lavender shrink-0" strokeWidth={1.8} />}
        subtitle={`${scopeName} · 一套会生长、会沉淀的共同记忆`}
        focusValue={libraryStats.active}
        focusLabel="memories"
        controls={<div className="flex items-center gap-1">
          <button onClick={refresh} title="手动刷新（平时每天至多自动核对一次，不调用模型）" className="p-2 rounded-xl text-brown-light/30 hover:text-accent"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
        </div>}
      />

      {actionNote && <div className="rounded-xl bg-accent/8 text-accent-dim dark:text-accent text-[11px] text-center px-3 py-2">{actionNote}</div>}
      {/* 三四七〇批：space-glass=壁纸态下把这块半透明大区补进「空间卡模糊」车道（此前只透不糊，像漏做了磨砂）；无壁纸零变化 */}
      <section className="space-glass relative overflow-hidden rounded-[26px] border border-cream-dark/22 dark:border-accent/12 bg-white/48 dark:bg-[#1c1a17]/44">
        <div className="pointer-events-none absolute inset-0 opacity-70" style={{ background: 'radial-gradient(circle at 50% 32%, rgba(194,168,219,.16), transparent 31%), radial-gradient(circle at 74% 15%, rgba(214,173,112,.10), transparent 22%)' }} />
        <button onClick={() => setShowRolePick(true)} className="relative w-full flex items-center gap-2 px-4 py-2.5 text-[11.5px] text-brown border-b border-cream-dark/12 dark:border-accent/8">
          {selectedAi === 'all' ? <><Users size={14} className="text-lavender" />全部角色（管理）</> : <><RoleAvatar name={scopeRole?.name} color={scopeRole?.color} avatar={scopeRole?.avatar} size={22} />{scopeRole?.name || '当前角色'}</>}
          <span className="ml-auto text-[8.5px] tracking-[.16em] uppercase text-brown-light/32">Memory Core</span><ChevronDown size={12} className="text-brown-light/28" />
        </button>

        <div className="relative grid grid-cols-1 items-center gap-2 px-3 py-3 min-h-[300px]">
          <StarlightConstellation
            items={stageVisuals}
            center={libraryStats.active}
            centerSub="当前在用"
            accent="#c2a8db"
            caption="生命周期花冠：在用、沉淀、待整理与沉睡"
            contextDetails={items.slice(0, 5).map((item) => item.content)}
            showLegend={false}
            ariaLabel="当前记忆生命周期Fall星群"
            className="!min-h-0 w-full border-0 bg-transparent dark:bg-transparent shadow-none"
          />
          <div className="hidden w-full min-w-0 text-left px-2 sm:px-1" aria-hidden="true">
            <div className="text-[9px] tracking-[.24em] uppercase text-brown-light/40">此刻的大脑</div>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
              {stageSlices.map((s) => <div key={s.key} className="flex items-center gap-1.5 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: s.color }} />
                <span className="text-[9.5px] text-brown-light/50 truncate">{s.label}</span>
                <span className="ml-auto font-display text-[14px] leading-none text-brown tabular-nums">{s.value}</span>
              </div>)}
            </div>
            <p className="mt-2.5 text-[10px] leading-relaxed text-brown-light/45">重复、情绪和真正想起，让记忆逐渐稳定、沉入深层。</p>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-brown-light/42" aria-label="记忆花冠图例">
              <span className="inline-flex items-center gap-1"><FallMark className="w-3.5 h-3.5" color="#c2a8db" />一颗绒籽 = 一类状态</span>
              <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#d6ad70]" />亮度 = 当前量级</span>
            </div>
          </div>
        </div>

        <div className="relative grid grid-cols-3 border-t border-cream-dark/12 dark:border-accent/8 divide-x divide-cream-dark/12 dark:divide-accent/8">
          <div className="py-1.5 text-center"><div className="font-display text-[13px] leading-none text-brown tabular-nums">{libraryStats.total}</div><div className="mt-1 text-[9px] text-brown-light/42">历史总账</div></div>
          <div className="py-1.5 text-center"><div className="font-display text-[13px] leading-none text-[#7f90b0] tabular-nums">{libraryStats.ombreOrigin}</div><div className="mt-1 text-[9px] text-brown-light/42">Ombre旧资料</div></div>
          <div className="py-1.5 text-center"><div className="font-display text-[13px] leading-none text-brown-light/60 tabular-nums">{libraryStats.resting}</div><div className="mt-1 text-[9px] text-brown-light/42">沉睡与旧版</div></div>
        </div>
        <div className="relative border-t border-cream-dark/10 dark:border-accent/7 px-4 py-2 text-[9px] leading-relaxed text-brown-light/42">
          上面的数字是资料库索引；即使超过 5,000 条，也不会整包送进模型。手机只分页显示原件，每轮动态召回在普通聊天最多 6 条、明确追忆最多 9 条；另外最多 12 条高重要度稳定核心会独立随身，仍不是整库灌入。容量治理看全库 {memoryCapacityTarget.toLocaleString()} 条目标，不因单个角色过 5,000 条就硬删。{libraryStats.resting} 条冷原件留在 Supabase，可追溯但不常驻手机或这台服务器。
          {libraryStats.activeCreated7d != null && <> 近7天新增在用 {libraryStats.activeCreated7d} 条，30天以上低星候选 {libraryStats.oldLowActive30d || 0} 条。</>}
        </div>
        {selectedAi === 'all' && sortedRoleStats.length > 0 && <div className="relative border-t border-cream-dark/10 dark:border-accent/7 px-4 py-2.5 space-y-2">
          <div className="flex items-center gap-2 text-[9.5px] text-brown-light/48">
            <Users size={11} className="text-lavender" />各角色在用水位
            <span className="ml-auto text-[8.5px] text-brown-light/34" title="在用数来自 V2；增长字段按旧表兼容口径统计">V2活跃 · 旧表增长 · 只读核对 · 不自动收纳</span>
          </div>
          <div className="space-y-1.5">
            {sortedRoleStats.map((role) => <div key={role.aiId} className="flex items-center gap-2 text-[9.5px]" title={`${role.name}：当前在用 ${role.active} 条，近7天新增 ${role.created7d} 条`}>
              <span className="min-w-0 flex-1 truncate text-brown-light/58">{role.name}</span>
              <span className="font-display tabular-nums text-brown">{role.active.toLocaleString()} 条</span>
              <span className="tabular-nums text-brown-light/42" title="近7天新增按旧表兼容口径统计">+{role.created7d}/7天</span>
              {role.oldLowActive30d > 0 && <span className="tabular-nums text-brown-light/38" title="30天以上低重要度候选按旧表兼容口径统计">低星 {role.oldLowActive30d}</span>}
              {role.active >= 5000 && <span className="shrink-0 rounded-full bg-[#b98d42]/12 px-1.5 py-0.5 text-[9px] text-[#9d783b]">观察线</span>}
            </div>)}
          </div>
          {hasRoleOverFiveThousand && <p className="text-[9px] leading-relaxed text-[#9d783b]/80">“观察线”只是提醒这个角色看增长和重复率，不是删除线；原件、连续记忆和召回规则都不变。</p>}
        </div>}
        <div className="relative grid grid-cols-5 border-t border-cream-dark/10 dark:border-accent/7">
          <button onClick={() => useAppStore.getState().setPage('timeline')} className="py-2 flex items-center justify-center gap-1 text-[9.5px] text-brown-light/50 hover:text-accent"><Clock size={10} />时间线</button>
          <button onClick={() => useAppStore.getState().setPage('memory-starmap')} className="py-2 flex items-center justify-center gap-1 text-[9.5px] text-brown-light/50 hover:text-lavender"><Orbit size={10} />记忆星图</button>
          <button onClick={() => useAppStore.getState().setPage('monthly-capsule')} className="py-2 flex items-center justify-center gap-1 text-[9.5px] text-brown-light/50 hover:text-rose-warm"><Gift size={10} />月度回忆</button>
          <button onClick={goCapabilityFootprint} className="py-2 flex items-center justify-center gap-1 text-[9.5px] text-brown-light/50 hover:text-accent"><Footprints size={10} />能力足迹</button>
          <button onClick={() => setShowOverview((v) => !v)} className="py-2 flex items-center justify-center gap-1 text-[9.5px] text-brown-light/50 hover:text-accent"><Layers size={10} />整理细节<ChevronDown size={9} className={`transition ${showOverview ? 'rotate-180' : ''}`} /></button>
        </div>
        {showOverview && <div className="relative px-4 pb-4 space-y-3 border-t border-cream-dark/10 dark:border-accent/7 animate-fade-in">
          <div className="pt-3 flex items-center gap-2">
            <button onClick={() => void scanExactDuplicates()} className="flex items-center gap-1 text-[9.5px] text-brown-light/45 hover:text-rose-warm"><Search size={11} />检查逐字重复</button>
            <div className="ml-auto flex items-center gap-1 text-[9.5px] text-brown-light/45">让TA记下一条<GenerateOnceButton moduleKey="memory" aiId={selectedAi !== 'all' ? selectedAi : currentAiId} onDone={refresh} title="让TA记下一条" /></div>
          </div>
          {pipeline && <div className="text-[9.5px] leading-relaxed text-brown-light/42">
            夜班：折纸{pipeAgo(pipeline.fold)} · 演变{pipeAgo(pipeline.evolve)} · 关系{pipeAgo(pipeline.relations)} · 巩固{pipeAgo(pipeline.lifecycle)}
            {[pipeline.fold?.lastError, pipeline.evolve?.lastError, pipeline.relations?.lastError, pipeline.lifecycle?.lastError].find(Boolean) && <span className="text-rose-warm/75"> · 有一项需要检查</span>}
          </div>}
          {pipeline?.lifecycle?.steps && <div className="text-[9.5px] leading-relaxed text-brown-light/45">
            巩固分步：证据{pipeAgo(pipeline.lifecycle.steps.evidence)} · 关系图{pipeAgo(pipeline.lifecycle.steps.graph)} · 生命周期{pipeAgo(pipeline.lifecycle.steps.lifecycle)} · 接力卡{pipeAgo(pipeline.lifecycle.steps.continuity)}
          </div>}
          {pipeline?.invariants?.counts && <div className="rounded-xl bg-cream-dark/14 dark:bg-white/[.025] px-3 py-2 text-[9.5px] leading-relaxed text-brown-light/48">
            记忆水位：活跃 {Number(pipeline.invariants.counts.activeTotal || 0).toLocaleString()} / 总账 {Number(pipeline.invariants.counts.legacyTotal || 0).toLocaleString()}
            {' · '}V2镜像 {Number(pipeline.invariants.counts.v2Mirrored || 0).toLocaleString()} / 原生 {Number(pipeline.invariants.counts.v2Native || 0).toLocaleString()}
            {' · '}近7日新增 {Number(pipeline.invariants.counts.created7d || 0).toLocaleString()}
            {' · '}折叠摘要 {Number(pipeline.invariants.counts.foldSummaries7d || 0).toLocaleString()}（覆盖原件 {Number(pipeline.invariants.counts.foldedSourcesCovered7d || 0).toLocaleString()}）
            {' · '}30天以上低重要度待整理 {Number(pipeline.invariants.counts.oldLowActive30d || 0).toLocaleString()}
            {pipeline.invariants.growth?.sampleDays >= 2
              ? <> · {pipeline.invariants.growth.spanDays}天实测：总账{Number(pipeline.invariants.growth.totalDelta) >= 0 ? '+' : ''}{Number(pipeline.invariants.growth.totalDelta).toLocaleString()}，活跃{Number(pipeline.invariants.growth.activeDelta) >= 0 ? '+' : ''}{Number(pipeline.invariants.growth.activeDelta).toLocaleString()}</>
              : <> · 增长趋势从本次开始留每日样本，至少两天后给实测速率</>}
          </div>}
          {pipeline?.ombreFreshness && <div className="text-[9.5px] leading-relaxed text-brown-light/45">
            Ombre保鲜同步：待推 {Number(pipeline.ombreFreshness.pendingRows || 0)} 条 · 最近推入 {Number(pipeline.ombreFreshness.lastPushed || 0)} · 重复跳过 {Number(pipeline.ombreFreshness.lastSkippedDup || 0)} · 连续失败 {Number(pipeline.ombreFreshness.consecutiveFailures || 0)}
            <span className="text-brown-light/35">（这是Supabase→Ombre同步队列，不是折叠积压）</span>
          </div>}
          {(writeOutbox.rows > 0 || eventOutbox.rows > 0 || writeOutbox.overflowRows > 0 || eventOutbox.overflowRows > 0
            || pipeline?.writeOutbox?.metadataUnknown || Number(pipeline?.writeOutbox?.corruptOperations || 0) > 0
            || writeOutbox.poisonRows > 0 || eventOutbox.poisonRows > 0
            || Number(pipeline?.writeOutbox?.poisonRows || 0) > 0 || Number(pipeline?.eventOutbox?.poisonRows || 0) > 0
            || Number(pipeline?.writeOutbox?.rows || 0) > 0 || Number(pipeline?.eventOutbox?.rows || 0) > 0
            || Number(pipeline?.writeOutbox?.overflowRows || 0) > 0 || Number(pipeline?.eventOutbox?.overflowRows || 0) > 0) && <div className="rounded-xl border border-rose-warm/20 bg-rose-warm/5 px-3 py-2 text-[9.5px] leading-relaxed text-brown-light/52">
            记忆补写：本机待补 {writeOutbox.rows} 条
            {pipeline?.writeOutbox?.metadataUnknown && <span className="text-rose-warm/80"> · 服务器补写统计有未知项，原记录已保留</span>}
            {Number(pipeline?.writeOutbox?.corruptOperations || 0) > 0 && <span className="text-rose-warm/80"> · {Number(pipeline.writeOutbox.corruptOperations)} 份服务器补写原件暂不可读，已保留</span>}
            {Number(pipeline?.writeOutbox?.rows || 0) > 0 && <> · 服务器待补 {Number(pipeline.writeOutbox.rows)} 条</>}
            {(eventOutbox.rows > 0 || Number(pipeline?.eventOutbox?.rows || 0) > 0) && <> · 共同时间线待补 {eventOutbox.rows + Number(pipeline?.eventOutbox?.rows || 0)} 条</>}
            {(writeOutbox.overflowRows > 0 || eventOutbox.overflowRows > 0
              || Number(pipeline?.writeOutbox?.overflowRows || 0) > 0 || Number(pipeline?.eventOutbox?.overflowRows || 0) > 0)
              && <span className="text-rose-warm/80"> · 曾有 {writeOutbox.overflowRows + eventOutbox.overflowRows
                + Number(pipeline?.writeOutbox?.overflowRows || 0) + Number(pipeline?.eventOutbox?.overflowRows || 0)} 条超出保护上限，请检查连接</span>}
            {(writeOutbox.poisonRows > 0 || eventOutbox.poisonRows > 0
              || Number(pipeline?.writeOutbox?.poisonRows || 0) > 0 || Number(pipeline?.eventOutbox?.poisonRows || 0) > 0)
              && <span className="text-rose-warm/80"> · {writeOutbox.poisonRows + eventOutbox.poisonRows
                + Number(pipeline?.writeOutbox?.poisonRows || 0) + Number(pipeline?.eventOutbox?.poisonRows || 0)} 条数据异常已隔离（不再堵其他补写，原文随备份保留）</span>}
            {(writeOutbox.rows > 0 || eventOutbox.rows > 0) && <button onClick={() => {
              void retryMemoryWriteOutbox().then(setWriteOutbox);
              void retryMemoryEventOutbox().then(setEventOutbox);
            }} disabled={writeOutbox.draining || eventOutbox.draining}
              className="ml-2 text-accent-dim dark:text-accent underline underline-offset-2 disabled:opacity-40">
              {writeOutbox.draining || eventOutbox.draining ? '正在补写' : '现在重试'}
            </button>}
          </div>}
          <ModuleSummary bare hideViz aiId={selectedAi === 'all' ? currentAiId : selectedAi} module="memory" moduleName="记忆"
            generatePrompt={`[指令-生成摘要]只读当前角色 ai_id='${selectedAi === 'all' ? currentAiId : selectedAi}' 的 companion_memory 未归档记录。用自然大白话概括最近经历、稳定偏好、关系变化和没做完的约定，不要把折叠/核心折叠/老化沉淀当真实新事件，不要逐条复述。UPSERT到module_summaries同角色module='memory'。`} />
          <div className="border-t border-cream-dark/10 dark:border-accent/7">
            <button onClick={() => setShowInternal(!showInternal)} className="w-full pt-3 flex items-center gap-2 text-[10px] text-brown-light/48">
              <Layers size={11} />整理记录与旧分类<span className="ml-auto">{processingStats.reduce((n, s) => n + s.count, 0)}条</span><ChevronDown size={11} className={`transition ${showInternal ? 'rotate-180' : ''}`} />
            </button>
            {showInternal && <div className="pt-2.5">
              <div className="pb-2"><Expl label="查看整理账说明" text="这是后台整理账，不会冒充真实经历。点分类只会收纳，不会删除原件。" /></div>
              <div className="flex flex-wrap gap-x-3 gap-y-2">{stats.slice(0, 24).map((s) => <button key={s.category} onClick={() => setDelCat(s)} className="text-[9.5px] text-brown-light/52 underline decoration-brown-light/12 underline-offset-4">{s.category} · {s.count}</button>)}</div>
            </div>}
          </div>
        </div>}
      </section>
      <RolePickerModal open={showRolePick} onClose={() => setShowRolePick(false)} title="看谁的记忆"
        options={[...roles.map((r) => ({ id: r.id, name: r.name })), { id: 'all', name: '全部角色（管理）' }]}
        value={selectedAi} onSelect={(id) => { setSelectedAi(id); setTab('all'); setVisibleLimit(48); setShowRolePick(false); setExpandedIds(new Set()); }} />

      <section className="space-glass rounded-[26px] border border-cream-dark/22 dark:border-accent/10 bg-white/38 dark:bg-[#1c1a17]/34 overflow-hidden">
        <div className="grid grid-cols-4 border-b border-cream-dark/14 dark:border-accent/8">
          {(Object.entries(TAB_META) as [Exclude<MemoryTab, 'ombre'>, typeof TAB_META.all][]).map(([id, m]) => {
            const active = tab === id;
            return <button key={id} onClick={() => selectTab(id)} className={`relative min-w-0 px-1 py-2.5 text-center transition border-r border-b border-cream-dark/8 dark:border-accent/6 last:border-r-0 ${active ? 'bg-accent/8 text-accent-dim dark:text-accent' : 'text-brown-light/52 hover:bg-cream-dark/12'}`}>
              <span className={`block text-[10px] leading-tight truncate ${active ? 'font-medium' : ''}`}>{m.label}</span>
              <span className="block mt-1 font-display text-[11px] leading-none tabular-nums opacity-55">{tabCounts[id] ?? 0}</span>
              {active && <span className="absolute bottom-0 left-[24%] right-[24%] h-[2px] rounded-full bg-accent/65" />}
            </button>;
          })}
          <button onClick={() => selectTab('ombre')} className={`relative min-w-0 px-1 py-2.5 text-center transition border-b border-cream-dark/8 dark:border-accent/6 ${tab === 'ombre' ? 'bg-[#8fa0c0]/10 text-[#7183a5]' : 'text-brown-light/52 hover:bg-cream-dark/12'}`}>
            <span className={`block text-[10px] leading-tight truncate ${tab === 'ombre' ? 'font-medium' : ''}`}>Ombre旧记忆</span>
            <span className="block mt-1 font-display text-[11px] leading-none tabular-nums opacity-55">{ombreCount}</span>
            {tab === 'ombre' && <span className="absolute bottom-0 left-[24%] right-[24%] h-[2px] rounded-full bg-[#8fa0c0]/70" />}
          </button>
        </div>
        <div className="flex items-center gap-2.5 border-t border-cream-dark/14 dark:border-accent/8 px-4 py-3">
          <SearchField value={query} onChange={(e) => { setQuery(e.target.value); setVisibleLimit(48); }} placeholder="在这一栏的全部原件里搜索…" onClear={() => { setQuery(''); setVisibleLimit(48); }} clearLabel="清除" className="flex-1" />
          <button onClick={() => setSemanticOn((v) => { const next = !v; try { localStorage.setItem('xy-memcenter-semantic-v1', next ? '1' : '0'); } catch { /* 存不进也不影响本次搜索 */ } return next; })}
            title="除了字面匹配，再按意思相近找一遍（换个说法也能搜到）。走服务器的免费嵌入线，不花任何订阅额度；连不上时自动只按字面显示。"
            className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] border transition ${semanticOn ? 'border-lavender/45 bg-lavender/12 text-[#8a7bb0] dark:text-lavender' : 'border-cream-dark/30 dark:border-accent/14 text-brown-light/40'}`}>按意思找</button>
        </div>
        {semanticActive && semFail && !loading && <div className="px-4 pb-2 -mt-1 text-[9.5px] text-brown-light/45">按意思找这会儿没连上，先按字面结果显示。</div>}
        <div className="px-4 py-3 border-t border-cream-dark/10 dark:border-accent/7">
          {tab === 'all' && <Expl label="查看完整历史如何用于聊天" text="完整历史按需展开；聊天只拿当下相关的少量记忆，不会读取整本总账。" />}
          {tab === 'ombre' && <Expl label="查看 Ombre 旧资料说明" text="两代Ombre旧资料合在这里查看，原样保留，不冒充刚发生的新经历。" />}
          {tab === 'important' && <Expl label="查看重要记忆排序原理" text="结合当前有效性、四芒星、留存和真正想起过的次数动态排序。" />}
          {tab === 'growing' && <Expl label="查看成长中记忆说明" text="这些记忆还在等待重复、时间、证据或一次真正的回想。" />}
          {tab === 'deep' && <Expl label="查看深层认识说明" text="由相处自动沉淀，不是手动收藏夹；融合认识仍保留每条原件与来源。" />}
          {tab === 'archive' && <Expl label="查看沉睡与旧版说明" text="沉睡与旧版平时不主动冒出，但原件仍可追溯、恢复或被相关线索唤醒。" />}
        </div>

      {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
      {loading ? <div className="border-t border-cream-dark/10 dark:border-accent/7 text-center py-12 text-[12px] text-brown-light/35 font-serif">正在从本机记忆账里整理这一页…</div> : items.length === 0 ? <div className="border-t border-cream-dark/10 dark:border-accent/7"><EmptyState en="Nothing Here" zh="这一栏还没有内容" /></div> :
        <div className="border-t border-cream-dark/10 dark:border-accent/7 divide-y divide-cream-dark/12 dark:divide-accent/8">
          {itemGroups.map((group) => {
            const groupOpen = openGroups.has(group.key);
            return <div key={group.key} className="overflow-hidden">
              <button onClick={() => setOpenGroups((prev) => { const next = new Set(prev); if (next.has(group.key)) next.delete(group.key); else next.add(group.key); return next; })} className="w-full px-4 py-3.5 flex items-center gap-2 text-left hover:bg-white/22 dark:hover:bg-accent/4">
                <span className="w-1 h-1 rounded-full bg-accent/45 shrink-0" /><span className="font-serif text-[12px] text-brown">{group.label}</span><span className="ml-auto text-[9.5px] text-brown-light/38">这一页 {group.items.length} 条</span><ChevronDown size={13} className={`text-brown-light/30 transition ${groupOpen ? 'rotate-180' : ''}`} />
              </button>
              {groupOpen && <div className="border-t border-cream-dark/12 dark:border-accent/8 divide-y divide-cream-dark/12 dark:divide-accent/8 animate-fade-in">
                {group.items.map((m) => {
                  const open = expandedIds.has(m.id);
                  return <article key={m.id}>
                    <button onClick={() => toggleMemory(m.id)} className="w-full px-3.5 py-3 text-left">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[9.5px] text-accent-dim dark:text-accent shrink-0">{m.cognitive_type ? COGNITIVE_TYPE_LABEL[m.cognitive_type] : MEMORY_KIND_LABEL[m.kind] || '记忆'}</span>
                        {semSims[m.id] != null && <span className="text-[8.5px] text-[#8a7bb0] dark:text-lavender shrink-0" title="按意思找到的（正文不含搜索词，但意思相近）">≈{Math.round(semSims[m.id] * 100)}%相近</span>}
                        {m.importance > 0 && <span className="inline-flex gap-[1px] shrink-0" title={`当时的重要程度：${m.importance}`}>{Array.from({ length: Math.min(10, Math.max(0, Math.round(m.importance))) }).map((_, i) => <FallMark key={i} className="w-3 h-3 opacity-80" color="#c8a470" />)}</span>}
                        <span className="ml-auto text-[8.5px] font-mono text-brown-light/28 shrink-0">{fmtDate(m.event_at)}</span><ChevronDown size={11} className={`text-brown-light/28 shrink-0 transition ${open ? 'rotate-180' : ''}`} />
                      </div>
                      <p className="mt-1.5 font-serif text-[12.5px] text-brown/82 dark:text-brown-light/78 leading-[1.65] line-clamp-2">{m.content}</p>
                    </button>
                    {open && <div className="px-3.5 pb-3 animate-fade-in">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[9px] text-brown-light/36 mb-2">
                        {m.consolidation_stage && <span className={m.consolidation_stage === 'deep' || m.consolidation_stage === 'schema' ? 'text-[#b98d42]' : ''}>{CONSOLIDATION_STAGE_LABEL[m.consolidation_stage]}</span>}
                        {m.derived_kind === 'folded' && <span>整理摘要</span>}{m.derived_kind === 'imported' && <span>旧资料</span>}{m.status === 'superseded' && <span>已有新版本</span>}
                        {m.evidence_count ? <span>{m.evidence_count}份证据</span> : null}{m.activation_count ? <span>想起{m.activation_count}次</span> : null}{m.rehearsal_count && m.rehearsal_count > 1 ? <span>复现{m.rehearsal_count}次</span> : null}
                      </div>
                      <p className="font-serif text-[13px] text-brown/90 dark:text-brown-light/85 leading-[1.85] whitespace-pre-wrap">{m.content}</p>
                      <div className="flex items-center gap-3 mt-2.5 text-[9.5px] text-brown-light/42">
                        {(m.source_ref || !m.id.startsWith('legacy-')) && <button onClick={() => void showSources(m)} className="flex items-center gap-1 hover:text-accent"><Link2 size={10} />来源</button>}
                        {m.status === 'active' && <button onClick={() => void showSimilar(m)} title="用这条记忆已存的向量就近比对，不花订阅额度" className="flex items-center gap-1 hover:text-accent"><Sparkles size={10} />找相似</button>}
                        {m.status === 'active' && !m.id.startsWith('legacy-') && <button onClick={() => { setRevisionItem(m); setRevisionText(m.content); }} className="flex items-center gap-1 hover:text-accent"><Pencil size={10} />修正</button>}
                        <button onClick={() => void moveStatus(m, m.status === 'active' ? 'archived' : 'active')} className="ml-auto flex items-center gap-1 hover:text-accent">{m.status === 'active' ? <><Archive size={10} />收纳</> : <><RotateCcw size={10} />恢复</>}</button>
                      </div>
                      {m.lifecycle_reason && <p className="mt-1.5 text-[9.5px] leading-relaxed text-brown-light/34">{m.lifecycle_reason}</p>}
                    </div>}
                  </article>;
                })}
              </div>}
            </div>;
          })}
          {hasMore && <button onClick={() => setVisibleLimit((n) => Math.min(5000, n + 80))} className="w-full py-3.5 text-[10.5px] text-accent-dim dark:text-accent/75 hover:bg-accent/5">
            再展开 80 条{!query && tabCounts[tab] ? ` · 本栏共 ${tabCounts[tab]} 条` : ''}
          </button>}
        </div>}
      </section>

      {delCat && <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setDelCat(null)}><div className="absolute inset-0" /><div className="relative w-full max-w-xs m-5 modal-sheet rounded-2xl p-5 space-y-3 text-center border modal-line" onClick={(e) => e.stopPropagation()}>
        <OverlayCloseButton onClose={() => setDelCat(null)} label="关闭分类收纳确认" />
        <div className="text-[13px] text-brown">收纳整个「{delCat.category}」分类？</div><div className="text-[11px] text-brown-light/50">共{delCat.count}条。原件保留在收纳箱，可以恢复。</div><div className="flex gap-2"><button onClick={() => setDelCat(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-[12px]">取消</button><button onClick={() => void archiveCategory(delCat)} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-[12px]">收纳</button></div>
      </div></div>}

      {sourceItem && <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setSourceItem(null)}><div className="absolute inset-0" /><div className="relative w-full max-w-md max-h-[75vh] overflow-y-auto m-5 modal-sheet rounded-2xl p-5 space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
        <OverlayCloseButton onClose={() => setSourceItem(null)} label="关闭记忆来源" />
        <div className="flex items-center gap-2 text-[13px] text-brown"><Link2 size={14} className="text-accent" />这条记忆从哪里来</div>
        <p className="font-serif text-[12px] text-brown-light/65 leading-relaxed">{sourceItem.content}</p>
        {sourceLoading ? <div className="text-[11px] text-brown-light/40 py-4">正在找原来的记录…</div> : sourceRows.length ? <div className="space-y-2">{sourceRows.map((r, i) => <div key={i} className="rounded-xl bg-cream-dark/18 p-3">
          <div className="text-[9px] text-brown-light/35 mb-1">{r.source_kind || '来源'} · {r.source_msg_id || r.source_ref || '原记录'}</div>
          <p className="font-serif text-[11.5px] text-brown/80 leading-relaxed">{r.message?.content || r.excerpt || (r.source_msg_id ? '这条原消息不在本机，仍保留了消息编号，可从聊天备份继续追溯。' : '旧记忆只记录到这一批对话，之后的新记忆会精确连接到每条原消息。')}</p>
        </div>)}</div> : <p className="text-[11px] text-brown-light/45">这是一条旧记忆，当时还没有保存精确来源；原件没有被修改。</p>}
        <button onClick={() => setSourceItem(null)} className="w-full py-2 rounded-xl bg-cream-dark/25 text-[12px] text-brown">关闭</button>
      </div></div>}

      {simItem && <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setSimItem(null)}><div className="absolute inset-0" /><div className="relative w-full max-w-md max-h-[75vh] overflow-y-auto m-5 modal-sheet rounded-2xl p-5 space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
        <OverlayCloseButton onClose={() => setSimItem(null)} label="关闭相似记忆" />
        <div className="flex items-center gap-2 text-[13px] text-brown"><Sparkles size={14} className="text-accent" />意思相近的记忆</div>
        <Expl label="查看找相似的原理" text="直接拿这条记忆已经存好的向量，在同一位的记忆库里就近比对；不重新嵌入、不花订阅额度。相似度特别高的会标出来，可能是同一件事记了两遍，可以酌情收纳其中一条。" />
        <p className="font-serif text-[12px] text-brown-light/65 leading-relaxed line-clamp-3">{simItem.content}</p>
        {simLoading ? <div className="text-[11px] text-brown-light/40 py-4">正在按意思就近比对…</div>
          : simRows === null ? <p className="text-[11px] text-brown-light/45 py-2">向量线这会儿没连上，稍后再试就好；不影响其他功能。</p>
          : simRows.length === 0 ? <p className="text-[11px] text-brown-light/45 py-2">没有找到意思相近的其他记忆——这条在记忆库里是独一份。</p>
          : <div className="space-y-2">{simRows.map((r) => <div key={r.id} className="rounded-xl bg-cream-dark/18 p-3">
            <div className="flex items-center gap-1.5 text-[9px] text-brown-light/38 mb-1">
              <span className="text-[#8a7bb0] dark:text-lavender">≈{Math.round(r.similarity * 100)}%相近</span>
              {r.similarity >= SIMILAR_DUP_FLOOR && <span className="px-1 py-[1px] rounded bg-[#b98d42]/12 text-[#b98d42]" title="意思几乎一样，可能是同一件事记了两遍">疑似同一件事</span>}
              <span className="ml-auto font-mono text-brown-light/30">{fmtDate(r.created_at)}</span>
            </div>
            <p className="font-serif text-[11.5px] text-brown/80 leading-relaxed">{r.content}</p>
          </div>)}</div>}
        <button onClick={() => setSimItem(null)} className="w-full py-2 rounded-xl bg-cream-dark/25 text-[12px] text-brown">关闭</button>
      </div></div>}

      {revisionItem && <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => { if (!revisionSaving) setRevisionItem(null); }}><div className="absolute inset-0" /><div className="relative w-full max-w-md m-5 modal-sheet rounded-2xl p-5 space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
        <OverlayCloseButton onClose={() => setRevisionItem(null)} disabled={revisionSaving} label="关闭记忆修正" />
        <div className="flex items-center gap-2 text-[13px] text-brown"><Pencil size={14} className="text-accent" />修正这条记忆</div>
        <Expl label="查看修正后原文如何保留" text="不会覆盖原文。保存后，新版开始生效，旧版会保留在收纳箱并标成“已有新版本”。" />
        <textarea value={revisionText} onChange={(e) => setRevisionText(e.target.value)} rows={7} maxLength={5000} className="w-full rounded-xl bg-cream-dark/18 border border-brown-light/15 p-3 font-serif text-[12.5px] leading-relaxed text-brown focus:outline-none focus:border-accent/35 resize-y" />
        <div className="flex gap-2"><button disabled={revisionSaving} onClick={() => setRevisionItem(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-[12px] disabled:opacity-50">取消</button><button disabled={revisionSaving || revisionText.trim().length < 2} onClick={() => void saveRevision()} className="flex-1 py-2 rounded-xl bg-accent text-white text-[12px] disabled:opacity-50">{revisionSaving ? '正在保存…' : '保存新版'}</button></div>
      </div></div>}
    </div>
  );
}
