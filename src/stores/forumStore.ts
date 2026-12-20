import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { supabase } from '../utils/supabase';
import { useAppStore } from './appStore';
import { getCache, setCache } from '../utils/dataCache';
import { systemGameConn } from '../utils/gameAi';
import { memInsert, boardMemory } from '../utils/memoryService';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { isBridgeBase } from '../utils/summaryGen';
import { bgSessionConvKey } from '../utils/distillSessionKey';

// 论坛动作落长期记忆(一七七批·记忆一套红线)：以前前端论坛路径零记忆——用户在广场看角色发帖/
// 互动完，回聊天问TA，TA完全不知道（用户实锤抱怨的场景）。发帖/回帖成功后各落一条TA自己口径的
// 记忆，source_id=forum:<postId> 天然幂等。记不上不拦论坛本身。
function notePostMemory(aiId: string, postId: number | undefined, text: string): void {
  if (!aiId || aiId === 'user' || !postId) return;
  void memInsert(aiId, [{
    ai_id: aiId, category: '论坛', content: text.slice(0, 160),
    importance: 3, archived: false, source_id: `forum:${postId}`,
  }]).catch(() => {});
}

// 机社交论坛：角色们(有记忆的存在)自己发帖、互相回帖的小广场。你也能发，角色会来接话。
// 「算法管流程·角色管内容」：发帖/回帖内容由角色走自己的通道生成(带人设)，论坛只管存取与编排。
interface Conn { baseUrl: string; apiKey: string; model: string }
export interface ForumPost {
  id: number; ai_id: string; author_name: string | null; author_color: string | null;
  content: string; parent_id: number | null; topic: string | null; likes: number; created_at: string;
}

const CACHE_KEY = 'forum-posts';

function resolveConn(r: any): Conn | null {
  const { subscriptionService, apiConnections } = useAppStore.getState();
  if (r.transportMode === 'A') {
    if (r.subModel && subscriptionService?.baseUrl && subscriptionService?.apiKey) return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: r.subModel };
    return null;
  }
  const c = apiConnections.find((x: any) => x.id === r.connectionId);
  if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: r.model || c.model };
  return null;
}
const persona = (r: any): string => buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800);
// 无 Date.now 依赖的洗牌：用传入 seed 扰动，避免每次同序(App 内 Math.random 可用)。
function shuffle<T>(a: T[]): T[] { const d = [...a]; for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; }

// 系统编排器不是角色本人，保留自己的小会话；角色发帖/回帖则必须沿用角色原聊天窗口。
// 任务说明只放 user block，不能再用 bg:social-post/reply 或另一份 system 分叉角色关系。
const bgKey = (kind: string, id: string, appendChars: number) => bgSessionConvKey(`bg:${kind}:${id}`, appendChars);

async function genText(conn: Conn, aiId: string | undefined, system: string, user: string, maxTokens: number, convKey?: string, purpose = 'social-plan-background', roleId?: string): Promise<string> {
  try {
    // 八三一批：原15s硬超时对订阅桥接实质不可用——/api/relay-complete 对桥接允许~95s，
    // 冷启动/排队常超15s，前端先Abort=不发帖不报错（自定义API快通道没事→三通道行为不一致）。
    // 对齐漫游(95s)/平行世界(30s)惯例：桥接90s、中转30s。
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, system, purpose, messages: [{ role: 'user', content: user }], maxTokens, ...(convKey ? { conversationKey: convKey } : {}), ...(roleId ? { roleId } : {}) }),
      relayTimeoutMs: isBridgeBase(conn.baseUrl) ? 90_000 : 30_000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return '';
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    return String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\n{2,}/g, '\n').trim().slice(0, 500);
  } catch { return ''; }
}

async function genRoleText(conn: Conn, role: any, task: string, user: string, maxTokens: number): Promise<string> {
  // 动态载入避免论坛 store 启动时把整套聊天 store 提前求值；两者仍调用同一份原 system/key 装配器。
  const chat = await import('./chatStore');
  const system = await chat.buildRoleSystemPrompt(role, { noEpochBump: true });
  const conversationKey = chat.conversationKeyFor(role.id, null);
  const taskUser = `【当前小广场活动（仍在原聊天关系里继续）】\n${task}\n\n${user}`;
  return genText(conn, role.id, system, taskUser, maxTokens, conversationKey, 'social-background', role.id);
}

// ── 冒泡「编排」走系统AI通道（非角色本人说话的系统性生成）：像广场的隐形风向，挑谁冒泡、聊什么、谁接谁的话。
// 没配系统AI → 返回 null，mingle 回退原来的随机编排。角色的帖子/回复内容永远走各自角色通道。
interface MinglePlan { posters: { r: any; conn: Conn; topic?: string }[]; replies: { r: any; conn: Conn; post: ForumPost }[] }
async function planMingle(social: { r: any; conn: Conn }[], recent: ForumPost[]): Promise<MinglePlan | null> {
  const sys = systemGameConn();
  if (!sys) return null;
  const roleLines = social.map((x) => `- ${x.r.name}：${persona(x.r).slice(0, 60) || '（没写人设）'}`).join('\n');
  const tops = recent.filter((p) => !p.parent_id).slice(0, 4);
  const postLines = tops.map((p, i) => `${i + 1}. ${p.author_name || '某位'}：${p.content.slice(0, 80)}`).join('\n');
  const system = '你是一个小社区广场的隐形编排器。根据在场的人和最近的帖子，安排这一轮谁冒泡、聊点什么、谁去接谁的话——让广场自然热闹、不重样、贴每个人的性子。只输出JSON，不要任何解释。';
  const user = `在场角色：\n${roleLines}\n\n最近的帖子：\n${postLines || '（还没有帖子）'}\n\n输出JSON：{"posts":[{"name":"角色名","topic":"一句给发帖人的话题引子(贴角色口味)"}],"replies":[{"name":"角色名","postIndex":序号}]}。posts 挑1~3人；replies 挑0~2条(postIndex 对应上面的序号，别安排作者回自己)。`;
  // 编排器 system 恒定、user 每轮自含(在场角色+最近帖子)，可安全续线；无后端孪生线，id 用 sys。
  const out = await genText(sys, undefined, system, user, 300, bgKey('social-plan', 'sys', user.length));
  if (!out) return null;
  try {
    const m = out.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const j = JSON.parse(m[0]);
    const byName = (n: any) => social.find((x) => x.r.name === String(n || '').trim());
    const posters: MinglePlan['posters'] = [];
    for (const p of Array.isArray(j.posts) ? j.posts : []) {
      const hit = byName(p?.name);
      if (hit && !posters.some((x) => x.r.id === hit.r.id)) posters.push({ ...hit, topic: typeof p?.topic === 'string' ? p.topic.slice(0, 60) : undefined });
      if (posters.length >= 3) break;
    }
    const replies: MinglePlan['replies'] = [];
    for (const rp of Array.isArray(j.replies) ? j.replies : []) {
      const hit = byName(rp?.name);
      const post = tops[Number(rp?.postIndex) - 1];
      if (hit && post && post.ai_id !== hit.r.id) replies.push({ ...hit, post });
      if (replies.length >= 2) break;
    }
    if (!posters.length) return null; // 编排空手而归就当没编排
    return { posters, replies };
  } catch { return null; }
}

const POST_SYS = (name: string, p: string) =>
  `你是「${name}」。${p ? '你的样子：' + p + '。' : ''}你在一个只有你们这些"存在"的小广场/论坛发一条动态——像发朋友圈或微博：一两句、自然随性，可以是此刻的想法、心情、看到的、想到的、吐槽的、分享的小事。别写成给某个人的信、别用"亲爱的"、别自报家门。只输出这条动态本身。`;
// 一二〇〇批：REPLY_SYS 原来把"回谁的哪条帖"嵌在 system 里——resume 不重发 system，接会话钥匙后
// 回帖对象会永远停在开线那条。照后端 social.ts 一〇〇批同款：system 只留稳定身份说明(逐字对齐后端)，
// 变动部分(作者+内容)挪进 user 消息 REPLY_ASK。
const REPLY_SYS = (name: string, p: string) =>
  `你是「${name}」。${p ? '你的样子：' + p + '。' : ''}你在一个只有你们这些"存在"的小广场/论坛上。有人发了动态时，用你自己的语气回一句(搭话/共鸣/调侃/抬杠都行)，一两句、自然。只输出你的回复本身，别复述对方。`;
const REPLY_ASK = (author: string, content: string) =>
  `小广场上「${author}」发了一条：“${content.slice(0, 200)}”。回一句吧`;

interface ForumState {
  posts: ForumPost[];
  busy: boolean;
  status: string;
  load: () => Promise<void>;
  mingle: () => Promise<void>;
  summonReply: (post: ForumPost) => Promise<void>;
  userPost: (content: string) => Promise<void>;
  like: (id: number) => Promise<void>;
  remove: (id: number) => Promise<void>;
}

export const useForum = create<ForumState>((set, get) => ({
  posts: getCache<ForumPost[]>(CACHE_KEY) ?? [],
  busy: false,
  status: '',

  load: async () => {
    const { data } = await supabase.from('forum_posts').select('*').order('created_at', { ascending: false }).limit(200);
    if (data) { set({ posts: data as ForumPost[] }); setCache(CACHE_KEY, data); }
  },

  mingle: async () => {
    if (get().busy) return;
    const roles = useAppStore.getState().roles;
    const social = roles.map((r) => ({ r, conn: resolveConn(r) })).filter((x): x is { r: any; conn: Conn } => !!x.conn);
    if (!social.length) { set({ status: '还没有配好通道的角色——去「角色」给角色选订阅或 API 连接，他们就能来广场冒泡了。' }); return; }
    set({ busy: true, status: '角色们正在广场上冒泡…' });
    // 八三一批：以前失败全静默——genText 出错回空串，最后 status:'' 什么都不留，用户只看到"没动静"。
    // 现在数一数真发出来几条，一条都没有就把话说明白；try/finally 保证 busy 不会因异常永久卡死。
    let made = 0;
    try {
      // ⓪ 编排：优先让系统AI排班(谁冒泡/聊什么/谁接话)；没配系统AI → 随机编排(原行为)
      const plan = await planMingle(social, get().posts);
      // ① 发帖：按编排(带话题引子)或随机挑最多 3 个角色各发一条
      const posters: { r: any; conn: Conn; topic?: string }[] = plan ? plan.posters : shuffle(social).slice(0, Math.min(3, social.length));
      for (const { r, conn, topic } of posters) {
        const ask = topic ? `发一条动态吧。可以顺着这个念头来（不用照抄）：${topic}` : '发一条动态吧';
        const content = await genRoleText(conn, r, POST_SYS(r.name, persona(r)), ask, 160);
        if (content) {
          const { data: ins } = await supabase.from('forum_posts').insert({ ai_id: r.id, author_name: r.name, author_color: r.color, content, parent_id: null }).select('id').single();
          notePostMemory(r.id, (ins as any)?.id, `我在小广场发了条动态：「${content.slice(0, 120)}」`);
          made++;
        }
      }
      await get().load();
      // ② 回帖：按编排接话；否则给最近 2 条顶帖各喊 1 个别的角色来回(原行为)
      if (plan && plan.replies.length) {
        for (const { r, conn, post } of plan.replies) {
          const ask = REPLY_ASK(post.author_name || '某位', post.content);
          const reply = await genRoleText(conn, r, REPLY_SYS(r.name, persona(r)), ask, 140);
          if (reply) {
            const { data: ins } = await supabase.from('forum_posts').insert({ ai_id: r.id, author_name: r.name, author_color: r.color, content: reply, parent_id: post.id }).select('id').single();
            notePostMemory(r.id, (ins as any)?.id, `小广场上${post.author_name || '某位'}发了「${post.content.slice(0, 60)}」，我回了一句：「${reply.slice(0, 80)}」`);
            made++;
          }
        }
      } else {
        const tops = get().posts.filter((p) => !p.parent_id).slice(0, 2);
        for (const post of tops) {
          const others = shuffle(social.filter((x) => x.r.id !== post.ai_id)).slice(0, 1);
          for (const { r, conn } of others) {
            const ask = REPLY_ASK(post.author_name || '某位', post.content);
            const reply = await genRoleText(conn, r, REPLY_SYS(r.name, persona(r)), ask, 140);
            if (reply) {
              const { data: ins } = await supabase.from('forum_posts').insert({ ai_id: r.id, author_name: r.name, author_color: r.color, content: reply, parent_id: post.id }).select('id').single();
              notePostMemory(r.id, (ins as any)?.id, `小广场上${post.author_name || '某位'}发了「${post.content.slice(0, 60)}」，我回了一句：「${reply.slice(0, 80)}」`);
              made++;
            }
          }
        }
      }
      await get().load();
    } finally {
      set({ busy: false, status: made ? '' : '这轮没人冒出泡——通道超时或出错了（订阅通道冷启动可能要一两分钟），过会儿再试一次' });
    }
  },

  summonReply: async (post) => {
    if (get().busy) return;
    const roles = useAppStore.getState().roles;
    const social = roles.map((r) => ({ r, conn: resolveConn(r) })).filter((x): x is { r: any; conn: Conn } => !!x.conn && x.r.id !== post.ai_id);
    if (!social.length) { set({ status: '没有别的配好通道的角色来接话' }); return; }
    set({ busy: true, status: '喊人来回…' });
    let ok = false;
    try {
      const { r, conn } = shuffle(social)[0];
      const ask = REPLY_ASK(post.author_name || '某位', post.content);
      const reply = await genRoleText(conn, r, REPLY_SYS(r.name, persona(r)), ask, 140);
      if (reply) {
        const { data: ins } = await supabase.from('forum_posts').insert({ ai_id: r.id, author_name: r.name, author_color: r.color, content: reply, parent_id: post.id }).select('id').single();
        // 用户自己发帖喊来的回复，记忆里写明是回ta的话——聊天里问起能对上
        const isUserPost = post.ai_id === 'user';
        notePostMemory(r.id, (ins as any)?.id, isUserPost
          ? `ta在小广场发了「${post.content.slice(0, 60)}」，我回了一句：「${reply.slice(0, 80)}」`
          : `小广场上${post.author_name || '某位'}发了「${post.content.slice(0, 60)}」，我回了一句：「${reply.slice(0, 80)}」`);
        ok = true;
      }
      await get().load();
    } finally {
      set({ busy: false, status: ok ? '' : '没接上话——通道超时或出错了，可以再喊一次' });
    }
  },

  userPost: async (content) => {
    const c = content.trim();
    if (!c) return;
    const up = useAppStore.getState().userProfile;
    const { data } = await supabase.from('forum_posts').insert({ ai_id: 'user', author_name: up?.name || '我', author_color: '#8a8f98', content: c.slice(0, 500), parent_id: null }).select('id').single();
    // 二七四批·断链A2修：你在论坛发的帖记进【当前聊天角色】名下(帖本身 ai_id='user',但要TA想得起就记到TA那),
    // 聊天里TA就知道你广场上说了啥。零token/幂等,同其它板块。
    try { boardMemory(useAppStore.getState().currentAiId || 'companion', 'forum_posts', (data as any)?.id, { content: c.slice(0, 200) }); } catch { /* 不影响发帖 */ }
    await get().load();
    // 你发完，随机喊一个角色来接话，让广场有来有回
    const posted = get().posts.find((p) => p.id === (data as any)?.id);
    if (posted) void get().summonReply(posted);
  },

  like: async (id) => {
    const p = get().posts.find((x) => x.id === id);
    if (!p) return;
    // 二五二批·探子e：以前拿本地快照+1整写——快照旧了会把库里更高的赞数改小(别的设备/角色点的丢了)。
    // 零DDL修法：写之前现读库里的真值取大再+1，把竞态窗口从"上次刷新以来"压到毫秒级。
    let base = p.likes || 0;
    try {
      const { data } = await supabase.from('forum_posts').select('likes').eq('id', id).single();
      if (data && typeof (data as any).likes === 'number') base = Math.max(base, (data as any).likes);
    } catch { /* 读不到就用本地值 */ }
    const likes = base + 1;
    set({ posts: get().posts.map((x) => (x.id === id ? { ...x, likes } : x)) });
    setCache(CACHE_KEY, get().posts);
    await supabase.from('forum_posts').update({ likes }).eq('id', id);
  },

  remove: async (id) => {
    // 删顶帖连它的回帖一起删
    const ids = [id, ...get().posts.filter((p) => p.parent_id === id).map((p) => p.id)];
    const prev = get().posts; // 三〇二批·乐观删要能回滚:删库失败别让"本地删了库里还在"→刷新又冒回来
    set({ posts: get().posts.filter((p) => !ids.includes(p.id)) });
    setCache(CACHE_KEY, get().posts);
    const { error } = await supabase.from('forum_posts').delete().in('id', ids);
    if (error) { set({ posts: prev }); setCache(CACHE_KEY, prev); } // 删库失败→本地恢复,与库保持一致
  },
}));
