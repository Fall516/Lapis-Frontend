// 一〇一六批·角色主动查记忆（第 2 批）：按协议修饰符去自己的记忆库找材料。
// 只读：关键词走既有召回（带 id），有序查询合并新旧库，读原话走本角色 v2 来源→时间线原文。
// 任何失败都返回 failed 让角色如实说，不抛到聊天管线。
import { supabase } from './supabase';
import { retrieveRelevantMemories } from './memoryService';
import { fetchMemorySources } from './memoryV2';
import { clipMemoryLookupText, memoryLookupWholeExcerpt, type MemoryLookupDirective, type MemoryLookupResult } from './memoryLookupProtocol';
import { memoryTemporalLabel } from '../../shared/memoryTime.mjs';

const ROW_LIMIT = 8;
const ORIGINAL_LIMIT = 6;
const ORIGINAL_CHARS = 260;

interface LookupRow { id?: unknown; content: string; created_at?: string; source_id?: string;
  event_at?: string; legacy_id?: number | null; source_ref?: string; derived_kind?: string }
function timeOf(value: unknown): string {
  const d = new Date(String(value || ''));
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const oneLine = (text: unknown) => String(text ?? '').replace(/\s+/g, ' ').trim();
// 每条记忆整条交付；总量由 formatMemoryLookupEnvText 按整行限 2400 字。
function memoryLine(row: LookupRow): string {
  return `- 记忆#${row.id ?? '?'}（${memoryTemporalLabel(row)}）：${oneLine(row.content)}`;
}

async function fetchByOrder(aiId: string, directive: MemoryLookupDirective, signal: AbortSignal): Promise<{ rows: LookupRow[]; partial: boolean }> {
  const ascending = directive.mode === 'earliest' || directive.mode === 'date';
  const read = async (v2: boolean, offset = 0): Promise<any[]> => {
    const timeKey = v2 ? 'event_at' : 'created_at';
    let q = supabase.from(v2 ? 'memory_items_v2' : 'companion_memory')
      .select(v2 ? 'id,legacy_id,content,event_at,created_at,source_ref,derived_kind' : 'id,content,created_at,source_id')
      .eq('ai_id', aiId).eq(v2 ? 'status' : 'archived', v2 ? 'active' : false);
    if (directive.keyword) q = q.ilike('content', `%${directive.keyword.replace(/[%_]/g, '')}%`);
    if (directive.mode === 'date' && directive.date) {
      // 保留原北京时间前后一天检索窗；event_at 是记忆记录时间，不推定内容里的事件发生日。
      const base = new Date(`${directive.date}T00:00:00+08:00`);
      q = q.gte(timeKey, new Date(base.getTime() - 86400000).toISOString())
        .lt(timeKey, new Date(base.getTime() + 2 * 86400000).toISOString());
    }
    q = q.order(timeKey, { ascending }).order('id', { ascending: true });
    const { data, error } = await (offset ? q.range(offset, offset + ROW_LIMIT - 1) : q.limit(ROW_LIMIT))
      .abortSignal(signal);
    if (error) throw error;
    return data || [];
  };
  const [modern, legacy] = await Promise.allSettled([read(true), read(false)]);
  if (modern.status === 'rejected' && legacy.status === 'rejected') throw modern.reason;
  let partial = modern.status === 'rejected' || legacy.status === 'rejected';
  const rows = new Map<string, LookupRow>();
  if (legacy.status === 'fulfilled') {
    let page = legacy.value;
    // 已映射旧行不能绕过canonical排序/状态复活；过滤后补页，保留原8条有效结果席位。
    // 最多读64个旧候选；预算/来源失败时显式partial，绝不把未查完误说成没有。
    for (let pageIndex = 0; pageIndex < 8; pageIndex++) {
      const mirrored = new Set<number>();
      if (modern.status === 'fulfilled' && page.length) {
        try {
          const { data, error } = await supabase.from('memory_items_v2').select('legacy_id')
            .eq('ai_id', aiId).in('legacy_id', page.map(row => row.id)).limit(ROW_LIMIT).abortSignal(signal);
          if (error) throw error;
          for (const row of data || []) if (row.legacy_id != null) mirrored.add(Number(row.legacy_id));
        } catch { partial = true; }
      }
      for (const row of page) if (!mirrored.has(Number(row.id))) rows.set(`legacy:${row.id}`, row);
      if (rows.size >= ROW_LIMIT || page.length < ROW_LIMIT || modern.status === 'rejected') break;
      if (pageIndex === 7) { partial = true; break; }
      try { page = await read(false, (pageIndex + 1) * ROW_LIMIT); }
      catch { partial = true; break; }
    }
  }
  if (modern.status === 'fulfilled') for (const row of modern.value) {
    const id = row.legacy_id ?? row.id;
    rows.set(row.legacy_id != null ? `legacy:${row.legacy_id}` : `v2:${row.id}`, {
      ...row, id, source_id: row.source_ref,
    });
  }
  return {
    rows: [...rows.values()].sort((a, b) => {
      const delta = (Date.parse(a.event_at || a.created_at || '') || 0) - (Date.parse(b.event_at || b.created_at || '') || 0);
      return (ascending ? delta : -delta) || String(a.id).localeCompare(String(b.id));
    }).slice(0, ROW_LIMIT),
    partial,
  };
}

async function fetchByKeyword(aiId: string, directive: MemoryLookupDirective, deadlineAt: number): Promise<LookupRow[]> {
  let rows: LookupRow[] = [];
  const formatted = await retrieveRelevantMemories(aiId, directive.keyword, new Set<string>(), {
    graphRecall: true,
    preserveWholeEntries: true,
    deadlineAt,
    onRows: (hits) => { rows = hits.map((h) => ({ id: h.id, content: h.content, created_at: h.created_at, source_id: h.source_id })); },
  });
  if (rows.length) return rows.slice(0, ROW_LIMIT);
  // 钩子未触发时退回已排版的文本（没有编号，读原话就不可用，但材料本身不丢）。
  return formatted.slice(0, ROW_LIMIT).map((content) => ({ content }));
}

async function fetchOriginals(aiId: string, directive: MemoryLookupDirective, signal: AbortSignal): Promise<string[]> {
  const idText = String(directive.sourceId || '').trim();
  let memoryId = '';
  if (/^\d+$/.test(idText)) {
    const { data, error } = await supabase.from('memory_items_v2').select('id').eq('ai_id', aiId).eq('legacy_id', Number(idText)).limit(1).abortSignal(signal);
    if (error) throw error;
    memoryId = String(data?.[0]?.id || '');
  } else if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(idText)) {
    const { data, error } = await supabase.from('memory_items_v2').select('id')
      .eq('ai_id', aiId).eq('id', idText).limit(1).abortSignal(signal);
    if (error) throw error;
    memoryId = String(data?.[0]?.id || '');
  }
  if (!memoryId) return [];
  const sources = await fetchMemorySources(memoryId);
  const refs = [...new Set(sources.map((s: any) => String(s.source_msg_id || s.source_ref || '')).filter(Boolean))].slice(0, 12);
  let events: any[] = [];
  if (refs.length) {
    const { data, error } = await supabase.from('memory_events').select('source_ref,event_at,actor_role,summary,payload')
      .eq('ai_id', aiId).in('source_ref', refs).order('event_at', { ascending: true }).limit(12).abortSignal(signal);
    if (error) throw error;
    events = data || [];
  }
  const speaker = (role: unknown) => role === 'user' ? 'ta说' : role === 'assistant' || role === 'ai' ? '你说' : '';
  const excerpt = (text: unknown) => memoryLookupWholeExcerpt(text, directive.keyword, ORIGINAL_CHARS);
  const lines = events
    .map((e) => ({ when: timeOf(e.event_at), who: speaker(e.actor_role), text: String(e?.payload?.original_text || e?.summary || '').trim() }))
    .filter((e) => e.text)
    .map((e) => `- 原话#${clipMemoryLookupText(e.when, 20)}${e.who ? ` ${e.who}` : ''}：${excerpt(e.text)}`)
    .slice(0, ORIGINAL_LIMIT);
  if (lines.length) return lines;
  return sources.filter((s: any) => s.excerpt).slice(0, ORIGINAL_LIMIT)
    .map((s: any) => `- 摘录（${timeOf(s.source_start_at || s.created_at)}）：${excerpt(s.excerpt)}`);
}

export async function runMemoryLookup(aiId: string, directive: MemoryLookupDirective, opts?: { timeoutMs?: number }): Promise<MemoryLookupResult> {
  const timeoutMs = Math.max(1500, Math.min(15000, opts?.timeoutMs ?? 8000));
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    if (directive.mode === 'source') {
      const lines = await fetchOriginals(aiId, directive, signal);
      return { lines, ids: [] };
    }
    const found = directive.mode === 'keyword'
      ? { rows: await fetchByKeyword(aiId, directive, Date.now() + timeoutMs), partial: false }
      : await fetchByOrder(aiId, directive, signal);
    return {
      lines: found.rows.map(memoryLine), ids: found.rows.map((r) => String(r.id ?? '')).filter(Boolean),
      ...(found.partial ? { partial: true, ...(!found.rows.length ? { failed: true } : {}) } : {}),
    };
  } catch {
    return { lines: [], ids: [], failed: true };
  }
}
