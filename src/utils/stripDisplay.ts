// 流式显示期的协议隐藏。
// 聊天气泡"边流边显"时先显示的是模型原始文本，里面的括号协议
// ([牵挂:…]/[记住:…]/[玩具:…]/[画图:…]/[心理:…]/[日记:…]…) 本应在结算时才剥掉，
// 于是它们会在气泡里"闪一下"再消失——用户报的"牵挂有时候会出现在聊天气泡里"就是这个。
// 这里在**显示层**把它们隐藏：既隐藏已闭合的完整协议，也隐藏"还没打完闭括号"的行尾半截协议
// (流式时闭括号还没到，完整正则匹配不到，正文正被一个字一个字吐出来最容易被看到)。
// 只用于显示，绝不碰存储/写库/去重/协议执行——那些仍在 chatStore 结算路径里照常做。

import { createProtocolRegExp, stripMemoryProtocolDisplay } from './memoryProtocol.ts';
import { isRoleVoiceLine } from './roleVoiceMessage.ts';
import { stripDiaryRecordProtocols } from '../../shared/diaryRecordProtocol.mjs';

// 与 chatStore 的 stripProtocols / FEATURE_PROTOCOLS / extractInnerThought 覆盖的标签保持一致。
const LABELS = [
  '记住', '记下来', '记下', '深层记忆', '大脑记忆', '深记', '大脑', '日记', '写日记', '日记原件', '写日记原件', '待办', '碎碎念', '点歌', '梦境', '心愿', '心情', '问答', '共读', '纪念日',
  '加密手记', '此刻记忆', '当下记忆', '当下感受', '情感自述', '情感', '牵挂了却', '牵挂完成', '牵挂放下', '牵挂', '送礼',
  '画图', '生图', '画一张', '生成图片', '生成图', '自拍照', '自拍',
  '联网搜索', '搜索', '联网',
  '查记忆', '翻记忆', '找记忆',
  '心声', '心理旁白', '心理活动', '心理', '内心活动', '内心', '心里话', '没说出口的话',
  '表情', // 宠物表情协议（2026-07-11 第五十三批）：[表情:开心] 驱动桌宠动画，显示层剥掉
  '发帖', '明信片', // 一二七批：聊天里也能发论坛动态/寄明信片
  '表情批注',
  '私聊', // 群聊里顺手私聊：群气泡流式期也不闪出来
];
// 动作类暗号（冒号可有可无，如 [去小镇]/[出门:转转]）——流式期也要隐藏，别闪一下。
const ACTION_LABELS = ['去小镇', '去聊天室', '去钓鱼', '钓鱼行动', '去农场', '农场行动', '写小说', '出门', '还想说', '稍后再说', '稍后再聊', '稍后回'];
// 一三四〇批：近失暗号检测（chatStore 结算路）需要判断"这个标签是不是全项目已知协议"。
// 已知=显示层认识（LABELS/ACTION_LABELS 覆盖了 stripProtocols/FEATURE_PROTOCOLS/心理/表情/联网的全部标签），
// 加上结算层会另行提取、不在显示表里的少数几个（还想说/稍后再说在动作表、旁听无冒号，不需要）。
export function isKnownProtocolLabel(label: string): boolean {
  const key = String(label || '').normalize('NFKC').replace(/\s+/g, '').trim();
  if (!key) return true; // 空标签不算"近失暗号"，别报
  return LABELS.includes(key) || ACTION_LABELS.includes(key) || key === '语音条' || key === '闹钟';
}

// 长标签放前面，避免交替时短的("牵挂")先把长的("牵挂了却")前缀吃掉。
const ALT = LABELS.slice().sort((a, b) => b.length - a.length).join('|');
const ACT_ALT = ACTION_LABELS.slice().sort((a, b) => b.length - a.length).join('|');
// Streaming and settlement must agree on the outer boundary, including nested asides.
const CONTENT_PROTOCOLS = createProtocolRegExp(ALT, false, true);
const ACTION_PROTOCOLS = createProtocolRegExp(ACT_ALT, true, true);
function stripToolMarkup(text: string): string {
  return text
    .replace(/<function_calls>[\s\S]*?<\/function_calls>/gi, '')
    .replace(/<invoke\b[^>]*>[\s\S]*?<\/invoke>/gi, '')
    .replace(/<parameter\b[^>]*>[\s\S]*?<\/parameter>/gi, '')
    .replace(/<\/?(?:function_calls|invoke|parameter)\b[^>]*>/gi, '');
}

export function stripDisplayProtocols(text: string): string {
  if (!text) return text;
  // 与 chatStore.normProto 同口径：全角字母/数字/标点先统一，再隐藏协议。
  let out = stripToolMarkup(stripDiaryRecordProtocols(text));
  try { out = out.normalize('NFKC'); } catch { out = out.replace(/［/g, '[').replace(/］/g, ']'); }
  // 记忆协议有一条比普通标签更窄的结构化兼容解析：既能吃掉嵌套括号，
  // 也能在提供方把“记住了”标记拆成首行、末尾只留下孤立 `]` 时整段隐藏。
  // 这里只改显示层；真正的写库仍在 chatStore 结算链路完成。
  out = stripMemoryProtocolDisplay(out);
  out = out.replace(CONTENT_PROTOCOLS, '');
  out = out.replace(ACTION_PROTOCOLS, '');
  // 模型偶尔只吐出记忆协议的闭括号（例如“下周继续。]”）；这是协议残片，不能展示给用户。
  if (!out.includes('[')) out = out.replace(/([。！？.!?])\s*\](?=\s*(?:\n|$))/g, '$1');
  // 通用兜底：整行就是一条「[标签：内容]」括号命令(不论标签在不在上面已知表里) → 几乎必是角色自己吐的功能指令，
  // 整行隐藏。**只认「独占一行 + 带冒号」的括号命令**——正常行内带方括号的引用、以及无冒号的动作(如 [微笑]/【叹气】)都不误伤。
  // 这样将来新增/改名的功能协议漏进正文也不会露出来(用户："角色用功能的指令别显示，只显示回应")。
  out = out.replace(/^[ \t]*[[【(（][^\]】)）\n]{1,60}?[:：=][^\]】)）\n]*[\]】)）][ \t]*$/gm, line => isRoleVoiceLine(line) ? line : '');
  out = out.replace(/^[ \t]*[[【(（][^\]】)）\n:：=]{1,12}[:：=][^\]】)）\n]*$/gm, '');
  // 只压掉协议被抠掉后留下的多余空行/行尾空白；流式期不 trim 首尾，免得正在输入时抖动。
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

// ── thinking 显示层清洗 ──
// 只剥掉旧版模型在正文里另写的 [心理:…] 包装，避免同一句出现两次。
// 提供方真实返回的 thinking/reasoning 可见事件保持原样：不翻译、不按语言或内容删行，也不补写。

export function cleanThinkingDisplay(text: string): string {
  if (!text) return text;
  let out = text.replace(/［/g, '[').replace(/］/g, ']');
  // 带括号的心理段(半角/全角/圆括号都认)：已单独显示，删掉避免重复。
  out = out.replace(/[[【(（]\s*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：][^\]】)）\n]*[\]】)）]/g, '');
  // 行首「心理：」标签只是显示位置说明，去掉标签本身、内容保留。
  out = out.replace(/^[ \t]*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：].*$/gm, '');
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
