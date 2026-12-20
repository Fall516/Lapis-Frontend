// 七〇八〇批·稳定前缀漂移只读诊断（2026-09-10）
// 动机：Claude 侧 system 文本变一个字，厂商前缀缓存就整包作废、整条包袱按 1.25 倍重写。
// 线上实测（北京 2026-09-10 12:13–20:30，逐轮账 30 轮）：3 次整包重写吃掉全部加权消耗的 51.3%，
// 其中 2 次与"缓存没过期"无关，而是 systemState=changed-resumed——稳定前缀变了。
// 但线上只留下"变了"这个事实，不知道变在哪一段，改代码只能靠猜字段。这里给重建过程加一把只读尺子：
// 每次重建稳定前缀时记下分段指纹，下次再变就能直接指名道姓（预设/世界书/身份/能力块/慢层/第几段）。
// 红线：只存哈希与长度，**绝不落盘任何提示词正文**；上报走既有 clientErrorReport 通道；
// 自身任何异常都被吞掉，绝不反过来影响构建或聊天。

export type StablePrefixSignature = {
  at: number;
  h: string;
  len: number;
  sec: string[];
  secLen: number[];
  preset: string;
  worldbook: string;
  identity: string;
  capability: string;
  slow: string;
  caps: string[];
  builds: number;
};

export type PrefixSignatureInput = {
  prompt: string;
  presetText: string;
  worldbookText: string;
  identityKey: string;
  capabilityKey: string;
  slowText: string;
  now?: number;
  bootMs?: number;
};

/** 同机比对用的短指纹（FNV-1a 32bit → base36），不承担密码学职责。 */
export function shortHash(input: string): string {
  let h = 0x811c9dc5;
  const s = String(input ?? '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** 稳定前缀按空行分段——与 buildRoleSystemPrompt 里 parts.join('\n\n') 的口径一致。 */
export function splitPrefixSections(prompt: string): string[] {
  return String(prompt ?? '').split('\n\n');
}

/** 能力钥匙形如 `v10:chat-memory,inner-voice,...`；只取 id 列表，id 本身是常量、不含正文。 */
export function capabilityIdsOf(capabilityKey: string): string[] {
  const raw = String(capabilityKey ?? '');
  const idx = raw.indexOf(':');
  const body = idx >= 0 ? raw.slice(idx + 1) : '';
  return body ? body.split(',').map((x) => x.trim()).filter(Boolean) : [];
}

export function buildPrefixSignature(input: PrefixSignatureInput, prevBuilds = 0): StablePrefixSignature {
  const prompt = String(input.prompt ?? '');
  const sections = splitPrefixSections(prompt);
  return {
    at: Number(input.now) || Date.now(),
    h: shortHash(prompt),
    len: prompt.length,
    sec: sections.map(shortHash),
    secLen: sections.map((s) => s.length),
    preset: `${shortHash(input.presetText)}:${String(input.presetText ?? '').length}`,
    worldbook: `${shortHash(input.worldbookText)}:${String(input.worldbookText ?? '').length}`,
    identity: `${shortHash(input.identityKey)}:${String(input.identityKey ?? '').length}`,
    capability: String(input.capabilityKey ?? ''),
    slow: `${shortHash(input.slowText)}:${String(input.slowText ?? '').length}`,
    caps: capabilityIdsOf(input.capabilityKey),
    builds: Math.max(0, Math.floor(Number(prevBuilds) || 0)) + 1,
  };
}

/** 逐段比对：`~3`＝第3段变了，`+5`＝新增，`-7`＝消失；空串＝逐段一致。 */
export function describeSectionDrift(prev: string[], next: string[]): string {
  const out: string[] = [];
  const max = Math.max(prev.length, next.length);
  for (let i = 0; i < max; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (a === b) continue;
    if (a === undefined) out.push(`+${i}`);
    else if (b === undefined) out.push(`-${i}`);
    else out.push(`~${i}`);
  }
  return out.join(',');
}

export type PrefixDrift = { keys: string[]; detail: string };

export function describePrefixDrift(
  prev: StablePrefixSignature | null,
  next: StablePrefixSignature,
  bootMs?: number,
): PrefixDrift | null {
  if (!prev || !next) return null;
  if (prev.h === next.h) return null;
  const keys: string[] = [];
  if (prev.preset !== next.preset) keys.push('preset');
  if (prev.worldbook !== next.worldbook) keys.push('worldbook');
  if (prev.identity !== next.identity) keys.push('identity');
  if (prev.capability !== next.capability) keys.push('capability');
  if (prev.slow !== next.slow) keys.push('slow-layer');
  if (!keys.length) keys.push('section-only');
  const added = next.caps.filter((c) => !prev.caps.includes(c));
  const removed = prev.caps.filter((c) => !next.caps.includes(c));
  const detail = [
    `sec=${describeSectionDrift(prev.sec, next.sec) || '-'}`,
    `len=${prev.len}->${next.len}`,
    `gap=${Math.max(0, next.at - prev.at)}ms`,
    `builds=${next.builds}`,
    added.length ? `caps+${added.join('|')}` : '',
    removed.length ? `caps-${removed.join('|')}` : '',
    Number.isFinite(Number(bootMs)) ? `boot=${Math.round(Number(bootMs))}ms` : '',
  ].filter(Boolean).join(' ');
  return { keys, detail };
}

const PREFIX_SIGNATURE_KEY = 'pgy-syspfx-v1:';

type AnyStorage = { getItem(k: string): string | null; setItem(k: string, v: string): void };

export function readPrefixSignature(storage: AnyStorage | null, roleId: string): StablePrefixSignature | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${PREFIX_SIGNATURE_KEY}${roleId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.h !== 'string') return null;
    return parsed as StablePrefixSignature;
  } catch { return null; }
}

export function savePrefixSignature(storage: AnyStorage | null, roleId: string, sig: StablePrefixSignature): void {
  if (!storage) return;
  try { storage.setItem(`${PREFIX_SIGNATURE_KEY}${roleId}`, JSON.stringify(sig)); } catch { /* 隐私模式写不进就算了 */ }
}
