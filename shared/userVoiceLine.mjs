// 1110 用户语音条协议行：`[我的语音 N秒｜声音描述] 转写原话`。
// 头部只给角色听语气；判断「用户这轮说了什么」（短承接、≤24 字短轮、纯承接句、召回查询）
// 只看转写。前端解析/渲染与桥接/前端判断共用这一份头部正则，不另起第二份。
// 只用于判断与检索，绝不用来改写发给模型的正文。

export const USER_VOICE_LABEL = '我的语音';
export const USER_VOICE_HEAD_SOURCE = '\\[我的语音\\s*(\\d{1,3})\\s*秒(?:\\s*[｜|]\\s*([^\\]\\r\\n]{1,80}))?\\]';
/** 整条消息就是一行语音：1=秒数，2=声音描述，3=转写。 */
export const USER_VOICE_LINE_RE = new RegExp(`^\\s*${USER_VOICE_HEAD_SOURCE}\\s*([^\\r\\n]*?)\\s*$`, 'u');
const HEAD_AT_LINE_START_RE = new RegExp(`^[ \\t]*${USER_VOICE_HEAD_SOURCE}[ \\t]*`, 'gmu');

/** 逐行去掉行首的语音头，只留转写；其余文字（引用、表情行、机器提示后缀）逐字不变。 */
export function spokenTextOfUserVoiceLine(text) {
  const value = text == null ? '' : String(text);
  if (!value.includes(USER_VOICE_LABEL)) return value;
  return value.replace(HEAD_AT_LINE_START_RE, '');
}
