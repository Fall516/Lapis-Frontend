import { useEffect, useState } from 'react';
import { bjDayIndex, BJ_OFFSET_MS, bjShift } from '../utils/bjTime.ts';
import { History } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { claimDailyRefresh, getCache, releaseDailyRefresh, setCache } from '../utils/dataCache';
import { SectionLabel } from './SectionLabel';

// 一四九〇批·那年今日：从记忆库捞出「一个月/三个月/半年/一年前的今天」写下的记忆，
// 在时间线顶部轻轻递回来——时光胶囊是写给未来的信，这里是过去寄回来的信，一页凑成一对。
// 纪律：纯只读 Supabase 查询 + 当天缓存（claimDailyRefresh，与本页时间线同一套秒开/日刷节奏），
// 零token零prompt改动零服务端改动；蒸馏产物直接上台面，内部工作类别（折叠/老化/Ombre管理线）不露脸；
// 无命中整节隐藏不占位（新用户第一个月看不到这节，属于设计内）。
const INTERVALS: { label: string; months: number }[] = [
  { label: '一年前的今天', months: 12 },
  { label: '半年前的今天', months: 6 },
  { label: '三个月前的今天', months: 3 },
  { label: '一个月前的今天', months: 1 },
];
const HIDDEN_CATS = new Set(['折叠摘要', '核心折叠', '老化沉淀', '归拢']);

interface Hit { label: string; text: string; date: string }

function pickPresentable(rows: any[]): any | undefined {
  return (rows || []).find((r: any) => {
    const c = String(r.category || '');
    return !HIDDEN_CATS.has(c) && !c.startsWith('st_') && !c.startsWith('Ombre·') && !c.startsWith('ombre_')
      && String(r.content || '').trim().length >= 6;
  });
}

export function OnThisDay({ aiFilter }: { aiFilter: string }) {
  const cacheKey = `on-this-day-v1:${aiFilter || 'all'}`;
  const [hits, setHits] = useState<Hit[]>(() => getCache<Hit[]>(cacheKey) ?? []);

  useEffect(() => {
    const cached = getCache<Hit[]>(cacheKey);
    setHits(cached ?? []);
    if (!claimDailyRefresh(cacheKey)) return;
    (async () => {
      const found: { hit: Hit | null; err: boolean }[] = await Promise.all(INTERVALS.map(async ({ label, months }) => {
        // 目标日 ±1 天的模糊窗：蒸馏写回常滞后半天到两天，钉死当日会漏掉大半；正文里亮具体日期不装准。
        const bd = new Date(bjDayIndex() * 86400000); bd.setUTCMonth(bd.getUTCMonth() - months); // N个月前的北京日历日(UTC午夜承载)
        const fromIdx = Math.floor(bd.getTime() / 86400000) - 1;
        const from = new Date(fromIdx * 86400000 - BJ_OFFSET_MS);
        const to = new Date((fromIdx + 3) * 86400000 - BJ_OFFSET_MS - 1);
        try {
          // 二二一〇批·挤出病修复：折叠摘要天生高 importance，limit 前不排除的话台面记忆永远挤不进前几名
          // （实测 90 天用户唯一有效窗口查回 6 行全是「核心折叠」→滤后恒空=功能出厂即死）。
          // 四个折叠类在查询里就排掉，让 limit 数的是台面行；st_/Ombre 前缀族仍靠下面的客户端滤网兜底。
          let q: any = supabase.from('companion_memory').select('content,category,importance,created_at')
            .eq('archived', false)
            .not('category', 'in', '("折叠摘要","核心折叠","老化沉淀","归拢")')
            .gte('created_at', from.toISOString()).lte('created_at', to.toISOString())
            .order('importance', { ascending: false }).limit(24);
          if (aiFilter) q = q.eq('ai_id', aiFilter);
          const { data, error } = await q;
          if (error) throw error;
          const pick = pickPresentable(data || []);
          if (!pick) return { hit: null, err: false };
          const d = bjShift(Date.parse(pick.created_at));
          return { hit: { label, text: String(pick.content).replace(/\s+/g, ' ').slice(0, 120), date: `${d.getUTCMonth() + 1}.${String(d.getUTCDate()).padStart(2, '0')}` }, err: false };
        } catch { return { hit: null, err: true }; /* 单窗失败不阻断其他窗 */ }
      }));
      const fresh = found.map((f) => f.hit).filter(Boolean) as Hit[];
      const hadError = found.some((f) => f.err);
      // 二二一〇批·失败不装无事：查询报错时不把空当成"今天的答案"——名额退回，下次进页自动重试；
      // 报错且一无所获时保留屏上已有内容（可能是缓存的昨日命中），别闪没。
      if (fresh.length || !hadError) setHits(fresh);
      if (hadError) { releaseDailyRefresh(cacheKey); if (fresh.length) setCache(cacheKey, fresh); }
      else setCache(cacheKey, fresh);
    })();
  }, [cacheKey, aiFilter]);

  if (!hits.length) return null;
  return (
    <div>
      <SectionLabel count={hits.length} className="mb-3">那年今日</SectionLabel>
      <div className="page-card space-y-3.5" style={{ borderRadius: '1.5rem 0.75rem 1.5rem 0.75rem' }}>
        {hits.map((h) => (
          <div key={h.label} className="flex gap-2.5">
            <History size={13} className="text-accent/45 shrink-0 mt-[3px]" strokeWidth={1.7} />
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-[10px] tracking-wide text-accent/70">{h.label}</span>
                <span className="text-[9px] font-mono text-brown-light/30">{h.date}</span>
              </div>
              <p className="font-serif text-[12.5px] text-brown/85 dark:text-brown-light/75 leading-[1.75] mt-0.5">{h.text}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
