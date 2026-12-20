/**
 * Recovery status lines are rendered as quiet status captions. Keep this
 * predicate shared by the chat router and bubble so a recovery line cannot
 * accidentally fall back to the prominent system-warning row.
 */
export function isReplyRecoveryNotice(value: unknown): boolean {
  const text = String(value ?? '').trim();
  return /^(?:⚠️\s*)?(?:（?这条等得有点久，正在核对原回复(?:；切回后会自动找回，点发送也只核对这一条)?）?|（?正在核对上一条原回复，尚未确认结果；没有重复发送。?）?|（?正在核对原回复(?:…)?）?)$/.test(text);
}
