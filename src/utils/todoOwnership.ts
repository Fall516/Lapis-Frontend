export type TodoOwner = 'user' | 'role';

const LEADING_TIME_PHRASE = /^(大后天|这周末|本周末|明天|后天|今天|今晚|明早|明晚|早上|上午|中午|下午|晚上|周末|下周|下次|改天|有空|待会|等会|一会儿?)[，,、\s]?/;
const USER_DIRECTIVE = /(提醒你|帮你记|替你记|给你记|你要|你得|你该|你需要|你记得|记得你)/;
const USER_SUBJECT = /^(你|ta|祂|他|她)/i;
const ROLE_SUBJECT = /^(我|咱|俺|人家)/;
const ROLE_ACTION_WITH_USER = /^(想|要|打算|准备|得)?(和|跟|陪|带|给|帮)(你|ta|祂|他|她)/i;

function normalizeTodoText(text: string): string {
  let normalized = text.normalize('NFKC').trim().replace(/^[-·•*「"'\s]+/, '');
  let previous: string;
  do {
    previous = normalized;
    normalized = normalized.replace(LEADING_TIME_PHRASE, '').trim();
  } while (normalized !== previous);
  return normalized;
}

export function classifyRoleTodoOwner(text: string): TodoOwner {
  const normalized = normalizeTodoText(text);
  if (USER_DIRECTIVE.test(normalized) || USER_SUBJECT.test(normalized)) return 'user';
  if (ROLE_SUBJECT.test(normalized) || ROLE_ACTION_WITH_USER.test(normalized)) return 'role';
  return 'user';
}
