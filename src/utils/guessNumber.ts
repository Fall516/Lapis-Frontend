// 猜数字(1A2B / Bulls and Cows)纯逻辑引擎。
// 「算法管对错·角色管个性」：秘密数字由算法生成、每次猜测的对错(几A几B)完全由算法判定，
// 角色只负责用自己的性格说句反应话——而且**根本不会把秘密告诉模型**(只把 A/B 结果给它反应)，
// 所以角色既不会作弊也不会漏答案。纯函数、可单测。

export const GN_LEN = 4; // 4 位不重复数字(经典 1A2B)

// 生成秘密：GN_LEN 位互不相同的数字(0-9)。允许 0 打头。
// 用 Math.random(浏览器内正常可用；仅 workflow 沙箱禁用，App 运行时不受限)。
export function genSecret(len: number = GN_LEN): number[] {
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  return digits.slice(0, len);
}

// 判定一次猜测：a=数字对且位置也对(Bull)；b=数字在里面但位置不对(Cow)。
export function judge(secret: number[], guess: number[]): { a: number; b: number } {
  let a = 0;
  let b = 0;
  for (let i = 0; i < guess.length; i++) {
    if (guess[i] === secret[i]) a++;
    else if (secret.includes(guess[i])) b++;
  }
  return { a, b };
}

// 解析用户输入 → 合法的数字数组，或返回错误原因(不合法)。
// 规则：必须是 len 位数字、互不相同。
export function parseGuess(input: string, len: number = GN_LEN): { digits: number[] } | { error: string } {
  const s = (input || '').trim();
  if (!/^\d+$/.test(s)) return { error: '请输入纯数字' };
  if (s.length !== len) return { error: `要 ${len} 位数字哦` };
  const digits = s.split('').map(Number);
  if (new Set(digits).size !== digits.length) return { error: `${len} 位数字不能重复` };
  return { digits };
}

export function isWin(res: { a: number }, len: number = GN_LEN): boolean {
  return res.a === len;
}
