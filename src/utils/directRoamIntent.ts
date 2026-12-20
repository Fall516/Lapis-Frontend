const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Only accept a short, explicit imperative to start continuous roaming.
 * Questions, status checks, negations and troubleshooting text stay in chat.
 */
export function detectDirectRoamRequest(text: string, roleName = ''): boolean {
  const source = String(text || '').normalize('NFKC').trim();
  if (!source) return false;
  if (/^(?:\[|【|\()(?:开始|开启)漫游(?:\]|】|\))$/i.test(source)) return true;

  let compact = source.replace(/\s+/g, '');
  if (roleName) {
    const escapedRole = escapeRegExp(roleName.normalize('NFKC').replace(/\s+/g, ''));
    compact = compact.replace(new RegExp(`^(?:${escapedRole})[，,、:：]?`), '');
  }
  if (
    /[?？]|吗|呢|么[。！!]?$|别|不要|不用|不许|停止|结束|取消|关闭|没|未|已经|正在|状态|显示|为什么|怎么|如何|能不能|可不可以|会不会|是不是|要不要|想不想|是否|何时|多久|什么/.test(compact)
  ) return false;

  const escapedRole = roleName
    ? `|${escapeRegExp(roleName.normalize('NFKC').replace(/\s+/g, ''))}`
    : '';
  const lead = `(?:让|叫|请)?(?:TA|ta|你|他|她|它${escapedRole})?(?:现在|马上|这就|再|快|先)?`;
  const action = '(?:(?:开始|开启)(?:持续)?漫游|(?:去|开始|开启)?漫游(?:去|一下|一会儿|一阵子)?)';
  const tail = '(?:吧|哦|呗|啦|呀|嘛|噢|喔|哟|~|～|！|!)*';
  const command = new RegExp(`^${lead}${action}${tail}$`, 'i');
  return compact
    .split(/[。！!；;，,、\n]+/)
    .some((clause) => !!clause && command.test(clause));
}
