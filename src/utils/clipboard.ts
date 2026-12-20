// 健壮复制：兼容不具备 Clipboard API 安全上下文的旧入口/内嵌浏览器；当前正式入口是 HTTPS。
// navigator.clipboard 是 undefined，可选链会静默失败(toast 说"已复制"其实没复制)。
// 这里先试异步 clipboard API，不可用时回退到 execCommand('copy') 临时 textarea。
export async function copyText(text: string): Promise<boolean> {
  const s = text ?? '';
  // 1) 安全上下文 + 支持 clipboard API
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(s);
      return true;
    }
  } catch { /* 落到兜底 */ }
  // 2) 兜底：隐藏 textarea + execCommand('copy')，http 下也能用
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.width = '1px';
    ta.style.height = '1px';
    ta.style.padding = '0';
    ta.style.border = 'none';
    ta.style.outline = 'none';
    ta.style.boxShadow = 'none';
    ta.style.background = 'transparent';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, s.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
