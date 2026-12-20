// 官方原生 1M 窗口（无需 [1m]）：Fable 全系、Opus 4.7 及以后、Sonnet 5 及以后、Haiku 5.5 及以后。
// 只认完整固定 ID；opus/sonnet 等别名随 Claude Code 版本解析到不同代，仍按 20 万窗口保守处理。
// 前端设置提示与桥接原生压缩余量闸共用这一份判定。
const NATIVE_MILLION_CONTEXT_IDS = [
  /^claude-fable-\d/,
  /^claude-opus-(?:4-(?:[7-9]|\d{2,})|(?:[5-9]|\d{2,})(?:-|$))/,
  /^claude-sonnet-(?:[5-9]|\d{2,})(?:-|$)/,
  /^claude-haiku-(?:5-(?:[5-9]|\d{2,})|(?:[6-9]|\d{2,})(?:-|$))/,
];

export function isClaudeMillionContextModel(model) {
  if (typeof model !== 'string') return false;
  const id = model.trim().toLowerCase();
  return /\[1m\]$/.test(id) || NATIVE_MILLION_CONTEXT_IDS.some((re) => re.test(id));
}
