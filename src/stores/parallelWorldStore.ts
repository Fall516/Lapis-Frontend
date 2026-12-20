import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { gameMilestone, playerName, gameEchoLine } from '../utils/gameMilestone';
import { fetchGameEchoes } from '../utils/memoryService';
import { slimCastMeta, slimLogAvatars, rehydrateAvatarById } from '../utils/gameSnapshotSlim';
import { takeTranscriptWindow, isStatefulGameConn, renderGameTranscript } from '../utils/gameTranscriptWindow';
import { conversationKeyFor } from './chatStore';
import type { World } from '../utils/parallelWorld';

// 平行时空 · 对局 store。
// 「一起玩」：你和选定的角色**共同**进入一个平行时空世界，像跑团/文字冒险那样推进剧情。
// 你做选择/输入行动 → 角色们各自反应 → 世界(旁白)演变 → 继续。
// 两种叙事模式：
//   · channels 「各走各的通道」：每个角色的反应由**它自己的 LLM 通道**生成(并行发起)，保留各角色独立人格。
//   · system   「系统AI统一接管」：所有角色的反应由**系统AI(resolveSystemAiConn)**一次性统一生成(省 token、节奏统一)。
// 世界旁白(场景开场/演变)在两种模式下都由系统AI通道来讲(充当中立旁白/KP)；没配系统AI就走本地兜底叙事。
// 全程走 /api/relay-complete 一次性补全，**不碰记忆/正常聊天路径**(一局几十轮塞记忆会撑爆)；只在收场给每个参与角色留一条朴素经历记忆。
// 参考克苏鲁跑团(cocStore)的通道解析/发起生成/落进度写法。

export interface Conn { baseUrl: string; apiKey: string; model: string }
export type PwMode = 'channels' | 'system';

// 参演角色：一个角色 + 它的通道(channels 模式用)。system 模式下 conn 可为空(统一走系统AI)。
export interface PwChar { aiId: string; name: string; color?: string; avatar?: string; persona?: string; conn?: Conn }

export type PwLogRole = 'scene' | 'you' | 'char';
export interface PwLogEntry {
  id: number; role: PwLogRole; text: string; loading?: boolean;
  // char 条目：说话角色的门面
  aiId?: string; name?: string; color?: string; avatar?: string;
}

interface PwState {
  phase: 'setup' | 'playing' | 'ended';
  world: World | null;
  mode: PwMode;
  cast: PwChar[];
  narratorConn?: Conn;   // 系统AI通道(旁白/system 模式反应)。无则本地兜底。
  sessionKey: string;    // 一一五一批：每局一把会话钥匙(进存档)，订阅桥接按它续同一线程
  // 一一五二批：开局一次性回读的各角色往局记忆(aiId→一行摘要)。begin 冻结、进存档、resume 原样还原，
  // 整局 system 字节稳定；不逐轮重查（读取侧统一记忆：对局既写记忆也读记忆，不再只写不读）。
  echoes: Record<string, string>;
  log: PwLogEntry[];
  turns: number;
  thinking: boolean;
  err: string | null;

  begin: (world: World, mode: PwMode, cast: PwChar[], narratorConn?: Conn) => void;
  act: (text: string) => void;
  end: (saveMemory: boolean) => Promise<void>;
  reset: () => void;
  resume: () => boolean;   // 尝试从 localStorage 续上一局(重建通道)
}

let _id = 1;
const nid = () => _id++;

// ── 无连接/失败时的兜底(让任何通道都能玩，不开天窗)。氛围话，别机械。──
const OPEN_CANNED = '光影一阵晃动，你和同伴一起跌进了这个世界。空气、气味、声响都变了——四下打量片刻，你想先做什么？';
const SCENE_CANNED = '你们的一举一动在这个世界里荡开涟漪，周遭悄然起了变化。故事仍在继续——下一步，你打算怎么走？';
const CHAR_CANNED = [
  '（他顺着你的目光望过去，眉梢动了动，没急着开口。）',
  '（她往你身侧靠近半步，像是在等你先做决定。）',
  '（他握了握拳又松开，把要说的话咽了回去，只留一个眼神给你。）',
  '（她轻轻「嗯」了一声，神色里有几分你读不透的心思。）',
];
const cannedChar = () => CHAR_CANNED[Math.floor(Math.random() * CHAR_CANNED.length)];

// ── LLM 一次性补全(对局内所有调用走这一个口，复刻 cocStore.relayOnce)──
// 一一五一批：补 conversationKey（一〇九〇批漫游同型病）——relay-complete 从九七批就转发它给订阅桥接
// 续会话（resume 只发本轮新消息，省 codex ~7.3k 开线程税+整包 system 重发）；本对局的三种 system
// （旁白/单角色/统一接管）开局即定死、整局逐字不变，正好吃 resume。不认 metadata 的中转站由
// relay-complete 既有"去 metadata 重试"兜底，行为零变化。
async function relayOnce(
  conn: Conn,
  aiId: string | undefined,
  system: string,
  user: string,
  maxTokens: number,
  conversationKey?: string,
  rolePurpose: 'parallel-companion' | 'game-background' = 'game-background',
  roleId?: string,
): Promise<string | null> {
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, system, purpose: rolePurpose,
        ...apiRelayEconomyFields(conn), ...(roleId ? { roleId, origin: 'parallel', trigger: 'user' } : {}),
        ...(conversationKey ? { conversationKey } : {}), messages: [{ role: 'user', content: user }], maxTokens,
      }),
      // 真实角色沿用原私聊桥接，服务端/订阅桥接最长可等约95秒；30秒会让页面
      // 先显示兜底、但服务端仍在原窗继续，用户重试就会暗烧第二轮。系统旁白/KP
      // 仍保持旧30秒等待。
      relayTimeoutMs: roleId ? 105000 : 30000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return null;
    const u = res?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    const text = String(res?.text || '').trim();
    return text || null;
  } catch { return null; }
}

function transcriptOf(log: PwLogEntry[], n = 10): string {
  const recent = log.slice(-n).filter((e) => !e.loading);
  return renderGameTranscript(recent, (e) => {
    if (e.role === 'scene') return `旁白：${e.text}`;
    if (e.role === 'you') return `【你】：${e.text}`;
    return `${e.name || '角色'}：${e.text}`;
  });
}

function castBrief(cast: PwChar[]): string {
  return cast.map((c) => c.name).join('、');
}

// ── 旁白(世界)系统提示：中立第三人称，只描世界与场景，不替角色说台词。──
function narratorSystem(world: World, cast: PwChar[]): string {
  return [
    `你是这场「平行时空」跑团的旁白(掌控世界与场景，类似跑团的主持人)。这一局的世界是《${world.name}》。`,
    `世界设定：${world.vibe}`,
    `一同进入这个世界的有：玩家「${playerName()}」，以及角色 ${castBrief(cast)}。`,
    '你的职责：',
    '· 只负责描写**世界、环境、场景推进与突发事件**，用画面感强的第三人称。',
    '· 绝不替上面这些角色说话或替玩家做决定——角色的反应由他们自己生成。',
    '· 每次只写 2~4 句，留一个能让玩家继续行动的钩子，别一口气把剧情讲完。',
    '· 顺应世界的风味(氛围、语感)，但保持中立、不抢角色的戏。',
  ].join('\n');
}

// ── 单个角色反应(channels 模式：走各自通道)。──
// 一一五二批：echo=开局冻结的这名角色往局记忆一行（空=不注入），整局逐字不变，不破坏 system 稳定。
async function genOneReaction(c: PwChar, world: World, log: PwLogEntry[], sessionKey: string, echo: string): Promise<string> {
  if (!c.conn || !c.conn.baseUrl || !c.conn.apiKey) return cannedChar();
  const voice = c.persona ? `关于你：${c.persona.slice(0, 2200)}` : '';
  const activity = [
    `你是${c.name}，此刻和朋友「${playerName()}」一起身处一个平行时空《${world.name}》里，你们像在玩一场沉浸的文字冒险。`,
    `这个世界：${world.vibe}`,
    voice,
    gameEchoLine(echo),
    '现在轮到你反应：面对刚发生的事，用**你自己的性格与说话方式**，第一人称给出你的反应(可以有一两个动作或神态)。',
    '要求：1~3 句，自然真实，别替旁白描写世界结局、别替玩家做决定、别报旁白腔。',
  ].filter(Boolean).join('\n');
  // 真实角色必须复用聊天页保存的原 conversationKey；本地进度水位另用局内键，避免
  // 与聊天页的 transcript 游标互相覆盖。服务端会以角色正本覆盖 system/model/key。
  const originalKey = conversationKeyFor(c.aiId, null);
  const ledgerKey = `parallel-char:${originalKey}:${sessionKey}`;
  const win = takeTranscriptWindow(log, { key: ledgerKey, stateful: isStatefulGameConn(c.conn) });
  const user = `【当前活动·平行时空角色】\n${activity}\n\n【目前进展】\n${transcriptOf(win.window)}\n\n轮到你了，${c.name}。`;
  const text = await relayOnce(
    c.conn,
    c.aiId,
    '（角色原私聊 system 由服务端会话连续性保险丝提供。）',
    user,
    220,
    originalKey,
    'parallel-companion',
    c.aiId,
  );
  if (text) win.commit();
  return text || cannedChar();
}

// ── system 模式：一次调用生成**所有角色**的反应(省 token)。用【角色名】分段，页面/store 解析。──
// 一一五二批：echoes=开局冻结的往局记忆表——roster 每行随附该角色记得的往局（第三人称短注），整局逐字不变。
async function genAllReactions(narratorConn: Conn | undefined, world: World, cast: PwChar[], log: PwLogEntry[], sessionKey: string, echoes: Record<string, string>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!narratorConn) { for (const c of cast) out[c.aiId] = cannedChar(); return out; }
  const roster = cast.map((c) => `- ${c.name}${c.persona ? '：' + c.persona.slice(0, 900) : ''}${echoes[c.aiId] ? `（TA记得的往局：${echoes[c.aiId].slice(0, 160)}）` : ''}`).join('\n');
  const system = [
    `你是这场「平行时空」跑团里，代所有角色发声的系统AI(相当于同时扮演多个角色的旁白/KP)。这一局的世界是《${world.name}》。`,
    `世界设定：${world.vibe}`,
    '本局参演的角色(请分别代入，保持各自不同的性格与说话方式)：',
    roster,
    '任务：针对刚发生的事，为**每一位**角色各写一段第一人称反应(1~3 句，可带动作神态)，彼此性格要有区分。',
    '严格用这种格式，每位角色独占一段，段首用中文方括号标注名字：',
    cast.map((c) => `【${c.name}】(他/她的反应)`).join('\n'),
    '不要写旁白、不要替玩家做决定、不要输出格式之外的多余内容。',
  ].join('\n');
  // 一三六一批·有界化：桥接线程只补新增条目（保底4条），中转站整窗照旧；成功才 commit 水位
  const convKey = `bg:pw-all:${sessionKey}`;
  const win = takeTranscriptWindow(log, { key: convKey, stateful: isStatefulGameConn(narratorConn) });
  const user = `【目前进展】\n${transcriptOf(win.window)}\n\n请给出各位角色这一轮的反应。`;
  const text = await relayOnce(narratorConn, undefined, system, user, Math.min(700, 180 + cast.length * 130), convKey);
  if (!text) { for (const c of cast) out[c.aiId] = cannedChar(); return out; }
  win.commit();
  // 解析【名字】段
  const re = /【([^】]{1,16})】[：:]?\s*([\s\S]*?)(?=\n?【[^】]{1,16}】|$)/g;
  let m: RegExpExecArray | null;
  const byName: Record<string, string> = {};
  while ((m = re.exec(text)) !== null) {
    const name = String(m[1]).trim();
    const body = String(m[2]).trim();
    if (body) byName[name] = body;
  }
  for (const c of cast) out[c.aiId] = byName[c.name] || cannedChar();
  return out;
}

// ── 旁白推进世界(开场/演变)。narratorConn 无 → 兜底。──
async function narrate(narratorConn: Conn | undefined, world: World, cast: PwChar[], log: PwLogEntry[], event: string, canned: string, sessionKey: string): Promise<string> {
  if (!narratorConn) return canned;
  // 一三六一批·有界化：桥接线程只补新增条目（保底4条），中转站整窗照旧；成功才 commit 水位
  const convKey = `bg:pw-scene:${sessionKey}`;
  const win = takeTranscriptWindow(log, { key: convKey, stateful: isStatefulGameConn(narratorConn) });
  const transcript = transcriptOf(win.window);
  const user = `${transcript ? '【目前进展】\n' + transcript + '\n\n' : ''}【刚发生】${event}\n\n请作为旁白，接着描写世界与场景的推进。`;
  const text = await relayOnce(narratorConn, undefined, narratorSystem(world, cast), user, 380, convKey);
  if (text) win.commit();
  return text || canned;
}

// ── localStorage 存档(只存能重建的元信息，不存 apiKey/通道)──
// 八七〇批：castMeta 和日志一律剥掉 base64 头像再落盘（旧写法整张嵌进去，自定义头像用户
// 一次存档即超 5MB 配额、catch 静默吞掉=进度永远存不上）；续局时按 aiId 从角色表回填。
const SAVE_KEY = 'pw-session-v1';
// 一一五一批：快照带上 sessionKey——续局续用同一把桥接会话钥匙(线程还热就零整包重建；过期了桥接自开新线程，无感)。
interface PwSnapshot { world: World; mode: PwMode; turns: number; log: PwLogEntry[]; castMeta: { aiId: string; name: string; color?: string; avatar?: string }[]; sessionKey?: string; echoes?: Record<string, string> }
function saveSnapshot(s: PwState) {
  try {
    if (s.phase !== 'playing' || !s.world) return;
    const snap: PwSnapshot = {
      world: s.world, mode: s.mode, turns: s.turns,
      log: slimLogAvatars(s.log.filter((e) => !e.loading).slice(-40)),
      castMeta: slimCastMeta(s.cast),
      sessionKey: s.sessionKey || undefined,
      echoes: Object.keys(s.echoes || {}).length ? s.echoes : undefined, // 一一五二批：往局记忆随档冻结
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(snap));
  } catch { /* 隐私模式写不进就算了 */ }
}
function loadSnapshot(): PwSnapshot | null {
  try { const raw = localStorage.getItem(SAVE_KEY); return raw ? JSON.parse(raw) as PwSnapshot : null; } catch { return null; }
}
function clearSnapshot() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } }

/** 有没有一局能续。给页面判断是否显示「继续上一局」。 */
export function hasSavedGame(): boolean {
  const s = loadSnapshot();
  return !!(s && s.log && s.log.length > 0);
}

export const usePw = create<PwState>((set, get) => ({
  phase: 'setup', world: null, mode: 'channels', cast: [], narratorConn: undefined, sessionKey: '', echoes: {}, log: [], turns: 0, thinking: false, err: null,

  begin: (world, mode, cast, narratorConn) => {
    for (const role of cast) useArcade.getState().recordPlay(role.aiId, 'parallel');
    const sessionKey = Date.now().toString(36); // 一一五一批：开局发一把钥匙，整局(含续局)共用
    set({ phase: 'playing', world, mode, cast, narratorConn, sessionKey, echoes: {}, log: [], turns: 0, thinking: true, err: null });
    const openId = nid();
    set((s) => ({ log: [...s.log, { id: openId, role: 'scene', text: '', loading: true }] }));
    const ev = `开场：把玩家「${playerName()}」和${castBrief(cast)}一起带进《${world.name}》这个世界，交代此刻他们身处的具体场景与氛围，给出第一个能让人行动的钩子。`;
    void (async () => {
      // 一一五二批：先一次性回读各角色的往局记忆并冻进 state（快照同存）——开场旁白结束前 thinking 一直锁着，
      // 角色的首次LLM调用必然在冻结之后=整局 system 字节稳定（2.5秒闸，拿不到=这局不带）。
      const echoes = await fetchGameEchoes(cast.map((c) => c.aiId));
      if (get().sessionKey !== sessionKey) return; // 等待期间已重置/换局
      set({ echoes });
      const text = await narrate(narratorConn, world, cast, [], ev, OPEN_CANNED, sessionKey);
      set((s) => ({ log: s.log.map((e) => e.id === openId ? { ...e, text, loading: false } : e), thinking: false }));
      saveSnapshot(get());
    })();
  },

  act: (text) => {
    const st = get();
    if (st.phase !== 'playing' || st.thinking || !text.trim()) return;
    const you: PwLogEntry = { id: nid(), role: 'you', text: text.trim() };
    set({ log: [...st.log, you], turns: st.turns + 1, thinking: true, err: null });

    void (async () => {
      const { world, mode, cast, narratorConn } = get();
      if (!world) return;

      // 1) 角色反应
      const sessionKey = get().sessionKey;
      const echoes = get().echoes; // 一一五二批：开局冻结值（续局=快照还原值），整局不变
      if (mode === 'system') {
        // 系统AI一次生成全部角色反应：先占位再回填
        const ids = cast.map((c) => ({ c, id: nid() }));
        set((s) => ({ log: [...s.log, ...ids.map(({ c, id }) => ({ id, role: 'char' as const, text: '', loading: true, aiId: c.aiId, name: c.name, color: c.color, avatar: c.avatar }))] }));
        const reactions = await genAllReactions(narratorConn, world, cast, get().log.filter((e) => !e.loading), sessionKey, echoes);
        set((s) => ({ log: s.log.map((e) => { const hit = ids.find((x) => x.id === e.id); return hit ? { ...e, text: reactions[hit.c.aiId] || cannedChar(), loading: false } : e; }) }));
      } else {
        // 各走各通道：并行发起，占位后按 id 回填
        const ids = cast.map((c) => ({ c, id: nid() }));
        set((s) => ({ log: [...s.log, ...ids.map(({ c, id }) => ({ id, role: 'char' as const, text: '', loading: true, aiId: c.aiId, name: c.name, color: c.color, avatar: c.avatar }))] }));
        const baseLog = get().log.filter((e) => !e.loading);
        await Promise.all(ids.map(async ({ c, id }) => {
          const r = await genOneReaction(c, world, baseLog, sessionKey, echoes[c.aiId] || '');
          set((s) => ({ log: s.log.map((e) => e.id === id ? { ...e, text: r, loading: false } : e) }));
        }));
      }
      if (get().phase !== 'playing') return;

      // 2) 世界旁白演变
      const sceneId = nid();
      set((s) => ({ log: [...s.log, { id: sceneId, role: 'scene', text: '', loading: true }] }));
      const ev = `玩家「${playerName()}」的行动：「${text.trim()}」。角色们已各自作出反应(见上)。请据此推进世界与场景。`;
      const sc = await narrate(get().narratorConn, world, cast, get().log.filter((e) => !e.loading), ev, SCENE_CANNED, sessionKey);
      set((s) => ({ log: s.log.map((e) => e.id === sceneId ? { ...e, text: sc, loading: false } : e), thinking: false }));
      saveSnapshot(get());
    })();
  },

  end: async (saveMemory) => {
    const st = get();
    set({ phase: 'ended' });
    clearSnapshot();
    if (!saveMemory || !st.world || st.cast.length === 0) return;
    const turns = st.log.filter((e) => e.role === 'you').length;
    if (turns < 1) return; // 没实际玩就不留记忆
    const stamp = Date.now();
    const others = (self: string) => st.cast.filter((c) => c.aiId !== self).map((c) => c.name).join('、');
    // 一一五三批：摘要带上收尾场景截段（最后一条旁白60字）——跑团一一五一有"第几幕"的故事实物痕迹，
    // 这里以前只有世界名+轮数的流水账，一一五二回读念不出"上次玩到哪"。零LLM，无旁白=该截段整体不出现。
    const lastScene = [...st.log].reverse().find((e) => e.role === 'scene' && !e.loading && e.text);
    const sceneBit = lastScene ? `，故事收在：${lastScene.text.replace(/\s+/g, ' ').trim().slice(0, 60)}` : '';
    for (const c of st.cast) {
      const mates = others(c.aiId);
      const content = `[${new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}] 和${playerName()}${mates ? '、还有' + mates : ''}一起进了「${st.world.name}」平行时空，一共${turns}轮${sceneBit}。`;
      gameMilestone(c.aiId, `parallel:${stamp}:${c.aiId}`, content, 2);
    }
  },

  reset: () => set({ phase: 'setup', world: null, mode: 'channels', cast: [], narratorConn: undefined, sessionKey: '', echoes: {}, log: [], turns: 0, thinking: false, err: null }),

  // 从存档续局：世界/模式/进度沿用，通道由页面重建后通过 begin 之外的方式塞回——这里只恢复非通道状态，
  // 通道在 resume 调用时无法重建(没 conn)，故 resume 只用于「读档回看+继续输入」，续局的通道由页面在调用前设置。
  resume: () => {
    const snap = loadSnapshot();
    if (!snap || !snap.log?.length) return false;
    // 八七〇批：存档不再带头像，按 aiId 从当前角色表回填（角色换过头像也跟上；老档带图仍兼容）
    const roleAvatar = new Map(useAppStore.getState().roles.map((r) => [r.id, r.avatar] as const));
    const avatarOf = (aiId: string) => roleAvatar.get(aiId) || undefined;
    // 重新分配递增 id，避免和新会话撞号
    const log = rehydrateAvatarById(snap.log.map((e) => ({ ...e, id: nid(), loading: false })), avatarOf);
    set({
      phase: 'playing', world: snap.world, mode: snap.mode, turns: snap.turns, log,
      cast: rehydrateAvatarById(snap.castMeta.map((m) => ({ ...m })), avatarOf), narratorConn: undefined, thinking: false, err: null,
      // 一一五一批：老档没存过钥匙就现发一把（桥接视作新线程，无害）
      sessionKey: snap.sessionKey || Date.now().toString(36),
      // 一一五二批：往局记忆原样还原、绝不重取（重取=续局 system 换字节，白白触发桥接轻装重建）
      echoes: snap.echoes || {},
    });
    return true;
  },
}));

/** 页面在续局/重连通道时，把重建好的 cast(带 conn)与旁白通道塞回 store。 */
export function rewireConns(cast: PwChar[], narratorConn?: Conn) {
  usePw.setState({ cast, narratorConn });
}
