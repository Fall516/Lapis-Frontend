import { supabase } from './supabase';

// 历史重复数据清理：治「重复 result 事件把同一条括号协议内容重复写进板块表」留下的存量重复。
// 只认「同一角色(ai_id) + 内容完全相同」为重复——这必然是 bug 造成的，删了绝对安全；
// 每组只保留最早的一条(created_at 最小)，其余删除。字段签名对齐 chatStore FEATURE_PROTOCOLS 各表写入。
type BoardSpec = {
  table: string;
  label: string;
  /** 内容签名：完全相同即视为重复。返回空串的行(无内容)跳过、绝不删。 */
  sig: (r: any) => string;
};

const SEP = '';
const s = (v: any) => (v == null ? '' : String(v).trim());

const BOARD_TABLES: BoardSpec[] = [
  { table: 'diary_entries', label: '日记', sig: (r) => `${s(r.title)}${SEP}${s(r.content)}` },
  { table: 'todo_items', label: '待办', sig: (r) => s(r.text) },
  { table: 'mumble_entries', label: '碎碎念', sig: (r) => s(r.content) },
  { table: 'song_requests', label: '点歌', sig: (r) => `${s(r.title)}${SEP}${s(r.artist)}` },
  { table: 'dream_records', label: '梦境', sig: (r) => s(r.content) },
  { table: 'companion_wishlist', label: '心愿', sig: (r) => s(r.name) },
  { table: 'daily_qa', label: '问答', sig: (r) => s(r.question) },
  { table: 'shared_reading', label: '共读', sig: (r) => s(r.book_title) },
  { table: 'countdown_items', label: '纪念日', sig: (r) => `${s(r.title)}${SEP}${s(r.target_date)}` },
  { table: 'doi_diary', label: '加密手记', sig: (r) => s(r.content) },
  { table: 'wallet_transactions', label: '零花钱', sig: (r) => `${s(r.type)}${SEP}${s(r.amount)}${SEP}${s(r.reason)}` },
];

export type DupScanRow = { table: string; label: string; dupIds: string[] };

/** 扫描一张表，返回该表要删除的重复行 id(每组保留最早一条)。 */
async function scanOne(spec: BoardSpec): Promise<DupScanRow> {
  const { data, error } = await supabase
    .from(spec.table)
    .select('*')
    .order('created_at', { ascending: true }); // 最早在前 → 每组第一个即保留项
  if (error || !data) return { table: spec.table, label: spec.label, dupIds: [] };
  const seen = new Set<string>();
  const dupIds: string[] = [];
  for (const row of data) {
    const content = spec.sig(row);
    if (!content) continue; // 无内容行不参与去重，绝不删
    const key = `${s(row.ai_id)}${SEP}${content}`;
    if (seen.has(key)) dupIds.push(row.id); // 已见过更早的同内容 → 这条是重复
    else seen.add(key);
  }
  return { table: spec.table, label: spec.label, dupIds };
}

/** 扫描所有板块表，返回每张表的重复行(不删除)。 */
export async function scanBoardDuplicates(): Promise<DupScanRow[]> {
  const results = await Promise.all(BOARD_TABLES.map(scanOne));
  return results.filter((r) => r.dupIds.length > 0);
}

/** 按扫描结果删除重复行(分批，每批 200)。返回实际删除条数。 */
export async function deleteBoardDuplicates(rows: DupScanRow[]): Promise<number> {
  let deleted = 0;
  for (const r of rows) {
    for (let i = 0; i < r.dupIds.length; i += 200) {
      const batch = r.dupIds.slice(i, i + 200);
      const { error } = await supabase.from(r.table).delete().in('id', batch);
      if (!error) deleted += batch.length;
    }
  }
  return deleted;
}
