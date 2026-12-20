import { supabase } from './supabase';
import { bjDayKey, bjDayIndex } from './bjTime.ts';
import type { VizSpec, VizDatum } from '../components/VizChart';
import { MOOD_CONFIG, type MoodTag } from '../types';

// 各板块的"可视化统计图"数据：从数据库免 token 统计出来。返回给 VizChart 渲染。
// 参考用户仪表盘：记忆=分类环形、情绪=雷达、心情=热力、待办=进度环、钱=收支、其余=近14天折线/柱状。

const DAYS = 14;
// 记忆分类原始值 → 友好名
const CAT_LABEL: Record<string, string> = {
  companion_felt: '感受', companion_said: '对话', dialogue: '对话', '对话': '对话',
  companion_explore: '探索', companion_diary: '日记', companion_bottle: '漂流瓶',
  '折叠摘要': '摘要', summary: '摘要', fact: '事实', '主动': '主动',
  ombre_permanent: '长期', ombre_dynamic: '动态', ombre_feel: '感受',
};

// 每个分类一个稳定、互不相同的颜色（记忆中心环形/图例用），一个分类走到哪都是这个色。
// 用户不喜欢粉：粉只留给「感受」一个，其余用橙/绿/蓝/紫/金/青/琥珀/橄榄。
const CAT_COLOR: Record<string, string> = {
  '感受': '#d081a2', '对话': '#c77b4e', '长期': '#6fae74', '动态': '#5f9dcc',
  '探索': '#9a7bc0', '心愿': '#d4af37', '群聊': '#4fa89a', '主动': '#b8863f',
  '摘要': '#8aa356', '事实': '#7f9bb5', '日记': '#c98a5a', '漂流瓶': '#5fae9d',
};
const CAT_FALLBACK = ['#c77b4e', '#6fae74', '#d4af37', '#5f9dcc', '#9a7bc0', '#4fa89a', '#b8863f', '#8aa356'];
function catColorFor(label: string): string {
  if (CAT_COLOR[label]) return CAT_COLOR[label];
  let h = 0; for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  return CAT_FALLBACK[h % CAT_FALLBACK.length];
}

// 从一堆文字里提"高频词"做词云(内容挂钩)。过滤停用词；只留高频前 top 个；很少出现的(freq1)在数据充足时不进。
const STOP = new Set(['我们', '这个', '那个', '什么', '怎么', '就是', '可以', '没有', '一个', '自己', '因为', '所以', '但是', '还是', '这样', '时候', '觉得', '有点', '这些', '然后', '的话', '知道', '现在', '已经', '不是', '如果', '一下', '一点', '真的', '感觉', '东西', '事情']);
function contentWords(contents: string[], top = 10): VizDatum[] {
  const freq: Record<string, number> = {};
  for (const c of contents) {
    const segs = String(c || '').split(/[\s，。！？、,.!?；;：:~～\-—…（）()"'「」【】0-9a-zA-Z＃#@]+/).filter((x) => x.length >= 2 && x.length <= 5 && !STOP.has(x));
    for (const s of segs) freq[s] = (freq[s] || 0) + 1;
  }
  const all = Object.entries(freq).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const multi = all.filter((x) => x.value >= 2);
  return (multi.length >= 4 ? multi : all).slice(0, top);
}

type TopicSource = { id: string; label: string; detail: string; text: string; weight?: number };

/**
 * 把每个板块自己的真实原文挂回高频主题星球。星球大小=主题出现次数，
 * 飞种顺序=重要度/近期权重；最多保留20条，刚好对应四阵飞种。
 */
function topicPlanets(sources: TopicSource[], top = 12): VizDatum[] {
  const topics = contentWords(sources.map((source) => source.text), top);
  if (!topics.length) {
    return sources.slice(0, top).map((source, index) => ({
      id: `record-group:${source.id}`,
      label: source.label,
      value: source.weight ?? Math.max(1, sources.length - index),
      color: catColorFor(source.label),
      children: [{ id: source.id, label: source.label, value: source.weight ?? 1, detail: source.detail }],
    }));
  }
  return topics.map((topic) => {
    const matches = sources
      .filter((source) => source.text.includes(topic.label))
      .sort((left, right) => (right.weight ?? 0) - (left.weight ?? 0) || left.id.localeCompare(right.id))
      .slice(0, 20);
    return {
      ...topic,
      id: `topic:${topic.label}`,
      color: catColorFor(topic.label),
      children: matches.map((source) => ({
        id: source.id,
        label: source.label,
        value: source.weight ?? 1,
        detail: source.detail,
      })),
    };
  });
}
// 内容打标签(漫游探索的主题分类)。
function tagOf(content: string): string {
  // 生活/情感优先(含饮食日常)，修"吃饭被分到文化"的bug；再科技/文化/自然。
  const T: Record<string, string[]> = {
    生活: ['吃', '饭', '喝', '餐', '菜', '睡', '起床', '天气', '日常', '散步', '做饭', '咖啡', '奶茶', '旅行', '购物', '出门', '回家', '运动', '健康'],
    情感: ['喜欢', '想念', '难过', '开心', '孤独', '温柔', '爱', '陪伴', '思念', '心疼'],
    科技: ['AI', '技术', '编程', '代码', '算法', '科技', '软件', '数据', '模型', '芯片', '互联网'],
    文化: ['文学', '电影', '音乐', '艺术', '历史', '文化', '哲学', '诗', '绘画', '游戏', '展览'],
    自然: ['花', '树', '海', '山', '星', '月', '天空', '云', '雨', '雪'],
  };
  for (const [tag, kws] of Object.entries(T)) if (kws.some((k) => content.includes(k))) return tag;
  return '其他';
}

async function dailySeries(table: string, aiId: string, dateCol = 'created_at', catEq?: string, days = DAYS): Promise<{ s: number[]; total: number }> {
  const since = bjDayKey(Date.now() - days * 86400000);
  let q = supabase.from(table).select(dateCol).gte(dateCol, since).limit(5000);
  if (table !== 'app_usage') q = q.eq('ai_id', aiId);
  if (catEq) q = q.eq('category', catEq);
  const { data } = await q;
  const s = new Array(days).fill(0); const base = bjDayIndex() * 86400000; // 今天(北京日)的UTC午夜承载
  for (const r of (data || [])) { const d = new Date(String((r as any)[dateCol]).slice(0, 10)).getTime(); const i = days - 1 - Math.round((base - d) / 86400000); if (i >= 0 && i < days) s[i]++; }
  return { s, total: (data || []).length };
}

export async function fetchVizSpec(module: string, aiId: string, hex: string): Promise<VizSpec> {
  try {
    // 记忆中心：按分类 → 同心细圈环(orbits，同漫游页)：每类一条细圈，弧长=占比，圈尾四芒星，分类固定专属色。
    // 中心总数用 count exact 查，不受 1000 行上限影响。
    if (module === 'memory') {
      const kindName: Record<string, string> = { episode: '共同经历', fact: '事实', preference: '偏好', feeling: '感受', relationship: '关系变化', promise: '约定待续', reflection: '认识成长', anchor: '永久锚点' };
      const v2 = await supabase.from('memory_items_v2').select('kind', { count: 'exact' }).eq('ai_id', aiId).eq('status', 'active')
        .in('derived_kind', ['original', 'manual', 'distilled', 'evolved']).neq('source_kind', 'ombre').limit(1000);
      const counts: Record<string, number> = {};
      if (!v2.error) {
        for (const r of v2.data || []) { const k = kindName[(r as any).kind] || '共同经历'; counts[k] = (counts[k] || 0) + 1; }
      } else {
        // V2尚未部署的旧环境兜底；整理摘要、旧导入仍不再冒充用户看得懂的记忆分类。
        const old = await supabase.from('companion_memory').select('category').eq('ai_id', aiId).eq('archived', false).limit(1000);
        for (const r of old.data || []) {
          const cat = String((r as any).category || '');
          if (['折叠摘要', '核心折叠', '老化沉淀', '归拢'].includes(cat) || cat.startsWith('st_') || cat.startsWith('Ombre·')) continue;
          const k = CAT_LABEL[cat] || cat || '其他'; counts[k] = (counts[k] || 0) + 1;
        }
      }
      // 先把所有真实分类交给Fall星图；展示层会完整绘制并让图例独立滚动，不在任何一层砍掉分类。
      const items = Object.entries(counts).map(([label, value]) => ({ label, value, color: catColorFor(label) })).sort((a, b) => b.value - a.value);
      const usable = Object.values(counts).reduce((n, x) => n + x, 0);
      return { form: 'orbits', items, center: String(usable), centerSub: '条在用', hex };
    }
    // 情绪面板：读 persona_values 做情感维度雷达。没数据也画骨架(不退回柱状)。
    if (module === 'persona') {
      const { data } = await supabase.from('companion_state').select('persona_values').eq('ai_id', aiId).limit(1);
      const pv = (data && data[0] && (data[0] as any).persona_values) || {};
      const NAME: Record<string, string> = { tenderness: '温柔', longing: '思念', security: '安全', desire: '渴望', playfulness: '俏皮', affinity: '亲近', trust: '信任', dependence: '依赖', possessiveness: '占有', jealousy: '嫉妒', anxiety: '焦虑', sadness: '悲伤', vulnerability: '脆弱', defensiveness: '防备', protectiveness: '守护', stubbornness: '固执' };
      // 情绪维度不砍掉尾部：Fall概览的图例可滚动，所有已记录维度都能追溯。
      let items = Object.entries(pv).map(([k, v]) => ({ label: NAME[k] || k, value: Number(v) || 0 })).sort((a, b) => b.value - a.value);
      if (items.length < 3) items = ['温柔', '思念', '安全', '信任', '占有', '俏皮', '守护', '渴望'].map((label) => ({ label, value: 0.12 })); // 没自评过→空骨架
      return { form: 'radar', items, hex };
    }
    // 待办：完成进度环
    if (module === 'todo') {
      const { data } = await supabase.from('todo_items').select('done,completed,status').eq('ai_id', aiId).limit(2000);
      const rows = data || []; const total = rows.length || 1;
      const done = rows.filter((r: any) => r.done === true || r.completed === true || r.status === 'done' || r.status === 'completed').length;
      return { form: 'ring', items: [{ label: '已完成', value: done }, { label: '未完成', value: total - done }], center: `${Math.round(done / total * 100)}%`, centerSub: '完成', hex };
    }
    // 零花钱：收支瀑布(收入+ / 支出- / 结余)
    if (module === 'money') {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data } = await supabase.from('wallet_transactions').select('type,amount').eq('ai_id', aiId).gte('created_at', since).limit(3000);
      let income = 0, spend = 0; for (const r of (data || [])) { const a = Number((r as any).amount) || 0; if ((r as any).type === 'income') income += a; else spend += a; }
      return { form: 'waterfall', items: [{ label: '收入', value: Math.round(income) }, { label: '支出', value: -Math.round(spend) }, { label: '结余', value: Math.round(income - spend) }], center: String(Math.round(income - spend)), centerSub: '结余', hex };
    }
    // 碎碎念：内容词云(高频词更大，只留前12个高频)
    if (module === 'mumble') {
      const { data } = await supabase.from('mumble_entries').select('id,content,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(300);
      const sources = (data || []).map((r: any, index) => ({ id: `mumble:${r.id}`, label: String(r.content || '一则碎碎念').replace(/\s+/g, ' ').slice(0, 24), detail: String(r.content || ''), text: String(r.content || ''), weight: Math.max(1, 300 - index) }));
      const items = topicPlanets(sources, 16);
      if (items.length) return { form: 'wordcloud', items, hex };
    }
    // 日记：内容词云(日记的主题/关键词，内容挂钩)
    // 一七八批修"日记统计图没有东西"：日记本存的是 diary_entries 表，这里以前却读
    // companion_memory/companion_diary（那是人格空间的带锁随记，正常写日记根本不往那儿写）——数据源接错了。
    // 上锁的日记只拿标题参与词云，不读正文（与列表页同一隐私规矩）。
    if (module === 'diary') {
      const { data } = await supabase.from('diary_entries').select('id,title,content,is_locked,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(300);
      const sources = (data || []).map((r: any, index) => {
        const visible = r.is_locked ? String(r.title || '') : `${r.title || ''} ${r.content || ''}`;
        return { id: `diary:${r.id}`, label: String(r.title || '未命名日记').slice(0, 24), detail: r.is_locked ? '这是一篇上锁的日记。' : String(r.content || ''), text: visible, weight: Math.max(1, 300 - index) };
      });
      const items = topicPlanets(sources, 16);
      if (items.length) return { form: 'wordcloud', items, hex };
    }
    // 心情：心情类型占比环形(内容挂钩，按各心情自己的颜色)——换掉格子图(避免和下面日历格重复)
    if (module === 'mood') {
      const since = bjDayKey(Date.now() - 60 * 86400000);
      const { data } = await supabase.from('mood_entries').select('mood').eq('ai_id', aiId).gte('date', since).limit(1000);
      const counts: Record<string, number> = {};
      for (const r of (data || [])) { const m = (r as any).mood; if (m) counts[m] = (counts[m] || 0) + 1; }
      // 每一种真实心情都保留给Fall花冠；不要只显示前六种而让长尾消失。
      const items = Object.entries(counts).map(([mood, value]) => ({ label: MOOD_CONFIG[mood as MoodTag]?.label || mood, value, color: MOOD_CONFIG[mood as MoodTag]?.color })).sort((a, b) => b.value - a.value);
      if (items.length) return { form: 'donut', items, center: String((data || []).length), centerSub: '次', hex };
    }
    // 梦境：梦的意象关键词星图(内容挂钩)
    if (module === 'dream') {
      const { data } = await supabase.from('dream_records').select('id,content,imagery,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(200);
      const sources = (data || []).map((r: any, index) => ({ id: `dream:${r.id}`, label: String(r.imagery || r.content || '一场梦').replace(/\s+/g, ' ').slice(0, 24), detail: String(r.content || r.imagery || ''), text: `${r.imagery || ''} ${r.content || ''}`, weight: Math.max(1, 200 - index) }));
      const items = topicPlanets(sources, 16);
      if (items.length) return { form: 'wordcloud', items, hex };
    }
    // 漂流瓶：累积换算(几个一档，颜色进阶)
    if (module === 'bottle') {
      const { count } = await supabase.from('companion_memory').select('id', { count: 'exact', head: true }).eq('ai_id', aiId).eq('category', 'companion_bottle').eq('archived', false);
      const { s } = await dailySeries('companion_memory', aiId, 'created_at', 'companion_bottle');
      return { form: 'scatter', series: s, center: String(count ?? 0), centerSub: '个瓶子', hex };
    }
    // 带锁日记(人格空间)：写日热力。八九三批从 module='diary' 正名而来——以前这张卡的图统计的是
    // 公开日记表 diary_entries 的数据(错表)，现在按真实数据源 companion_memory 的 companion_diary 算。
    if (module === 'diary_space') {
      const { data } = await supabase.from('companion_memory').select('id,content,created_at').eq('ai_id', aiId).eq('category', 'companion_diary').order('created_at', { ascending: false }).limit(300);
      const sources = (data || []).map((r: any, index) => ({ id: `private-diary:${r.id}`, label: String(r.content || '一页带锁日记').replace(/\s+/g, ' ').slice(0, 24), detail: String(r.content || ''), text: String(r.content || ''), weight: Math.max(1, 300 - index) }));
      const items = topicPlanets(sources, 16);
      if (items.length) return { form: 'wordcloud', items, center: String(sources.length), centerSub: '页心事', hex };
      return { form: 'wordcloud', items: [], center: '0', centerSub: '页心事', hex };
    }
    // DOI日记：粉色热力(数量深浅)，28天
    if (module === 'doi') {
      const { data } = await supabase.from('doi_diary').select('id,content,improvements,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(300);
      const sources = (data || []).map((r: any, index) => ({ id: `doi:${r.id}`, label: String(r.content || '加密手记').replace(/\s+/g, ' ').slice(0, 24), detail: [r.content, r.improvements].filter(Boolean).join('；'), text: `${r.content || ''} ${r.improvements || ''}`, weight: Math.max(1, 300 - index) }));
      const items = topicPlanets(sources, 16);
      return { form: 'wordcloud', items, center: String(sources.length), centerSub: '页加密手记', hex: '#e79ab5' };
    }
    // 双盲诗：揭晓/创作状态环形
    if (module === 'poem') {
      const { data } = await supabase.from('blind_poems').select('revealed,poem_companion,poem_user').eq('ai_id', aiId).limit(1000);
      const counts: Record<string, number> = {};
      for (const r of (data || [])) {
        const label = (r as any).revealed ? '已揭晓' : ((r as any).poem_companion && (r as any).poem_user ? '待揭晓' : '创作中');
        counts[label] = (counts[label] || 0) + 1;
      }
      const items = Object.entries(counts).map(([label, value]) => ({ label, value }));
      if (items.length) return { form: 'donut', items, center: String((data || []).length), centerSub: '首', hex };
    }
    // 小游戏：最近互动次数
    if (module === 'games') {
      const { s, total } = await dailySeries('companion_memory', aiId, 'created_at', 'companion_game');
      return { form: 'bars', series: s, center: String(total), centerSub: '次', hex };
    }
    // 点歌：黑胶(最近的歌)
    if (module === 'music') {
      const { data } = await supabase.from('song_requests').select('title,artist').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(20);
      const items = (data || []).slice(0, 5).map((r: any) => ({ label: r.title || '未命名', value: 0 }));
      return { form: 'vinyl', items, center: String((data || []).length), centerSub: '首', hex };
    }
    // 共读：阅读进度条(每本 已读页/总页)
    if (module === 'reading') {
      const { data } = await supabase.from('shared_reading').select('book_title,total_pages,current_page,pages_read').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(2000);
      const items = (data || []).map((r: any) => { const tot = Number(r.total_pages) || 0; const cur = Number(r.current_page ?? r.pages_read) || 0; return { label: r.book_title || '书', value: tot > 0 ? Math.min(100, cur / tot * 100) : 0 }; });
      if (items.length) {
        const avg = items.reduce((sum, item) => sum + item.value, 0) / items.length;
        return { form: 'progress', items, center: `${Math.round(avg)}%`, centerSub: '平均进度', hex };
      }
    }
    // 纪念日：时间线(每个纪念日还有多少天)。多拉一些再按"标题+日期"去重——
    // 治"只设了1个纪念日、时间轴却一排全是重复的同一个"(库里有重复行，N1)。
    if (module === 'countdown') {
      const { data } = await supabase.from('countdown_items').select('title,target_date').eq('ai_id', aiId).order('target_date', { ascending: true }).limit(40);
      // 二八七批·同类修：target_date 按日历日算天数(不拿UTC午夜与瞬时相减防飘一天)；三六二〇批日历=北京日序。
      const todayIdx = bjDayIndex(); const seen = new Set<string>();
      // 只按【标题】去重：重复行的 target_date 各不相同(每次按当时时间算)，按标题+日期抓不住。同名只留最早那条。
      const items = (data || [])
        .filter((r: any) => { const k = (r.title || '').trim(); if (!k || seen.has(k)) return false; seen.add(k); return true; })
        .map((r: any) => { const t = new Date(r.target_date); const days = isNaN(t.getTime()) ? 0 : bjDayIndex(t.getTime()) - todayIdx; return { label: r.title || '', value: Math.max(0, days) }; });
      if (items.length) return { form: 'timeline', items, hex };
    }
    // 漫游：探索主题分类 → 同心细圈环(orbits)：每类一条细圈，弧长=占比，圈尾一颗四芒星。
    // 每个主题固定专属色（与漫游页筛选栏色系一致，配色有意图不随机）。
    if (module === 'roaming') {
      const ROAM_TAG_COLOR: Record<string, string> = {
        '生活': '#8cc8b0', '情感': '#e8a0b0', '科技': '#90b8d8', '文化': '#c9a5d8', '自然': '#9cc27e', '其他': '#cfa07a',
      };
      // 漫游图是历史统计；archived 只表示已退出聊天提示词，不等于历史被删除。
      const { data } = await supabase.from('companion_memory').select('id,content').eq('ai_id', aiId).eq('category', 'companion_explore').order('created_at', { ascending: false }).limit(500);
      const counts: Record<string, number> = {};
      const sourceByTag: Record<string, Array<{ id: string; label: string; value: number; detail: string }>> = {};
      for (const [index, r] of (data || []).entries()) {
        const content = String((r as any).content || '').trim();
        const t = tagOf(content);
        counts[t] = (counts[t] || 0) + 1;
        if (!content) continue;
        (sourceByTag[t] ||= []).push({
          id: `roam:${String((r as any).id || index + 1)}`,
          label: content.replace(/\s+/g, ' ').slice(0, 24),
          value: 1,
          detail: content,
        });
      }
      const items = Object.entries(counts).map(([label, value]) => ({
        label,
        value,
        color: ROAM_TAG_COLOR[label] || '#cfa07a',
        children: (sourceByTag[label] || []).slice(0, 5),
      })).sort((a, b) => b.value - a.value);
      if (items.length) return { form: 'orbits', items, center: String((data || []).length), centerSub: '次探索', hex };
    }
    // 看手机：最常用软件排行 → 同心细圈环(orbits，同漫游页)：每个App一条细圈，弧长=占比，圈尾四芒星。
    // 每个App按名字哈希出固定专属色(同一个App永远同色)。设备级表无 ai_id，取最近2000条统计。
    if (module === 'phone') {
      const { data } = await supabase.from('app_usage').select('app_name').order('created_at', { ascending: false }).limit(2000);
      const counts: Record<string, number> = {};
      for (const r of (data || [])) { const a = (r as any).app_name; if (a) counts[a] = (counts[a] || 0) + 1; }
      const items = Object.entries(counts).map(([label, value]) => ({ label, value, color: catColorFor(label) })).sort((a, b) => b.value - a.value);
      if (items.length) return { form: 'orbits', items, center: String((data || []).length), centerSub: '次', hex };
      return { form: 'bars', series: new Array(DAYS).fill(0), hex };
    }
    // 问答：两人都答了 / 待回答 环形(比通用柱状更贴主题)
    if (module === 'qa') {
      const { data } = await supabase.from('daily_qa').select('answer_companion,answer_user').eq('ai_id', aiId).limit(1000);
      const rows = data || [];
      const both = rows.filter((r: any) => r.answer_companion && r.answer_user).length;
      const items = [{ label: '都答了', value: both }, { label: '待回答', value: rows.length - both }];
      if (rows.length) return { form: 'donut', items, center: String(rows.length), centerSub: '题', hex };
    }
    // 其余：近14天柱状(兜底)
    const TBL: Record<string, [string, string?, string?]> = { diary: ['diary_entries', 'created_at'], qa: ['daily_qa'] };
    const cfg = TBL[module]; if (cfg) { const { s } = await dailySeries(cfg[0], aiId, cfg[1] || 'created_at', cfg[2]); return { form: 'bars', series: s, hex }; }
  } catch { /* 失败给空 */ }
  return { form: 'bars', series: new Array(DAYS).fill(0), hex };
}
