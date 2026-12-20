// ===== 游戏里程碑记忆（⑤游戏没留记忆）=====
// 纯规则化本地生成一句中文、零 LLM 调用，走 memInsert(自带 source_id/内容/指纹三重去重)。
// 只在"有意义的节点"写：首次玩某游戏、钓到稀有新鱼、神秘种子开出 SSR/SP、第一次下班、塔防首次通关、
// 棋牌连胜刷纪录……绝不每局都写。文案是角色自己的经历(朴素事实句)，记进它自己的 ai_id 名下。
import { memInsert, fetchGameEchoes } from './memoryService';
import { useAppStore } from '../stores/appStore';
import { noteFreshExperience } from './freshExperience';
// 五二四〇B：统一进账挂在本文件两个既有咽喉（noteStreak=棋牌胜负、gameMilestone=有意义节点）。
// arcadeStore 与本文件互引属刻意（它引 firstPlayMilestone、我引钱包）——两边都只在函数体内
// 运行期取用，ESM 活绑定安全；谁也别改成模块顶层解构。
import { useArcade } from '../stores/arcadeStore';
import { drainGameEarn } from './gameEarn';

/** ta 的名字(用户档案里写了就用真名，没写就叫 ta)。 */
export function playerName(): string {
  try { return useAppStore.getState().userProfile?.name?.trim() || 'ta'; } catch { return 'ta'; }
}

const dateCn = () => new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });

/**
 * 写一条游戏里程碑记忆。key 全局唯一(进 source_id `gamems:`前缀)，同一里程碑只会留一次。
 * 后台 fire-and-forget，写不进也不影响游戏。
 */
export function gameMilestone(aiId: string, key: string, content: string, importance = 3): void {
  if (!aiId || !key || !content) return;
  // 五二四〇B：有意义的节点顺手进账 +3（本函数「绝不每局都写」的纪律天然防刷，另有日封顶兜底）
  try { const d = drainGameEarn(aiId, 'milestone'); if (d > 0) useArcade.getState().addCoins(aiId, d); } catch { /* 进账失败不挡记忆 */ }
  void memInsert(aiId, [{
    ai_id: aiId, category: 'companion_game', content, importance, archived: false,
    source_id: `gamems:${key}`,
  }]).catch(() => { /* 留不下也不影响玩 */ });
  // 里程碑比"玩了一局"更值得分享：盖掉普通新鲜经历，下次聊天 TA 会提这件更具体的事(零LLM)。
  try { noteFreshExperience(aiId, content.replace(/^\[[^\]]*\]\s*/, '').replace(/。$/, '')); } catch { /* 忽略 */ }
}

/**
 * 一一五二批·往局回忆行（读取侧统一记忆）：把 fetchGameEchoes 回读到的往局摘要拼成一行，
 * 进参演角色的 per-session system（开局冻结、整局字节稳定）。空回读=空串，注入行整个不出现，
 * 与老档/回读失败时的 system 字节同型。三桌游共用这一个模板，别各写各的措辞。
 */
export function gameEchoLine(echo: string): string {
  return echo ? `你们一起玩过的往局（你自己的记忆，可以自然提起，但别当成本局剧情）：${echo}` : '';
}

/**
 * 二七五〇批·按桶冻结的往局回忆（给桶线钥匙的轻游戏用：五子棋/21点）。
 * 这两家的桥接线程是 2 小时桶（2241），回忆行若每盘现查，盘与盘之间字节一变，
 * 桶内共用线程的前缀缓存就白攒了——所以回忆也按同一个桶冻结：桶内第一盘查一次
 * 存进 localStorage，同桶后续盘原字节复用（system 整桶稳定）；换桶自然换新。
 * 失败=空串（开局照常），空回忆也缓存（没记忆的账号不反复白查）。
 */
export const ECHO_BUCKET_MS = 2 * 3600 * 1000;
export async function bucketEcho(gameKey: string, aiId: string): Promise<string> {
  if (!aiId) return '';
  const bucket = Math.floor(Date.now() / ECHO_BUCKET_MS);
  const k = `pgy-echo-${gameKey}-${aiId}`;
  try {
    const j = JSON.parse(localStorage.getItem(k) || '');
    if (j && j.b === bucket && typeof j.e === 'string') return j.e;
  } catch { /* 没缓存/坏缓存就现查 */ }
  let echo = '';
  try { echo = (await fetchGameEchoes([aiId]))[aiId] || ''; } catch { /* 查不到=这桶不带回忆 */ }
  try { localStorage.setItem(k, JSON.stringify({ b: bucket, e: echo })); } catch { /* 隐私模式写不进就算了 */ }
  return echo;
}

/**
 * 二七九〇批：一局一取的往局回忆（局钥匙游戏用：生态瓶/塔防/做饭/打工人——每局一把新会话钥匙，
 * 开局取一次冻结进本局 system 即可，无需按桶缓存；生态瓶/塔防随存档存续，续局原样还原不重取）。
 * 失败=空串（2.5秒闸在 fetchGameEchoes 里），开局照常。
 */
export async function sessionEcho(aiId: string): Promise<string> {
  if (!aiId) return '';
  try { return (await fetchGameEchoes([aiId]))[aiId] || ''; } catch { return ''; }
}

// 各游戏 key → 给记忆文案用的中文名
export const GAME_LABEL: Record<string, string> = {
  'truth-dare': '真心话大冒险', fortune: '今日运势', dice: '骰子任务', qa: '今日问答',
  scenario: '情景扮演', 'turtle-soup': '海龟汤', 'word-chain': '成语接龙', quickfire: '快问快答', custom: '自定义互动',
  fishing: '一起钓鱼', farming: '真实农场', guess: '猜数字', towerdef: '字里塔防',
  coc: '克苏鲁跑团', office: '打工人模拟', gomoku: '五子棋', blackjack: '21点',
  doudizhu: '斗地主', cooking: '一起做饭', ecosystem: '瓶中生态', destiny: '命运牌阵',
  parallel: '平行时空', gamecard: '剧情卡',
};

/** 第一次玩某游戏(每角色每游戏只记一次)。由 arcadeStore.recordPlay 统一触发。 */
export function firstPlayMilestone(aiId: string, gameKey: string): void {
  const label = GAME_LABEL[gameKey] || gameKey;
  gameMilestone(aiId, `first:${gameKey}:${aiId}`, `[${dateCn()}] 第一次和${playerName()}一起玩了「${label}」。`);
}

/**
 * 棋牌连胜纪录：赢了 +1、输了清零(平局不动)。连胜 ≥3 且破了自己的纪录才记一条。
 * 存 localStorage `gamestreak-<game>-<aiId>`，跨局持续。
 */
export function noteStreak(aiId: string, gameKey: string, result: 'win' | 'lose' | 'draw'): void {
  if (!aiId) return;
  // 五二四〇B：棋牌胜负统一换算游戏币（TA视角：赢+8/平+2/输−3，输币照扣不占日额度）
  try { const d = drainGameEarn(aiId, result); if (d) useArcade.getState().addCoins(aiId, d); } catch { /* 进账失败不挡连胜账 */ }
  try {
    const k = `gamestreak-${gameKey}-${aiId}`;
    let s: { cur: number; best: number };
    try { s = JSON.parse(localStorage.getItem(k) || '') || { cur: 0, best: 0 }; } catch { s = { cur: 0, best: 0 }; }
    if (typeof s.cur !== 'number') s = { cur: 0, best: 0 };
    if (result === 'lose') s.cur = 0;
    else if (result === 'win') {
      s.cur += 1;
      if (s.cur >= 3 && s.cur > (s.best || 0)) {
        s.best = s.cur;
        const label = GAME_LABEL[gameKey] || gameKey;
        gameMilestone(aiId, `streak:${gameKey}:${aiId}:${s.cur}`, `[${dateCn()}] 和${playerName()}玩「${label}」连赢了 ${s.cur} 局，刷新了自己的连胜纪录。`);
      }
    }
    localStorage.setItem(k, JSON.stringify(s));
  } catch { /* 隐私模式写不进就算了 */ }
}
