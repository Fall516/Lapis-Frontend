import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { useArcade } from './arcadeStore';
import { memInsert, fetchGameEchoes, fetchGameRoleMemoryContexts } from '../utils/memoryService';
import { gameEchoLine, playerName } from '../utils/gameMilestone';
import { noteFreshExperience } from '../utils/freshExperience';
import { apiRelayEconomyFields, systemGameConn } from '../utils/gameAi';
import {
  genInvestigator, skillCheck, sanCheck, LEVEL_LABEL,
  type Investigator, type CheckResult, type SanResult,
} from '../utils/coc';
import { slimCastMeta, slimLogAvatars, rehydrateAvatarById } from '../utils/gameSnapshotSlim';
import { takeTranscriptWindow, isStatefulGameConn, renderGameTranscript } from '../utils/gameTranscriptWindow';
import { conversationKeyFor } from './chatStore';
import { ensurePendingGameActivityCheckpoint, fetchExplicitGameSessionEvidence, recordCheckpointedGameActivityEvents, stageCheckpointedGameActivityEvents, type MemoryEventInput } from '../utils/memoryV2';
import { explicitGameEvidenceQueryIsRelevant } from '../utils/gameEvidenceRecall';
import { buildCocTurnEvidenceRows } from '../utils/cocEvidence';
import { packColdContinuationBlocks } from '../utils/recentConversationContinuity';

// 克苏鲁的呼唤 · 守密人跑团 对局 store。
// 「一起玩」：你当调查员，某个角色(或系统AI)当守密人(KP)，还可以拉别的角色一起当调查员(AI队友)。
// **骰子全由 App 掷**(coc.ts)——玩家和 AI 队友的检定都是 App 掷的，KP/队友只拿到「掷骰结果/成功等级」去演剧情，
//  和猜数字里 App 攥着秘密数字同理：AI 骰不了假、也不会自说自话把你写死。
// KP 叙事保持独立；同行角色复用原私聊窗口。每轮只机械留一份有界原件（零模型、不进普通动态尾），
// 收场仍只给每个参与角色留一条长期摘要；明确追问原文/讲义时才按需点查，避免长团常驻撑爆额度。
// 参考开源 coc-kp-host 补齐的结构：①场景推进(四幕结构，KP按幕带节奏) ②玩家讲义(KP把书信/剪报写成【讲义】，App抽出来做成实物卡收藏) ③NPC队友自己有卡自己检定。
interface Conn { baseUrl: string; apiKey: string; model: string }
export const SYSTEM_KP_ID = '__system__'; // KP 选「系统AI」时的占位 id(不计入任何角色的游戏档案/记忆)
export interface KpRole { aiId: string; name: string; color?: string; avatar?: string; persona?: string; conn?: Conn }
// AI 队友调查员：一个角色 + 一张 App 生成的调查员卡，行动宣言走它自己的通道
export interface Companion { aiId: string; name: string; color?: string; avatar?: string; persona?: string; chatContext?: string; conversationKey?: string; conn?: Conn; inv: Investigator }
export { SCENARIOS, type Scenario } from '../utils/cocScenarios';
import type { Scenario } from '../utils/cocScenarios';

export type LogRole = 'kp' | 'you' | 'dice' | 'mate' | 'handout';
export interface LogEntry {
  id: number; role: LogRole; text: string; loading?: boolean;
  // mate 条目：宣言人的门面（aiId 供存档续局按当前角色表回填头像）；handout 条目：讲义标题放 name
  name?: string; color?: string; avatar?: string; aiId?: string;
}
export interface Handout { id: number; title: string; text: string }

interface CocState {
  phase: 'setup' | 'playing' | 'ended';
  kp: KpRole | null;
  scenario: Scenario | null;
  inv: Investigator | null;
  companions: Companion[];
  sessionKey: string;  // 每局标识：只给KP局窗、逐回合证据与局部水位；同行Provider始终使用角色原私聊钥匙
  // 一一五二批：开局一次性回读的各角色往局记忆(aiId→一行摘要)。begin 冻结、进存档、resume 原样还原，
  // 整局 system 字节稳定；不逐轮重查（读取侧统一记忆：对局既写记忆也读记忆，不再是只写不读的孤岛）。
  echoes: Record<string, string>;
  log: LogEntry[];
  handouts: Handout[]; // 收到过的所有讲义（可回看）
  turns: number;       // 玩家行动了几轮 → 决定当前幕
  thinking: boolean;
  err: string | null;
  checkpointBlockedRows: MemoryEventInput[];

  regenInv: (occupation?: string) => void;   // setup 阶段重掷调查员卡
  setScenario: (s: Scenario) => void;
  begin: (kp: KpRole, scenario: Scenario, inv: Investigator, companions: Companion[]) => void; // 开局→请KP开场
  act: (text: string) => void;                // 玩家自由行动 → KP 叙事 → AI队友各自宣言+检定 → KP 收拢
  roll: (skillName: string) => void;          // 技能检定：App掷d100 → KP叙事后果
  sanRoll: (lossSuccess: string, lossFail: string, reason: string) => void; // 理智检定
  end: (saveMemory: boolean) => Promise<void>;
  reset: () => void;
  resume: () => boolean;  // 尝试从 localStorage 续上一局(通道/人设由页面重建后经 rewireCocConns 塞回)
}

// 内置剧本种子已析出到 utils/cocScenarios.ts（一七〇二批，纯数据模块，上方转口保持旧导入不破）。

// ── 场景推进：四幕结构（学 coc-kp-host 的「场景索引/备团」思路，但轻量化——给 KP 的节奏指引，玩家只看到幕名）──
export const ACT_TITLES = ['引入', '调查', '深入', '高潮'] as const;
const ACT_GUIDES = [
  '现在是【第一幕·引入】：把调查员带进事件现场，交代异常氛围，埋下第一条线索，别急着掀底牌。',
  '现在是【第二幕·调查】：让线索彼此勾连、指向更深处；给一点阻碍与虚惊，若线索是书信/剪报/日记，用讲义形式给出。',
  '现在是【第三幕·深入】：真相的轮廓开始显形，危险实质逼近，代价升高；适时提示理智检定。',
  '现在是【第四幕·高潮】：把调查员逼到核心面前，摊牌、抉择、结局；给一个有余味的收场，别拖。',
];
const TURNS_PER_ACT = 3; // 玩家每行动3轮推进一幕（最多第四幕）
export function actIndexOf(turns: number): number { return Math.min(ACT_TITLES.length - 1, Math.floor(turns / TURNS_PER_ACT)); }

let _id = 1;
const nid = () => _id++;

// 无连接/失败时的兜底叙事——让任何通道(含纯订阅/纯CLI)都能玩，不至于开天窗。氛围话，别机械。
const CANNED = {
  open: '（雾气一样的沉默里，故事开始了。）你站在事件的入口，空气里有说不清的凉意。四下看看，你想先做什么？',
  act: '你的动作在寂静里荡开一圈回响。周遭似乎有什么被惊动了，但一时看不真切——再往前一步，还是先停下听听？',
  critical: '意料之外的顺利，你抓住了一个别人都会错过的细节，它像钥匙一样卡进了谜题。',
  extreme: '你做得极为漂亮，眼前豁然清晰了几分。',
  hard: '有些吃力，但你到底还是弄明白了要紧的地方。',
  regular: '还算顺利，你得到了想要的。',
  fail: '这一下没能如愿，情况没往好里走，你得另想办法。',
  fumble: '糟糕——不但没成，还惹出了新的麻烦，某种注意力落到了你身上。',
  sanOk: '一阵眩晕掠过，你死死攥住理智，把翻涌的恐惧压了回去。',
  sanBad: '有什么东西在你脑子里裂开了一道缝，冷汗涔涔——你需要缓一缓才能继续。',
  insane: '世界扭曲了几秒，你听见不存在的低语，手抖得握不住东西……这段记忆你以后大概不愿再想起。',
  mates: '一行人各自忙碌了一阵，收获与虚惊参半，夜色沉了一分。',
};
// 队友无连接时的兜底宣言（配一个随机常用技能，让 App 照样掷骰、故事照样走）
const MATE_CANNED: { text: string; skill: string }[] = [
  { text: '我跟在后面，警惕地扫视四周的动静。', skill: '侦查' },
  { text: '我屏住呼吸，仔细听有没有不对劲的声音。', skill: '聆听' },
  { text: '我压低身子，悄悄靠近查探。', skill: '潜行' },
  { text: '我观察在场人的神色，看谁在撒谎。', skill: '心理学' },
];

// 一一五一批·稳定前缀纪律（缓存文档①）：调查员的「身份」（开局即定死）与「现状」（SAN/HP 随时在变）
// 拆成两句——身份进 system（整局逐字不变，订阅桥接才能 resume 续线程、中转站才吃前缀缓存），
// 现状与随幕变的节奏指引全部挪进每轮 user。改反=系统指纹每轮变，桥接每轮轻装重建，钥匙白带。
function invIdentity(inv: Investigator): string {
  return `${inv.name}（${inv.occupation}，${inv.age}岁）`;
}
function invLive(inv: Investigator): string {
  return `${inv.name}：理智SAN ${inv.san}/${inv.sanMax}、生命HP ${inv.hp}/${inv.hpMax}`;
}

// 一一五二批：echo=开局冻结的这名角色往局记忆一行（空=不注入），整局逐字不变，不破坏 system 稳定。
function kpSystem(kp: KpRole, scenario: Scenario, inv: Investigator, companions: Companion[], echo: string): string {
  const voice = kp.aiId !== SYSTEM_KP_ID && kp.persona ? `关于你：${kp.persona.slice(0, 2400)}` : '';
  const party = companions.length
    ? `同行的还有${companions.length}位调查员（由他们各自决定行动）：${companions.map((c) => invIdentity(c.inv)).join('；')}。`
    : '';
  return [
    `你是这局桌面跑团《克苏鲁的呼唤》的守密人(KP)${kp.aiId === SYSTEM_KP_ID ? '' : '，' + kp.name}。你在主持一场悬疑恐怖的一次性冒险。`,
    voice,
    kp.aiId === SYSTEM_KP_ID ? '' : gameEchoLine(echo),
    '怎么带团：',
    '· 骰子由系统掷、不是你。系统会把「掷骰结果/成功等级」告诉你，你只负责把结果演成剧情——大成功给惊喜，大失败给代价；失败别直接把调查员写死，而是加深困境、逼出选择。',
    '· 需要检定时，在叙述里自然点一句「这里可以做一次XX检定（如侦查/聆听/话术/闪避）」，让玩家自己去掷，别替他掷、别报具体数字。',
    '· 遇到超自然/血腥/精神冲击的场面，提示「这需要一次理智检定」。',
    '· 当调查员拿到书信、剪报、日记、铭文这类**可以读的文字线索**时，把它单独写出来：以「【讲义】标题｜正文」起一段（【讲义】开头独占一段），正文用线索原文的口吻。一次最多一份讲义，没有就不给。',
    companions.length ? '· 多名调查员同行：叙事时照顾到每个人的存在；他们的行动与检定结果由系统转告你，把大家的这一轮收拢成一段整体推进。若他们分头行动，分开交代各处见闻、别把彼此不在场的信息串给对方。' : '',
    '· 每轮消息开头会告诉你当前的幕节奏与调查员现状（SAN/HP），按它把控节奏与氛围。',
    '· 每次只讲 3~6 句，画面感强、留一个能行动的钩子，别一口气把整个故事讲完。',
    `你的玩家在这局里玩的调查员：${invIdentity(inv)}。`,
    party,
    `剧本背景：${scenario.seed}`,
  ].filter(Boolean).join('\n');
}

// 通用一次性补全（对局内所有 LLM 调用走这一个口）
// 一一五一批：补 conversationKey（一〇九〇批漫游同型病）——relay-complete 从九七批就转发它给订阅桥接
// 续会话（resume 只发本轮新消息，省 codex ~7.3k 开线程税+整包 system 重发）；配合上面的稳定 system
// 拆分整局才吃得到。不认 metadata 的中转站由 relay-complete 既有"去 metadata 重试"兜底，行为零变化。
interface CompanionRelayOptions {
  roleId: string;
  checkpointRows: MemoryEventInput[];
  coldContinuation: string;
  checkpointPermit?: string;
  deferRotation?: boolean;
}

let cocEvidenceWriteTail: Promise<boolean> = Promise.resolve(true);
function queueCocEvidence(rows: MemoryEventInput[], alreadyStaged = false): Promise<boolean> {
  const next = cocEvidenceWriteTail.catch(() => false).then(() => rows.length
    ? recordCheckpointedGameActivityEvents(rows, { alreadyStaged })
    : true);
  cocEvidenceWriteTail = next;
  return next;
}

// IDB 首次stage失败后，所有下一步动作都先重试上一整轮。成功前既不调用模型，也不写新快照；
// 成功后只把已durable的本地账交给后台远端核验，再恢复用户原动作。
function retryBlockedCocCheckpoint(set: any, get: () => CocState, resumeAction: () => void): boolean {
  const rows = get().checkpointBlockedRows;
  if (!rows.length) return false;
  set({ thinking: true, err: '正在先修复上一轮的本机剧情原件保护账；修复成功后再继续。' });
  void (async () => {
    const staged = await stageCheckpointedGameActivityEvents(rows);
    if (!staged) {
      set({ thinking: false, err: '上一轮剧情原件仍未写入本机保护账；没有开始新一轮，也没有覆盖续局快照。' });
      return;
    }
    void queueCocEvidence(rows, true);
    set({ checkpointBlockedRows: [], thinking: false, err: null });
    resumeAction();
  })();
  return true;
}

async function relayOnce(
  conn: Conn,
  aiId: string | undefined,
  system: string,
  user: string,
  maxTokens: number,
  conversationKey?: string,
  companion?: CompanionRelayOptions,
): Promise<{ text: string | null; code?: string }> {
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, system,
        purpose: companion ? 'coc-companion' : 'game-background',
        ...apiRelayEconomyFields(conn),
        ...(companion ? {
          roleId: companion.roleId,
          origin: 'coc', trigger: 'user', rebuildCheckpoint: companion.deferRotation !== true,
          coldContinuation: companion.coldContinuation,
          ...(companion.checkpointPermit ? { rotationCheckpointPermit: companion.checkpointPermit } : {}),
          ...(companion.deferRotation ? { companionDeferRotation: true } : {}),
        } : {}),
        ...(conversationKey ? { conversationKey } : {}),
        messages: [{ role: 'user', content: user }], maxTokens,
      }),
      // 同行走原角色窗，必须比服务器订阅桥接95秒闸更耐心；否则浏览器先超时给canned，后台成功却
      // 已推进原窗，用户看不见的隐藏轮会污染私聊连续性。KP仍保持原30秒行为。
      relayTimeoutMs: companion ? 105000 : 30000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const code = String(res?.code || '');
      const permit = String(res?.checkpointPermit || '');
      if (companion && !companion.checkpointPermit && code === 'rotation-checkpoint-required' && /^[0-9a-f-]{36}$/i.test(permit)) {
        await cocEvidenceWriteTail.catch(() => false);
        const saved = await ensurePendingGameActivityCheckpoint(companion.roleId, companion.checkpointRows, { forceProbe: true });
        if (!saved) return relayOnce(conn, aiId, system, user, maxTokens, conversationKey, { ...companion, checkpointPermit: permit, deferRotation: true });
        return relayOnce(conn, aiId, system, user, maxTokens, conversationKey, { ...companion, checkpointPermit: permit });
      }
      return { text: null, code };
    }
    const u = res?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    const text = String(res?.text || '').trim();
    return { text: text || null };
  } catch { return { text: null }; }
}

function transcriptOf(recentLog: LogEntry[], n = 10, currentPlayerEntryId?: number): string {
  const recent = recentLog.slice(-n);
  return renderGameTranscript(recent, (e) => {
    if (e.role === 'kp') return `KP：${e.text}`;
    if (e.role === 'you') return `调查员：${e.text}`;
    if (e.role === 'mate') return `${e.name || '队友'}：${e.text}`;
    if (e.role === 'handout') return `【讲义】${e.name || ''}：${e.text}`;
    return `系统：${e.text}`;
  }, (e) => e.role === 'you' && currentPlayerEntryId != null && e.id === currentPlayerEntryId);
}

// 从 KP 叙事里抽出【讲义】块（学 coc-kp-host 的玩家讲义：讲义变成游戏内实物卡，可收藏回看）
function extractHandouts(text: string): { body: string; handouts: { title: string; text: string }[] } {
  const handouts: { title: string; text: string }[] = [];
  // 段落级切：【讲义】标题｜正文（正文到空行/文末）
  const body = text.replace(/【讲义】\s*([^\n｜|：:]{1,24})[｜|：:]?\s*([\s\S]*?)(?=\n\s*\n|$)/g, (_m, t, c) => {
    const title = String(t).trim() || '无名讲义';
    const content = String(c).trim();
    if (content) handouts.push({ title, text: content });
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { body: body || text.trim(), handouts };
}

// 请 KP 就「刚发生的事件」推进一段叙事。失败/无连接 → 兜底话。产出讲义时顺手入册。
// 幕节奏指引与 SAN/HP 现状在这里进 user（system 整局稳定，见 kpSystem 头注）。
async function kpNarrate(kp: KpRole, scenario: Scenario, inv: Investigator, companions: Companion[], turns: number, recentLog: LogEntry[], event: string, canned: string, sessionKey: string, echo: string, checkpointRows: MemoryEventInput[] = []): Promise<{ text: string; handouts: { title: string; text: string }[] }> {
  if (!kp.conn || !kp.conn.baseUrl || !kp.conn.apiKey) return { text: canned, handouts: [] };
  // 一三六一批·有界化：订阅桥接线程自己记得之前每一轮，「目前进展」只带线程没看过的新增条目
  // （保底4条兜线程被悄悄重建）；中转站无状态，照旧整窗重发。成功才 commit 水位，失败下轮补发。
  const roleKp = kp.aiId !== SYSTEM_KP_ID;
  const convKey = roleKp ? conversationKeyFor(kp.aiId, null) : `bg:coc-kp:${kp.aiId}:${sessionKey}`;
  const win = takeTranscriptWindow(recentLog, { key: convKey, stateful: isStatefulGameConn(kp.conn) });
  const transcript = transcriptOf(win.window);
  const deliveredIds = new Set(win.window.map((entry) => entry.id));
  const olderStory = recentLog.filter((entry) => !deliveredIds.has(entry.id));
  const coldContinuation = packColdContinuationBlocks([
    echo ? { label: '你自己保存的往局记忆', text: echo } : null,
    olderStory.length ? { label: '本轮提示未重复携带的较早剧情原件', text: transcriptOf(olderStory, 24).slice(-6000) } : null,
  ]);
  const live = [invLive(inv), ...companions.map((c) => invLive(c.inv))].join('；');
  const user = `【本幕节奏】${ACT_GUIDES[actIndexOf(turns)]}\n【调查员现状】${live}\n${transcript ? '\n【目前进展】\n' + transcript + '\n' : ''}\n【刚发生】${event}\n\n请你作为守密人，接着往下描写与推进。`;
  const kpContract = kpSystem(kp, scenario, inv, companions, echo);
  const { text } = await relayOnce(
    kp.conn,
    kp.aiId === SYSTEM_KP_ID ? undefined : kp.aiId,
    roleKp ? '（角色原私聊 system 由服务端会话连续性保险丝提供。）' : kpContract,
    roleKp ? `【当前活动·COC守密人】\n${kpContract}\n\n${user}` : user,
    450,
    convKey,
    roleKp ? { roleId: kp.aiId, checkpointRows, coldContinuation } : undefined,
  );
  if (!text) return { text: canned, handouts: [] };
  win.commit();
  const ex = extractHandouts(text);
  return { text: ex.body, handouts: ex.handouts };
}

// AI 队友的行动宣言：走它自己的角色通道，末行「检定：技能名/无」由 App 解析后代掷。无连接→兜底宣言+随机技能。
// system 只留开局定死的（身份/技能表/规则）；SAN/HP 现状进 user（稳定前缀纪律，同 kpSystem）。
async function mateDeclare(c: Companion, scenario: Scenario, recentLog: LogEntry[], sessionKey: string, echo: string, memoryContext: string, checkpointRows: MemoryEventInput[], currentUserEntryId?: number): Promise<{ text: string; skill: string | null }> {
  const fallback = MATE_CANNED[Math.floor(Math.random() * MATE_CANNED.length)];
  const skillList = Object.keys(c.inv.skills).join('、');
  if (!c.conn || !c.conn.baseUrl || !c.conn.apiKey) return { text: fallback.text, skill: fallback.skill };
  const conversationKey = String(c.conversationKey || '').trim();
  if (!conversationKey) return { text: '（还没有可恢复的原私聊窗口；这一轮没有另开角色窗口。）', skill: null };
  const system = '（角色原私聊 system 由服务端会话连续性保险丝提供。）';
  const activity = [
    '【当前活动·COC同行（只作用于这一轮，不替换你的身份、关系或记忆）】',
    `你仍是原私聊里的同一个${c.name}，正和朋友「${playerName()}」一起跑《克苏鲁的呼唤》；你在本局扮演的调查员是${invIdentity(c.inv)}。`,
    c.chatContext ? `进入跑团前你们刚聊到：${c.chatContext}` : '',
    gameEchoLine(echo),
    '现在轮到你行动。用 1~3 句第一人称宣言你这一轮做什么（别替守密人描写结果、别报骰点）。',
    `如果你的行动需要技能检定，在最后单独一行写「检定：技能名」（技能名只能从这里选：${skillList}）；不需要就写「检定：无」。骰子由系统替你掷。`,
    `剧本背景：${scenario.seed}`,
  ].filter(Boolean).join('\n');
  // 局内水位账可按局隔离；Provider conversationKey 必须始终是角色私聊正本。
  const ledgerKey = `coc-mate-ledger:${c.aiId}:${sessionKey}:${conversationKey}`;
  const win = takeTranscriptWindow(recentLog, { key: ledgerKey, stateful: isStatefulGameConn(c.conn), max: 10, min: 4 });
  const memoryBlock = memoryContext ? `\n【这轮从你自己的长期记忆中想起】\n${memoryContext}` : '';
  const user = `${activity}\n\n【目前进展】\n${transcriptOf(win.window, 10, currentUserEntryId)}${memoryBlock}\n【你的现状】${invLive(c.inv)}\n\n轮到你了，${c.inv.name}。`;
  const deliveredIds = new Set(win.window.map((entry) => entry.id));
  const olderStory = recentLog.filter((entry) => !deliveredIds.has(entry.id));
  const coldContinuation = packColdContinuationBlocks([
    c.chatContext ? { label: '进入跑团前的私聊衔接', text: c.chatContext } : null,
    echo ? { label: '你自己保存的往局记忆', text: echo } : null,
    olderStory.length ? { label: '本轮提示未重复携带的较早剧情原件', text: transcriptOf(olderStory, 24).slice(-6000) } : null,
  ]);
  const result = await relayOnce(c.conn, c.aiId, system, user, 200, conversationKey, { roleId: c.aiId, checkpointRows, coldContinuation });
  const text = result.text;
  if (!text && result.code === 'role-session-continuity-blocked') return { text: '（原私聊窗口暂时不可恢复；这一轮没有调用角色模型，也没有新建窗口。）', skill: null };
  if (!text) return { text: fallback.text, skill: fallback.skill };
  win.commit();
  // 解析末尾「检定：XX」
  let skill: string | null = null;
  const body = text.replace(/\n?\s*检定[：:]\s*([^\n]{0,16})\s*$/, (_m, s) => {
    const name = String(s).trim();
    if (name && name !== '无' && c.inv.skills[name] != null) skill = name;
    return '';
  }).trim();
  return { text: body || fallback.text, skill };
}

// 一轮里 AI 队友依次宣言→App 掷骰→KP 把大家的动静收拢成一段。全程追加到 log。
function participantIdsOf(state: CocState): string[] {
  return [...new Set([...(state.kp && state.kp.aiId !== SYSTEM_KP_ID ? [state.kp.aiId] : []), ...state.companions.map((c) => c.aiId)].filter(Boolean))];
}

function cocEvidenceRows(state: CocState, entries: LogEntry[], turn = state.turns): MemoryEventInput[] {
  if (!state.scenario || !state.sessionKey) return [];
  return buildCocTurnEvidenceRows({
    scenarioId: state.scenario.title,
    scenarioTitle: state.scenario.title,
    sessionKey: state.sessionKey,
    turn,
    playerName: playerName(),
    participantAiIds: participantIdsOf(state),
    entries,
  });
}

async function runMatesRound(get: () => CocState, set: (fn: (s: CocState) => Partial<CocState>) => void, turnStartId: number) {
  const st0 = get();
  const { kp, scenario, inv, companions, sessionKey, echoes } = st0;
  if (!kp || !scenario || !inv || companions.length === 0) return;
  const recallQuery = transcriptOf(st0.log.filter((e) => !e.loading), 12).slice(-1200);
  const explicitEntry = [...st0.log].reverse().find((entry) => entry.id >= turnStartId && entry.role === 'you');
  const explicitQuery = explicitEntry?.text || '';
  const wantsEvidence = explicitGameEvidenceQueryIsRelevant(explicitQuery);
  const [memoriesRaw, evidencePairs] = await Promise.all([
    fetchGameRoleMemoryContexts(companions.map((c) => c.aiId), recallQuery).catch(() => ({})),
    wantsEvidence
      ? Promise.all(companions.map(async (c) => [c.aiId, await fetchExplicitGameSessionEvidence(c.aiId, explicitQuery, 'coc_turn', sessionKey, 3)] as const))
      : Promise.resolve([] as Array<readonly [string, Awaited<ReturnType<typeof fetchExplicitGameSessionEvidence>>]>),
  ]);
  const memories = memoriesRaw as Record<string, string>;
  const evidenceByRole = Object.fromEntries(evidencePairs.map(([aiId, rows]) => [aiId, rows.length ? `【本局按需查到的逐回合原件】\n${rows.map((row) => `- [${row.sourceRef}] ${row.excerpt}`).join('\n')}\n【/本局按需查到的逐回合原件】` : ''])) as Record<string, string>;
  const results: string[] = [];
  for (const c of companions) {
    const st = get();
    if (st.phase !== 'playing') return;
    const mateId = nid();
    set((s) => ({ log: [...s.log, { id: mateId, role: 'mate', text: '', name: c.inv.name + '·' + c.name, color: c.color, avatar: c.avatar, aiId: c.aiId, loading: true }] }));
    const currentEntries = get().log.filter((e) => !e.loading && e.id >= turnStartId);
    const roleMemory = [memories[c.aiId] || '', evidenceByRole[c.aiId] || ''].filter(Boolean).join('\n');
    const d = await mateDeclare(c, scenario, get().log.filter((e) => !e.loading), sessionKey, echoes[c.aiId] || '', roleMemory, cocEvidenceRows(get(), currentEntries), explicitEntry?.id);
    set((s) => ({ log: s.log.map((e) => e.id === mateId ? { ...e, text: d.text, loading: false } : e) }));
    let line = `${c.inv.name}（${c.name}的调查员）宣言：「${d.text}」`;
    if (d.skill) {
      const sv = c.inv.skills[d.skill] ?? 20;
      const r: CheckResult = skillCheck(d.skill, sv);
      const label = LEVEL_LABEL[r.level];
      set((s) => ({ log: [...s.log, { id: nid(), role: 'dice', text: `🎲 ${c.inv.name}的${d.skill}检定：D100=${r.roll}（技能${sv}）→ ${label}` }] }));
      line += `，${d.skill}检定 D100=${r.roll}（技能${sv}）→【${label}】`;
    }
    results.push(line);
  }
  // KP 把队友们的这一轮收拢
  const kpId = nid();
  set((s) => ({ log: [...s.log, { id: kpId, role: 'kp', text: '', loading: true }] }));
  const ev = `其余调查员这一轮的行动与检定结果：\n${results.join('\n')}\n请把这些收拢成一段整体推进（谁有收获、谁遇到麻烦），保持节奏。`;
  const st1 = get();
  const checkpointRows = cocEvidenceRows(st1, st1.log.filter((e) => !e.loading && e.id >= turnStartId), st1.turns);
  const out = await kpNarrate(kp, scenario, inv, companions, st1.turns, st1.log.filter((e) => !e.loading), ev, CANNED.mates, sessionKey, echoes[kp.aiId] || '', checkpointRows);
  set((s) => ({
    log: [
      ...s.log.map((e) => e.id === kpId ? { ...e, text: out.text, loading: false } : e),
      ...out.handouts.map((h) => ({ id: nid(), role: 'handout' as const, text: h.text, name: h.title })),
    ],
    handouts: [...s.handouts, ...out.handouts.map((h) => ({ id: nid(), title: h.title, text: h.text }))],
  }));
}

// KP 叙事 + 讲义入账 + （有队友时）追一轮队友回合，最后收 thinking。
function narrateThen(set: any, get: () => CocState, kpId: number, event: string, canned: string, invOverride?: Investigator, currentPlayerEntryId?: number) {
  const st = get();
  const { kp, scenario, companions } = st;
  const inv = invOverride || st.inv;
  if (!kp || !scenario || !inv) return;
  void (async () => {
    const checkpointRows = cocEvidenceRows(st, st.log.filter((e) => !e.loading && e.id >= (currentPlayerEntryId ?? kpId - 1)), st.turns);
    const out = await kpNarrate(kp, scenario, inv, companions, st.turns, st.log.filter((e) => !e.loading), event, canned, st.sessionKey, st.echoes[kp.aiId] || '', checkpointRows);
    set((s: CocState) => ({
      log: [
        ...s.log.map((e) => e.id === kpId ? { ...e, text: out.text, loading: false } : e),
        ...out.handouts.map((h) => ({ id: nid(), role: 'handout' as const, text: h.text, name: h.title })),
      ],
      handouts: [...s.handouts, ...out.handouts.map((h) => ({ id: nid(), title: h.title, text: h.text }))],
    }));
    if (get().companions.length > 0 && get().phase === 'playing') {
      await runMatesRound(get, set, currentPlayerEntryId ?? kpId - 1);
    }
    const completed = get();
    const evidenceRows = cocEvidenceRows(completed, completed.log.filter((e) => !e.loading && e.id >= kpId - 1));
    // 八三〇：只等本机 pending 的 IDB 事务真正提交，再宣布本轮完成/写续局快照；远端写入与逐字
    // 读回继续走串行后台，不让网络延迟卡住游戏。若本机存储失败，保留旧快照并明确报错。
    const staged = await stageCheckpointedGameActivityEvents(evidenceRows);
    if (staged) void queueCocEvidence(evidenceRows, true);
    set(() => ({
      thinking: false,
      checkpointBlockedRows: staged ? [] : evidenceRows,
      ...(!staged ? { err: '这轮剧情原件暂时没有写入本机保护账；已保留上一份续局快照，稍后会自动重试。' } : {}),
    }));
    if (staged) saveSnapshot(get()); // 每轮尘埃落定存一次——切后台被杀/误刷新都能从这轮续
  })();
}

// ── localStorage 存档(coc-session-v1)：九七一批补上跑团的续局——姊妹游戏(平行时空/故事卡)早有存档，
// 跑团一局几小时却全在内存里，切后台被杀/误刷新/离开页面(卸载即 reset)就全丢。
// 只存能重建的元信息：调查员卡与队友卡(App 掷骰离不开的技能数值)、讲义册、幕进度；
// 不存 apiKey/persona——续局时页面按当前角色表重建通道。头像沿用九七〇批约定：
// 落盘剥掉、续局按 aiId 回填，杜绝 base64 撑爆 5MB 配额的静默丢档。
const SAVE_KEY = 'coc-session-v1';
interface CocSnapshot {
  scenario: Scenario; inv: Investigator; turns: number;
  log: LogEntry[]; handouts: Handout[];
  kpMeta: { aiId: string; name: string; color?: string };
  companionsMeta: { aiId: string; name: string; color?: string; chatContext?: string; inv: Investigator }[];
  sessionKey?: string; // 续局续用同一局标识：KP可续局窗，同行只用它定位证据/水位，不拿它另开角色线程
  echoes?: Record<string, string>; // 一一五二批：开局冻结的往局记忆——续局原样还原不重取，system 字节零抖动
}
function saveSnapshot(s: CocState) {
  try {
    if (s.phase !== 'playing' || !s.kp || !s.scenario || !s.inv) return;
    const snap: CocSnapshot = {
      scenario: s.scenario, inv: s.inv, turns: s.turns,
      log: slimLogAvatars(s.log.filter((e) => !e.loading).slice(-50)),
      handouts: s.handouts.slice(-30),
      kpMeta: slimCastMeta([s.kp])[0],
      companionsMeta: s.companions.map((c) => ({ ...slimCastMeta([c])[0], chatContext: String(c.chatContext || ''), inv: c.inv })),
      sessionKey: s.sessionKey || undefined,
      echoes: Object.keys(s.echoes || {}).length ? s.echoes : undefined,
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(snap));
  } catch { /* 隐私模式写不进就算了 */ }
}
function loadSnapshot(): CocSnapshot | null {
  try { const raw = localStorage.getItem(SAVE_KEY); return raw ? JSON.parse(raw) as CocSnapshot : null; } catch { return null; }
}
function clearSnapshot() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } }

/** 有没有一局能续。给页面判断是否显示「继续上一局」。 */
export function hasSavedCocGame(): boolean {
  const s = loadSnapshot();
  return !!(s && s.log?.length && s.inv && s.scenario && s.kpMeta);
}

export const useCoc = create<CocState>((set, get) => ({
  phase: 'setup', kp: null, scenario: null, inv: null, companions: [], sessionKey: '', echoes: {}, log: [], handouts: [], turns: 0, thinking: false, err: null, checkpointBlockedRows: [],

  regenInv: (occupation) => set({ inv: genInvestigator(occupation ? { occupation } : undefined) }),
  setScenario: (s) => set({ scenario: s }),

  begin: (kp, scenario, inv, companions) => {
    const A = useArcade.getState();
    if (kp.aiId !== SYSTEM_KP_ID) A.recordPlay(kp.aiId, 'coc');
    for (const c of companions) A.recordPlay(c.aiId, 'coc');
    const sessionKey = Date.now().toString(36); // 一一五一批：开局发一把钥匙，整局(含续局)共用
    set({ phase: 'playing', kp, scenario, inv, companions, sessionKey, echoes: {}, log: [], handouts: [], turns: 0, thinking: true, err: null, checkpointBlockedRows: [] });
    const openId = nid();
    set((s) => ({ log: [...s.log, { id: openId, role: 'kp', text: '', loading: true }] }));
    const who = companions.length ? `把调查员「${inv.name}」和同伴（${companions.map((c) => c.inv.name).join('、')}）一起带进这个故事` : `把调查员「${inv.name}」带进这个故事`;
    void (async () => {
      // 一一五二批：先一次性回读各角色的往局记忆并冻进 state（快照同存）——必须在首次LLM调用前就位，
      // 整局 system 才字节稳定（2.5秒闸，拿不到=这局不带；开场本就在转菊花，感知不到这一小步）。
      const echoes = await fetchGameEchoes([...(kp.aiId !== SYSTEM_KP_ID ? [kp.aiId] : []), ...companions.map((c) => c.aiId)]);
      if (get().sessionKey !== sessionKey) return; // 等待期间已重置/换局
      set({ echoes });
      const out = await kpNarrate(kp, scenario, inv, companions, 0, [], `开场：${who}，给出场景和第一个钩子。`, CANNED.open, sessionKey, echoes[kp.aiId] || '');
      set((s) => ({
        log: [
          ...s.log.map((e) => e.id === openId ? { ...e, text: out.text, loading: false } : e),
          ...out.handouts.map((h) => ({ id: nid(), role: 'handout' as const, text: h.text, name: h.title })),
        ],
        handouts: [...s.handouts, ...out.handouts.map((h) => ({ id: nid(), title: h.title, text: h.text }))],
      }));
      const completed = get();
      const evidenceRows = cocEvidenceRows(completed, completed.log.filter((e) => !e.loading), 0);
      const staged = await stageCheckpointedGameActivityEvents(evidenceRows);
      if (staged) void queueCocEvidence(evidenceRows, true);
      set({
        thinking: false,
        checkpointBlockedRows: staged ? [] : evidenceRows,
        ...(!staged ? { err: '开场剧情原件暂时没有写入本机保护账；已保留上一份续局快照，稍后会自动重试。' } : {}),
      });
      if (staged) saveSnapshot(get());
    })();
  },

  act: (text) => {
    const st = get();
    if (st.phase !== 'playing' || st.thinking || !text.trim()) return;
    if (retryBlockedCocCheckpoint(set, get, () => get().act(text))) return;
    const youEntry: LogEntry = { id: nid(), role: 'you', text: text.trim() };
    const kpId = nid();
    set({ log: [...st.log, youEntry, { id: kpId, role: 'kp', text: '', loading: true }], turns: st.turns + 1, thinking: true, err: null });
    narrateThen(set, get, kpId, `你的玩家（调查员${st.inv?.name}）的行动：「${text.trim()}」。描写结果并推进（若需要检定就在话里点出来）。`, CANNED.act, undefined, youEntry.id);
  },

  roll: (skillName) => {
    const st = get();
    if (st.phase !== 'playing' || st.thinking) return;
    if (retryBlockedCocCheckpoint(set, get, () => get().roll(skillName))) return;
    const { inv } = st;
    if (!inv) return;
    const skill = inv.skills[skillName] ?? 0;
    const c: CheckResult = skillCheck(skillName, skill);
    const label = LEVEL_LABEL[c.level];
    const diceEntry: LogEntry = { id: nid(), role: 'dice', text: `🎲 ${skillName}检定：D100=${c.roll}（技能${skill}）→ ${label}` };
    const kpId = nid();
    set({ log: [...st.log, diceEntry, { id: kpId, role: 'kp', text: '', loading: true }], turns: st.turns + 1, thinking: true, err: null });
    const canned = CANNED[c.level] || CANNED.regular;
    narrateThen(set, get, kpId, `你的玩家（调查员${inv.name}）做了「${skillName}」检定，系统掷出 D100=${c.roll}（技能值${skill}），结果【${label}】。据此描写后果并推进。`, canned);
  },

  sanRoll: (lossSuccess, lossFail, reason) => {
    const st = get();
    if (st.phase !== 'playing' || st.thinking) return;
    if (retryBlockedCocCheckpoint(set, get, () => get().sanRoll(lossSuccess, lossFail, reason))) return;
    const { inv } = st;
    if (!inv) return;
    const r: SanResult = sanCheck(inv.san, lossSuccess, lossFail);
    const newInv = { ...inv, san: r.newSan };
    const diceEntry: LogEntry = { id: nid(), role: 'dice', text: `🧠 理智检定：D100=${r.roll}（SAN ${inv.san}）→ ${r.success ? '成功' : '失败'}，损失 ${r.loss} 点，SAN ${inv.san}→${r.newSan}${r.insane ? '（陷入短暂疯狂）' : ''}` };
    const kpId = nid();
    set({ inv: newInv, log: [...st.log, diceEntry, { id: kpId, role: 'kp', text: '', loading: true }], turns: st.turns + 1, thinking: true, err: null });
    const canned = r.insane ? CANNED.insane : r.success ? CANNED.sanOk : CANNED.sanBad;
    const event = `你的玩家（调查员${inv.name}）理智检定（诱因：${reason}）：系统掷出 D100=${r.roll}，当前SAN ${inv.san}，${r.success ? '成功' : '失败'}，损失 ${r.loss} 点，现在SAN ${r.newSan}。${r.insane ? '损失较大，调查员陷入短暂的精神失常——请描写这段疯狂/幻觉，但别让他死。' : ''}请描写。`;
    narrateThen(set, get, kpId, event, canned, newInv);
  },

  end: async (saveMemory) => {
    let st = get();
    if (st.checkpointBlockedRows.length) {
      set({ thinking: true, err: '正在先保存尚未落入本机保护账的最后一轮原件。' });
      const staged = await stageCheckpointedGameActivityEvents(st.checkpointBlockedRows);
      if (!staged) {
        set({ thinking: false, err: '最后一轮原件仍未写入本机保护账；本次没有结束对局或清除续局快照。' });
        return;
      }
      void queueCocEvidence(st.checkpointBlockedRows, true);
      set({ checkpointBlockedRows: [], thinking: false, err: null });
      st = get();
    }
    set({ phase: 'ended' });
    clearSnapshot(); // 正式收场才清档；中途离开(reset)不清，留给「继续上一局」
    const A = useArcade.getState();
    const partIds = [...(st.kp && st.kp.aiId !== SYSTEM_KP_ID ? [st.kp.aiId] : []), ...st.companions.map((c) => c.aiId)];
    if (st.inv) {
      for (const id of partIds) {
        A.award(id, 'coc-survive');
        if (st.inv.san <= Math.floor(st.inv.sanMax * 0.6)) A.award(id, 'coc-madness'); // 理智崩落大半
      }
    }
    if (!saveMemory || !st.inv || !st.scenario || partIds.length === 0) return;
    // 收场给每个参与角色留一条摘要记忆(各一条，避免撑爆)。走统一记忆入口 memInsert(自带去重)。
    // 一一五一批·零模型补两针：①摘要带上讲义题名与走到第几幕(故事的实物痕迹，光有轮数/SAN像流水账)；
    // ②补 noteFreshExperience——游戏卡/平行时空走 gameMilestone 都有这条"下次聊天会主动提起"的分享欲总线，
    // 跑团以前裸 memInsert 漏了它=跑完团回聊天窗 TA 只会被动等检索命中(记忆孤岛缝，指令10)。
    const turns = st.log.filter((e) => e.role === 'you').length;
    const kpName = st.kp ? (st.kp.aiId === SYSTEM_KP_ID ? '系统AI' : st.kp.name) : '';
    const mates = st.companions;
    const stamp = Date.now();
    const actName = `第${['一', '二', '三', '四'][actIndexOf(st.turns)]}幕·${ACT_TITLES[actIndexOf(st.turns)]}`;
    const handoutBit = st.handouts.length
      ? `一路收到讲义${st.handouts.slice(0, 3).map((h) => `《${h.title}》`).join('')}${st.handouts.length > 3 ? `等${st.handouts.length}份` : ''}，`
      : '';
    for (const id of partIds) {
      const isKp = st.kp && st.kp.aiId === id;
      const my = mates.find((c) => c.aiId === id);
      const others = mates.filter((c) => c.aiId !== id).map((c) => `${c.name}(玩的是${c.inv.name})`).join('、');
      // 一一五三批：进度位（故事走到第X幕、N轮）前移到剧本名后——一一五二的开局往局回读每条截120字，
      // 原语序把最值钱的进度位排在句尾必被截掉；语料要素一字不减，只换先后。
      const content = isKp
        ? `我当守密人(KP)带了一局《克苏鲁的呼唤·${st.scenario.title}》，故事走到${actName}、一共${turns}轮。玩家玩的调查员是${st.inv.name}（${st.inv.occupation}）${others ? '，同行调查员还有' + others : ''}，${handoutBit}收场时玩家 SAN ${st.inv.san}/${st.inv.sanMax}、HP ${st.inv.hp}/${st.inv.hpMax}。`
        : `和大家跑了一局《克苏鲁的呼唤·${st.scenario.title}》（KP是${kpName}），故事走到${actName}、一共${turns}轮。我玩的调查员是${my?.inv.name || ''}（${my?.inv.occupation || ''}），玩家玩的是${st.inv.name}，${handoutBit}收场时我 SAN ${my?.inv.san}/${my?.inv.sanMax}。`;
      try {
        await memInsert(id, [{ ai_id: id, category: 'companion_game', content, importance: 2, archived: false, source_id: `coc:${stamp}:${id}` }]);
      } catch { /* 留不下记忆不影响收场 */ }
      try { noteFreshExperience(id, content.replace(/。$/, '')); } catch { /* 忽略 */ }
    }
  },

  reset: () => {
    const st = get();
    if (st.checkpointBlockedRows.length) {
      set({ thinking: true, err: '正在先保存尚未落入本机保护账的最后一轮原件。' });
      void (async () => {
        const staged = await stageCheckpointedGameActivityEvents(st.checkpointBlockedRows);
        if (!staged) {
          set({ thinking: false, err: '最后一轮原件仍未写入本机保护账；本次没有重置对局或清除续局快照。' });
          return;
        }
        void queueCocEvidence(st.checkpointBlockedRows, true);
        set({ checkpointBlockedRows: [], thinking: false, err: null });
        get().reset();
      })();
      return;
    }
    set({ phase: 'setup', kp: null, scenario: null, inv: null, companions: [], sessionKey: '', echoes: {}, log: [], handouts: [], turns: 0, thinking: false, err: null, checkpointBlockedRows: [] });
  },

  // 从存档续局：只恢复非通道状态(存档不带 apiKey/persona)；通道与人设由页面重建后经 rewireCocConns 塞回。
  resume: () => {
    const snap = loadSnapshot();
    if (!snap || !snap.log?.length || !snap.inv || !snap.scenario || !snap.kpMeta) return false;
    // 头像按 aiId 从当前角色表回填(角色换过头像也跟上；角色已删走 RoleAvatar 首字兜底；系统AI KP 本就无头像)
    const roleAvatar = new Map(useAppStore.getState().roles.map((r) => [r.id, r.avatar] as const));
    const avatarOf = (aiId: string) => roleAvatar.get(aiId) || undefined;
    // 重新分配递增 id，避免和新会话撞号
    const log = rehydrateAvatarById(snap.log.map((e) => ({ ...e, id: nid(), loading: false })), avatarOf);
    const kp = rehydrateAvatarById([{ ...snap.kpMeta }], avatarOf)[0] as KpRole;
    const companions = rehydrateAvatarById(snap.companionsMeta.map((m) => ({ ...m })), avatarOf) as Companion[];
    set({
      phase: 'playing', kp, scenario: snap.scenario, inv: snap.inv, companions,
      log, handouts: (snap.handouts || []).map((h) => ({ ...h, id: nid() })),
      turns: snap.turns, thinking: false, err: null,
      checkpointBlockedRows: [],
      // 老档没存过局标识就现发一把；只可能让KP建立新局窗，同行仍回各自原私聊窗口。
      sessionKey: snap.sessionKey || Date.now().toString(36),
      // 一一五二批：往局记忆原样还原、绝不重取——重取会让续局 system 换字节，白白触发桥接轻装重建；
      // 老档没这字段=空，注入行不出现，与当年开局的 system 字节同型。
      echoes: snap.echoes || {},
    });
    return true;
  },
}));

/** 页面在续局时，把按当前角色表重建好的 KP(带 conn/persona)与队友(各自通道)塞回 store。 */
export function rewireCocConns(kp: KpRole, companions: Companion[]) {
  useCoc.setState({ kp, companions });
}

/** 解析系统AI通道成对局用 Conn。给页面「系统AI当KP」用。 */
export function systemKpConn(): Conn | undefined {
  return systemGameConn() || undefined;
}
