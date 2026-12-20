import { fetchRelayCompletion } from './relayCompletionTransport';
// 「让TA玩」的代打大脑：每一手先算一份内置启发式兜底，再(择机)请**系统AI通道**按当前局面
// 出一个 JSON 决策(systemGameConn)；系统AI没配/超时/回了怪东西 → 直接用启发式，游戏永不卡死。
// 角色的台词/反应永远走角色自己的通道(各游戏 store 原有 fetchSay 机制，不经这里)；
// 进度也照旧记在该角色名下(arcade 共享钱包/图鉴/奖杯/精力)。
// 省 token 软策略：只有"真有得选"的时刻才问系统AI(种什么/造哪个塔/买什么/去哪个钓点)，
// 没悬念的手(收获/浇水/纯抛竿/做下一步菜)走启发式白嫖。
import { useAppStore } from '../stores/appStore';
import { systemGameConn } from './gameAi';
import { useEcosystem } from '../stores/ecosystemStore';
import { useTowerDef } from '../stores/towerDefStore';
import { useOffice } from '../stores/officeStore';
import { useCooking } from '../stores/cookingStore';
import { pondSummary } from './ecosystem';
import type { SpeciesKey } from './ecosystem';
import { TOWERS, MAX_WAVE, BASE_HP, totalDps } from './towerdef';
import { OFFICE_SHOP } from './office';
import { DISHES } from './cooking';

type Json = Record<string, unknown>;

/** 请系统AI出一步 JSON 决策；任何失败都返回 null(调用方用启发式兜底)。 */
async function decide(aiId: string, game: string, state: string, ask: string): Promise<Json | null> {
  const conn = systemGameConn();
  if (!conn) return null;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model,
        system: `你是文字小游戏《${game}》的代打决策引擎，替玩家角色决定下一步怎么玩。${ask}\n只输出一个JSON对象，不要解释、不要代码块、不要任何其他文字。`,
        messages: [{ role: 'user', content: `当前局面：${state}\n给出这一步的JSON决策。` }],
        maxTokens: 80, purpose: 'autoplay-background',
      }),
      relayTimeoutMs: 9000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => null);
    if (!resp.ok || !res) return null;
    const u = res?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    const m = String(res?.text || '').match(/\{[\s\S]*\}/);
    return m ? (JSON.parse(m[0]) as Json) : null;
  } catch { return null; }
}

// ── 瓶中生态 ──────────────────────────────────────────────
let ecoAiCd = 0; // 每3手问一次AI，其余手启发式(推进为主)
export async function autoEcoStep(): Promise<void> {
  const s = useEcosystem.getState();
  if (s.phase !== 'play') return;
  const p = s.pond;
  // 启发式：哪条链快断了就补哪头
  let act: { do?: unknown; species?: unknown } = { do: 'wait' };
  if (p.algae < 15) act = { do: 'seed', species: 'algae' };
  else if (p.small < 4 && p.algae > 30) act = { do: 'seed', species: 'small' };
  else if (p.big < 1 && p.small > 25) act = { do: 'seed', species: 'big' };
  if (ecoAiCd <= 0) {
    ecoAiCd = 3;
    const d = await decide(s.aiId, '瓶中生态',
      `第${p.tick}回合，瓶里：${pondSummary(p)}。食物链：水藻(生产者)→小鱼吃藻→大鱼吃小鱼。投放一次加量：藻+20/小鱼+10/大鱼+2。目标是三种生物长久共存、别灭绝。`,
      '决定这一手：{"do":"wait"}只推进时间；{"do":"seed","species":"algae"或"small"或"big"}先投放再推进。');
    if (d && typeof d.do === 'string') act = d;
  } else ecoAiCd--;
  const cur = useEcosystem.getState();
  if (cur.phase !== 'play') return;
  const sp = act.species;
  if (act.do === 'seed' && (sp === 'algae' || sp === 'small' || sp === 'big')) cur.seed(sp as SpeciesKey);
  cur.tick();
}

// ── 字里塔防 ──────────────────────────────────────────────
export async function autoTdStep(): Promise<void> {
  const s = useTowerDef.getState();
  if (s.phase !== 'build') return; // 开波后 tick 由页面原有定时器推进；打完/输了停手等用户
  // 启发式：钱先堆炮塔，零头补箭塔，然后开波
  let plan = { arrow: 0, cannon: 0 };
  let left = s.coins;
  while (left >= TOWERS.cannon.cost) { plan.cannon++; left -= TOWERS.cannon.cost; }
  while (left >= TOWERS.arrow.cost) { plan.arrow++; left -= TOWERS.arrow.cost; }
  const d = await decide(s.aiId, '字里塔防',
    `备战第${s.wave}/${MAX_WAVE}波，基地HP ${s.baseHP}/${BASE_HP}，金币${s.coins}。已有🏹箭塔×${s.towers.arrow}(${TOWERS.arrow.cost}币,${TOWERS.arrow.dps}输出/回合)、💣炮塔×${s.towers.cannon}(${TOWERS.cannon.cost}币,${TOWERS.cannon.dps}输出/回合)，当前总火力${totalDps(s.towers)}/回合。越往后怪越多越硬，杀怪和过波都给金币。`,
    '决定这波开打前造几座塔(可以是0)：{"arrow":数量,"cannon":数量}。造完自动开波。');
  if (d && (typeof d.arrow === 'number' || typeof d.cannon === 'number')) {
    plan = {
      arrow: Math.max(0, Math.min(30, Math.floor(Number(d.arrow) || 0))),
      cannon: Math.max(0, Math.min(30, Math.floor(Number(d.cannon) || 0))),
    };
  }
  const cur = useTowerDef.getState();
  if (cur.phase !== 'build') return;
  for (let i = 0; i < plan.cannon && useTowerDef.getState().coins >= TOWERS.cannon.cost; i++) cur.build('cannon');
  for (let i = 0; i < plan.arrow && useTowerDef.getState().coins >= TOWERS.arrow.cost; i++) cur.build('arrow');
  useTowerDef.getState().startWave();
}

// ── 互联网打工人 ──────────────────────────────────────────
export async function autoOfficeStep(): Promise<void> {
  const st = useOffice.getState();
  if (st.phase !== 'play' || st.busy) return;
  const s = st.s;
  const tasksLeft = s.tasksLeft ?? 0;
  // 启发式：任务清完就下班；快没电了喝咖啡；心情崩了摸鱼；其余搬砖
  let act: { do?: unknown; item?: unknown } = { do: 'work' };
  if (tasksLeft <= 0) act = { do: 'off' };
  else if (s.energy < 15 && s.coins >= 3) act = { do: 'buy', item: 'coffee' };
  else if (s.mood < 25) act = { do: 'slack' };
  const shop = OFFICE_SHOP.map((x) => `${x.id}=${x.name}(${x.cost}币,${x.blurb})`).join('、');
  const d = await decide(st.aiId, '互联网打工人',
    `第${s.day}天：精力${s.energy}、心情${s.mood}、摸鱼值${s.slack}(太高会被老板抓)、绩效${s.perf}(下班按绩效发工资)、金币${s.coins}，今日任务还剩${tasksLeft}件(清完才能下班，或买请假条)。便利店：${shop}。`,
    '决定这一步：{"do":"work"}搬砖、{"do":"slack"}摸鱼、{"do":"off"}下班结算、{"do":"buy","item":"商品id"}买东西。');
  if (d && typeof d.do === 'string') act = d;
  const cur = useOffice.getState();
  if (cur.phase !== 'play' || cur.busy) return;
  const item = typeof act.item === 'string' ? act.item : '';
  if (act.do === 'buy' && item && OFFICE_SHOP.some((x) => x.id === item)) cur.buy(item);
  else if (act.do === 'work' || act.do === 'slack' || act.do === 'coffee' || act.do === 'off') cur.act(act.do);
  else cur.act('work');
}

// ── 上桌吃饭 ──────────────────────────────────────────────
export async function autoCookStep(): Promise<void> {
  const st = useCooking.getState();
  if (st.phase === 'cook') { st.doStep(); return; } // 步步做下去(每步好坏是算法摇的，不问AI)
  if (st.phase === 'done') { if (!st.thinking && st.say) st.again(); return; } // 等TA尝完说完，再开下一道
  if (st.phase !== 'pick') return;
  let dish = DISHES[Math.floor(Math.random() * DISHES.length)];
  const d = await decide(st.aiId, '上桌吃饭',
    `可选菜单：${DISHES.map((x) => `${x.id}=${x.name}(难度${x.difficulty}/3,${x.steps.length}步)`).join('、')}`,
    '选一道今天想做的菜：{"dish":"菜id"}。');
  if (d && typeof d.dish === 'string') {
    const f = DISHES.find((x) => x.id === d.dish);
    if (f) dish = f;
  }
  const cur = useCooking.getState();
  if (cur.phase === 'pick') cur.chooseDish(dish);
}
