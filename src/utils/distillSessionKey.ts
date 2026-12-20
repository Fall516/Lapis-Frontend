// ===== 一五二〇批·蒸馏会话代际封顶（bg:distill 钥匙的第三段刻度）=====
// 事故账（2026-08-12 晚 Claude 实账）：97批给蒸馏配了 bg:distill:<钥匙>:<2小时块> 会话钥匙，
// 订阅通道桥接 resume 续用、每次只发新一批对话——正常 12+8 节奏一块内只蒸一两批，很省。
// 但 800批分块排空积压 + 1450批补触发追平后，同一 2 小时块内会连续蒸好几块，每块转录最多
// 60条×500字；bg 会话 rotateTokens=0 永不换血，所有批次全 resume 进同一个会话包袱——
// 实测一晚 3 轮蒸馏 read 15k→21k→26k token 一路滚雪球，weighted 合计 2.86 万≈Claude 5 小时
// 额度 2.6%。要害在：蒸馏批与批之间内容彼此独立（各自压各自的对话段、独立 source_id），
// 旧批的转录和产出对新批质量零贡献，续租纯属白付。
//
// 修法＝给钥匙加「代号」第三段：按「本会话累计已送转录字符」分代，装满一代就换下一代钥匙，
// 桥接见新钥匙自然走「full 开新会话」老路（零新机制、中转站无状态照旧忽略钥匙）。新会话只带
// system+本批，包袱从头长——把每次续蒸的读租钉死在封顶值以内。
//
// 阈值账（为什么是 2 万字符）：续租每轮多付 0.1×包袱；换会话多付 1.25×system 重写
// （system≈700字≈500 token→约 560 weighted）。包袱超过 ≈8500 字符后换比续便宜；
// 取 20000 字符留足余量——普通 12+8 节奏（一批 6~10k 字符、一块内一两批）根本装不满，
// 代号恒为 0、钥匙与 97批旧格式逐字节相同＝轻负载零行为变化；只有排空/追平这种连环蒸
// 才触发分代，正好切在浪费最大的场景上。Claude/GPT 订阅双通道同收益。
//
// 分代规则细节：单批就超阈值的巨批（如 305 条积压首块）不在空会话上立刻翻代——第一批总是
// 记进第 0 代（空会话没有旧租可省），从第二批起「已有累计+新批 > 阈值」才翻代，保证每一代
// 至少装一批、代际只增不减。跨 2 小时块自动清零回第 0 代（块号本身就换了，钥匙天然不同）。
//
// 一七二〇批·账本写穿 localStorage：一五二〇原版只存内存并注了「重启丢了无害」——量化后不成立：
// PWA 重载（本项目部署频繁、UpdateBanner 弹新版=重载常态）清零代际计数后，同块内 gen0/g1 旧肥
// 会话会被再度 resume 各吸满一代，包袱上限翻倍（≈40k字符≈30k token），恰好打进一七一〇批
// bg-session-bag-runaway 哨兵红线（34k）＝封顶洞变误报源。写穿后跨重载续接原代原账；跨块条目
// 落盘时即弃（存量永远只有当前块的几条）；无 storage/配额满/JSON 坏一律静默回退纯内存＝旧行为。
// 多标签页同写是已知可接受竞态：最坏退回「重载前行为」，不会比一五二〇原版更差。

export const DISTILL_SESSION_GEN_CHARS = 20_000;
const BLOCK_MS = 7_200_000;
const GEN_STORAGE_KEY = 'pgy-bg-session-gens-v1';

interface DistillGenState {
  block: number;
  gen: number;
  chars: number;
}

const distillSessionGens = new Map<string, DistillGenState>();
let genStateHydrated = false;

function hydrateGenStateOnce(block: number): void {
  if (genStateHydrated) return;
  genStateHydrated = true;
  try {
    const raw = globalThis.localStorage?.getItem(GEN_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Record<string, DistillGenState>;
    if (!saved || typeof saved !== 'object') return;
    for (const [base, s] of Object.entries(saved)) {
      // 只接当前块的账：旧块钥匙天然不同，续接毫无意义，顺手完成陈账清理。
      if (s && s.block === block && Number.isFinite(s.gen) && s.gen >= 0 && Number.isFinite(s.chars) && s.chars >= 0) {
        distillSessionGens.set(base, { block: s.block, gen: s.gen, chars: s.chars });
      }
    }
  } catch {
    // storage 不可用/账本损坏＝按纯内存跑（一五二〇旧行为），不让封顶功能本体陪葬。
  }
}

function persistGenState(block: number): void {
  try {
    const out: Record<string, DistillGenState> = {};
    for (const [base, s] of distillSessionGens) {
      if (s.block === block) out[base] = s;
    }
    globalThis.localStorage?.setItem(GEN_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // 写不进（配额/隐私模式）就算了，内存账本继续工作。
  }
}

/**
 * 一六一〇批·泛化：同一味药也治 turngate（当场记忆速记）——它每聊天轮向
 * bg:sys-turngate:<角色>:<块> 续一条独立请求，轮与轮零依赖，重聊夜同块几十轮
 * 同样滚包袱。任何「逐请求彼此独立」的 bg 会话都可用本函数领代际钥匙；
 * base 传不带块号的钥匙前缀（如 `bg:distill:${distillKey}`），账本按 base 分线。
 * 第 0 代钥匙与老格式逐字节相同（<base>:<块>），翻代后追加 :g<代号>。
 */
export function bgSessionConvKey(base: string, appendChars: number, now: number = Date.now()): string {
  const block = Math.floor(now / BLOCK_MS);
  hydrateGenStateOnce(block);
  let s = distillSessionGens.get(base);
  if (!s || s.block !== block) {
    s = { block, gen: 0, chars: 0 };
    distillSessionGens.set(base, s);
  }
  if (s.chars > 0 && s.chars + appendChars > DISTILL_SESSION_GEN_CHARS) {
    s.gen += 1;
    s.chars = 0;
  }
  s.chars += appendChars;
  persistGenState(block);
  return s.gen === 0 ? `${base}:${block}` : `${base}:${block}:g${s.gen}`;
}

/**
 * 领取本次蒸馏请求该用的会话钥匙，并把本批转录字符记进当代账本。
 * 第 0 代钥匙与 97批旧格式逐字节相同（bg:distill:<钥匙>:<块>），翻代后追加 :g<代号>。
 */
export function distillSessionConvKey(distillKey: string, appendChars: number, now: number = Date.now()): string {
  return bgSessionConvKey(`bg:distill:${distillKey}`, appendChars, now);
}

/** 仅测试用：清空代际账本（含落盘账与水合标记），避免用例间串账。 */
export function resetDistillSessionGensForTest(): void {
  distillSessionGens.clear();
  genStateHydrated = false;
  try {
    globalThis.localStorage?.removeItem(GEN_STORAGE_KEY);
  } catch {
    // 测试环境无 storage 时本来就没账可清。
  }
}
