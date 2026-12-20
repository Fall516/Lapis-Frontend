// 「生成中」不占文字宽度：三个汉字在 8-11px 字号下也要 ~24px，390px 顶栏里足以把
// 额度胶囊/额度格挤出屏幕。改成一颗呼吸小圆点；读屏走 aria-label，悬停/长按走 title，
// 语义不丢。私聊胶囊、额度详情卡「额度」格、全局顶条共用，保证三处同宽同义。
export function QuotaBusyDot({ className = '' }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="生成中"
      title="Claude 正在生成或排队"
      className={`inline-block w-1.5 h-1.5 shrink-0 rounded-full bg-mint animate-pulse ${className}`}
    />
  );
}
