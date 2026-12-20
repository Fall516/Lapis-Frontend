// 相册聊天图片聚合的逐行投影（一一八三批）——零浏览器依赖的叶子模块，node 契约测试可直测。
//
// 病灶：收藏室相册页签以前 `cacheGetAll('messages')` 一次 getAll 把整店消息（几万行纯文字正文
// +base64 原图）同步物化成数组，图多的账户点开相册=一次导出级内存峰值+单轮反序列化冻主线程
// （一一八一批修的是导出侧，这里是浏览侧最后一个整店消费点）。
// 修法：投影在 cacheGetAllChunked 的游标回调里逐行做——非图片行/用户自己发的行直接落 null
// （正文不进内存），带图行只留下面四个字段。图片 base64 本来就是相册要显示的内容，不算额外
// 开销；省掉的是全库纯文字行的同时物化。
//
// ⚠️ id 组装公式必须与旧内联写法逐字节一致（`${m.id || m.timestamp}` 拼 `:${src.slice(0,32)}`）：
// 收藏匹配（keptImages 按 id 对号）、失效重取 repairKeptImage(id) 都拿它当键，改格式=用户已收藏
// 标记全部错位。旧公式在 id/timestamp 双缺时会拼出 'undefined'——历史行为原样锁死，不修不改。

export interface ChatAlbumRow {
  /** `${m.id || m.timestamp}`——旧内联模板串的逐字节保形，含双缺='undefined' 的历史怪癖 */
  idPart: string;
  ts: number;
  aiId: string;
  images: string[];
}

/** 游标逐行投影：不是"角色发的带图行"一律 null（正文绝不留内存）。规则逐字保留旧内联判断：
 *  用户自己发的图不进相册（2026-07-10 用户点名：相册是"收到的"，不是"发出的"）。 */
export function projectChatAlbumRow(raw: unknown): ChatAlbumRow | null {
  const m = raw as any;
  if (!m || m.role === 'user') return null;
  if (!Array.isArray(m.images)) return null;
  const images: string[] = [];
  for (const src of m.images) {
    if (typeof src === 'string' && src) images.push(src);
  }
  if (!images.length) return null;
  return { idPart: `${m.id || m.timestamp}`, ts: m.timestamp || 0, aiId: m.aiId || 'companion', images };
}

/** 相册条目 id：与旧内联 `${m.id || m.timestamp}:${src.slice(0, 32)}` 逐字节同。 */
export function chatAlbumImageId(idPart: string, src: string): string {
  return `${idPart}:${src.slice(0, 32)}`;
}
