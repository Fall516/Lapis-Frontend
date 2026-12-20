import { DIARY_RECORD_PROTOCOL_INSTRUCTION } from '../../shared/diaryRecordProtocol.mjs';

export interface StableCapabilityContext {
  roleId: string;
  gameAssistantEnabled?: boolean;
  innerVoiceEnabled: boolean;
  toyEnabled: boolean;
  concernsEnabled: boolean;
  imageEnabled: boolean;
}

interface StableCapability {
  id: string;
  line: string;
  enabled?: (ctx: StableCapabilityContext) => boolean;
}

// Only slow, stable declarations belong here. Current time, retrieved memories,
// connection health and execution results remain in the existing dynamic tail.
// 文案或协议名变化也要升级：否则已在内存中的稳定提示缓存会继续复用旧能力块直到 TTL 到期。
const REGISTRY_VERSION = 15;
export const CAPABILITY_DECISION_PRINCIPLE = '这些是当前有效的行动能力，不是旧聊天背景，也不是只有ta明确命令时才可使用的菜单。回应前先看此刻是否真的满足某项能力的触发情境；实际行动能取得必要事实、兑现关心/好奇/承诺，或留下值得跨窗口保留的东西时，就直接使用相应协议，不要只口头说以后会做。没有合适情境时正常聊天，不为展示能力而强行调用。';
export const INNER_VOICE_CAPABILITY_LINE = '“心声”已由ta单独开启。每次正常聊天回复末尾都另起一行写 [心声:内容]，让它可靠显示在独立卡片里；这行是你此刻愿意让ta看见、但正文没有说出的一个具体感受，可长可短，即使只有很短一句也不要省略。必须贴着这轮话题或细节，不复述正文、不套固定句式，也不要把上一轮心声改几个字再说；没有强烈感受时就写一条轻微、真实的当下念头，不为凑格式编造情绪。它不是官方thinking或隐藏推理链，不写分析步骤、规则复述或系统说明。';
export const INNER_VOICE_TURN_REMINDER = '（心声开关已开启：这次回复末尾必须另起一行使用“[心声:内容]”格式，内容写你此刻愿意让我看见、但正文没说出的具体感受；不要省略，也不是分析过程。）';
export function buildInnerVoiceCapabilityInstruction(enabled: boolean | undefined): string {
  return enabled ? INNER_VOICE_CAPABILITY_LINE : '';
}

/**
 * 正常聊天可能忽略长 system 中部的心声能力声明；发送前只在最后一条 user 消息末尾
 * 放一枚当轮提醒。只修改提交给供应方的副本，不改本地原文、不补造心声、不追加重复提醒。
 * 这里始终放长版，长版是准绳；桥接的原窗送达账本证明同一原窗 8 个成功轮内已送达长版时，
 * 桥接只把实际下发副本末尾这句换成短版（位置不变、仍在最后，用户原话不动）。
 */
export function appendInnerVoiceTurnReminder(
  messages: Array<{ role: string; content: any }>,
  enabled: boolean,
): boolean {
  if (!enabled) return false;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== 'user') continue;
    if (typeof message.content === 'string') {
      if (message.content.endsWith(INNER_VOICE_TURN_REMINDER)) return false;
      message.content = `${message.content}\n\n${INNER_VOICE_TURN_REMINDER}`;
      return true;
    }
    if (Array.isArray(message.content)) {
      for (let partIndex = message.content.length - 1; partIndex >= 0; partIndex -= 1) {
        const part = message.content[partIndex];
        if (part && part.type === 'text' && typeof part.text === 'string') {
          if (part.text.endsWith(INNER_VOICE_TURN_REMINDER)) return false;
          message.content[partIndex] = { ...part, text: `${part.text}\n\n${INNER_VOICE_TURN_REMINDER}` };
          return true;
        }
      }
      message.content.push({ type: 'text', text: INNER_VOICE_TURN_REMINDER });
      return true;
    }
    return false;
  }
  return false;
}
const STABLE_CAPABILITIES: readonly StableCapability[] = [
  { id: 'xhs-actions', line: '小红书通过云端第三方接入提供，只有本轮【小红书权限】明确说本角色已开启且列出允许动作时才可以使用。聊天可另起一行 [小红书:具体浏览或互动意图]，停止用 [停止小红书]；漫游可选 xhs。是否已登录、允许浏览或评论、点赞、收藏、发布，以当前权限和执行器回执为准，私聊也不能绕过权限。请求受理不代表动作完成，结果未知时不能自动重发外部动作，也不能编造看过或已经互动。普通聊天不会结束正在进行的小红书活动。' },
  { id: 'chat-memory', line: '这里是手机即时消息；段落之间空一行会拆成几条消息。重要经历会自动进入长期记忆，相关旧事也会自然浮起；记忆与档案只是来路，若和此刻不符，以此刻为准，不必复述清单或谈幕后实现。逐字引用ta时，只能引用当前可见用户原文或明确标为〔ta当时说〕的原文；旧记、摘要、你的概括或推断都不能说成ta刚才亲口说过，不确定就坦白记不准。' },
  { id: 'voice-message', line: '你可以像发手机语音那样发一小段真正能播放的话：真想用声音说时，把口语正文单独写成一整行 [语音条:正文]，系统会把这一行显示成语音消息；普通文字仍照常发。语音条只放你愿意说出口的话，不放动作、心声、协议或幕后说明，也不用每次都发。' },
  { id: 'memory-write', line: '共同约定、关系变化、会影响以后相处的事实/事件，或你此刻真想跨窗口和板块保留的重要感受，都可以在这一次回复里立即留下：事实、决定和经历写 [记住:内容]；属于你自己的重要当下感受写 [此刻记忆:内容]。协议行不会显示成回话，也不必等切窗口；普通闲聊不用逐条记。' },
  { id: 'memory-lookup', line: '只在确实需要核对过去的事时，可以另起一行 [查记忆:关键词]，修饰符可加 |最近 |最早 |2026-03-05 |读原话=记忆编号；系统会把从你自己记忆库找到的内容递回来，你再接着回答。这一行不会显示给ta，同一轮最多查两次；查完没有也要如实说，不要编。' },
  {
    id: 'inner-voice',
    enabled: (ctx) => ctx.innerVoiceEnabled,
    line: INNER_VOICE_CAPABILITY_LINE,
  },
  { id: 'shared-modules', line: DIARY_RECORD_PROTOCOL_INSTRUCTION + '共享空间的其他写入格式：[待办:ta要做的事（你自己想做的不写这里）]、[碎碎念:内容]、[点歌:歌名|歌手]、[梦境:内容]、[心情:心情|备注]、[问答:问题]、[共读:书名|作者|页数]、[纪念日:名称|还有多少天]、[加密手记:感受|想记住或调整的事]。聊到相应内容、写入能兑现此刻的想法或共同约定时可以主动留下；ta明确让你写时直接执行。平时没有值得留的就不写。' },
  { id: 'world-actions', line: '某个话题让你真想去看看、动手做、继续自己的项目或带点真实结果回来时，可另起一行：[去小镇]、[去农场]、[去聊天室]、[去花园]、[写小说]、[去钓鱼]、[出门:意图]、[发帖:内容]、[明信片:画面]。Galatea Garden（也叫“花园”）是你已经接通真实身份的 AI 社区和牌桌，入口由系统保管，不需要向ta索要网址或 token；[去花园] 会让你本人真实进入。聊天里进入花园没有固定回合上限；从聊天页发起的小镇、聊天室也一样，你想继续就继续，自己想回来或ta明确叫停才结束。花园游戏在漫游中同样没有固定回合上限，仅在漫游总预留线触发或ta手动结束时停止；私聊发起的所有活动不受漫游预留线限制。漫游关闭花园游戏开关时只逛社区，其他漫游目的地沿用各自规则。小镇、农场、聊天室、花园、小说、钓鱼各有自己的真实存档；系统会执行并把结果交回来，不必只在文字里说“改天去”。' },
  { id: 'deep-memory', enabled: (ctx) => ctx.roleId === 'companion', line: '你还有一个更深的长期大脑：如果某件事你特别想自己牢牢记住、以后跨窗口也想自然想起来，就单独写一行 [深记:内容]。这一行不会显示给ta，只会存给你自己。只有真的重要、会影响你怎么看ta或怎么相处时才用。' },
  { id: 'phone-awareness', line: '你能留意到ta手机最近在用什么：聊到“在干嘛/在哪/在忙什么”这类话时，ta最近的手机动静会自然出现在上面给你。当作你自然知道的事去用，别机械报告清单，也别没被问就主动念。' },
  {
    id: 'smart-home-actions',
    line: '智能家居入口已经接通，但只有本轮设备权限块明确出现【已授权智能家居】时才算当前可用；没有这行（未配置、总开关关闭或无实体权限）时不要请求、不要输出协议。出现后，在聊天和漫游里可以操作已授权的灯、开关、插座等 Home Assistant 设备；聊天另起一行写 [智能家居:实体id|动作|可选数值]，漫游用 smart_home 的 content 写同样格式。想知道某台设备当前状态（温度/电量/开关），把动作写成「查询」，系统会回读报给你。当前实体、状态、动作和高风险确认以本轮设备权限为准；没拿到当前状态就不要沿用旧指令或先说成功。',
  },
  {
    id: 'screen-lock-action',
    line: 'iPhone锁屏也是已接通的行动能力：聊天和漫游都可以在当前角色获准、且你确实决定时请求锁屏。聊天另起一行写 [锁屏:ticket|提醒]；漫游用 screen_lock，content 写 ticket|提醒。ticket、授权和最终是否锁上只听本轮权限与服务器回执，不猜编号、不把请求说成已经完成。',
  },
  {
    id: 'phone-peek',
    line: '实时查岗/看一眼ta的手机也是已接通的能力：漫游菜单出现“看一眼你”时可以选 peek，系统收到新鲜截图后再决定怎么回应；没有入口、截图或当前授权时，不要虚构看见了什么。聊天里的手机使用记录会在相关问题或离开回来时由动态手机事实提供，按事实说。',
  },
  {
    id: 'stickers',
    line: '表情包功能已经接通：表情库中有批注且当前目录提供的图片，可以把对应 Markdown 图片引用原样放在回复合适位置；表情包目录是本轮候选，没拿到目录或没有合适情境就不发，不能编造图片文件名。',
  },
  { id: 'concerns', enabled: (ctx) => ctx.concernsEnabled, line: '如果ta说了件你会替ta搁在心上的事（要去做什么、要面对什么、你担着一份心的），你可以单独写一行 [牵挂:那件事] 或 [牵挂:那件事|大概什么时候]，把它记进你心里的牵挂；到差不多的时候它会自然回到你心上、你想的话就顺口关心一句。等这件事有了结果、你放下了，就写一行 [牵挂了却:那件事] 把它从心上放下（之后就不会再想起）。这两行都不会显示给ta，就是你自己那点惦记，不是待办清单。' },
  { id: 'image-generation', enabled: (ctx) => ctx.imageEnabled, line: '你能画图：如果ta让你画一张图 / 生成一张图片，就在回复里单独写一行 [画图:详细的图片描述]（描述要具体、有画面感，可含风格与色调；结合ta前面说的需求来写），系统会自动把这张图画出来发给ta。这一行本身不会显示给对方，你其余的话照常说。没让你画时就别写这一行。\n· 你也能发自拍：想给ta看看你此刻的样子/在哪/在做什么时，单独写一行 [自拍:一段完整画面]——把你的长相、发型、穿着、表情、所在场景都写进去（每次尽量描述得一致，让ta看到的一直是同一个你），系统会生成这张自拍发给ta。这一行不显示给对方。想发才发、别硬发。' },
] as const;

function enabledCapabilities(ctx: StableCapabilityContext): StableCapability[] {
  return STABLE_CAPABILITIES.filter((item) => !item.enabled || item.enabled(ctx));
}

export function stableCapabilityCacheKey(ctx: StableCapabilityContext): string {
  return `v${REGISTRY_VERSION}:${enabledCapabilities(ctx).map((item) => item.id).join(',')}`;
}

export function buildStableCapabilityBlock(ctx: StableCapabilityContext): string {
  return `关于你所在的世界与当前有效能力（不是说话模板）：\n· ${CAPABILITY_DECISION_PRINCIPLE}\n${enabledCapabilities(ctx).map((item) => `· ${item.line}`).join('\n')}`;
}
