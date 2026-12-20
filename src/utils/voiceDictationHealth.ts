// 六二〇批·网页听写健康标记：国内桌面 Chrome 的网页听写要连谷歌语音服务器，连不上时会先
// "正在听…"卡几秒才报 network。第一次 network 失败后在本机记一个标记，聊天框 auto 模式
// 此后直接走录音+转写，不再每次先撞谷歌；真听写成功（收到结果）会自动撤销标记。
// 只存本机 localStorage 一个布尔——不进聊天、记忆、缓存或任何服务端数据。
// （四一九批约定 MessageInput 本体不直接碰 localStorage，故单独成文件。）
const DICTATION_BROKEN_KEY = 'pgy-voice-dictation-broken';

export function dictationMarkedBroken(): boolean {
  try { return window.localStorage.getItem(DICTATION_BROKEN_KEY) === '1'; } catch { return false; }
}

export function markDictationBroken(): void {
  try { window.localStorage.setItem(DICTATION_BROKEN_KEY, '1'); } catch { /* 隐私模式写不进就算了 */ }
}

export function clearDictationBroken(): void {
  try { window.localStorage.removeItem(DICTATION_BROKEN_KEY); } catch { /* 同上 */ }
}
