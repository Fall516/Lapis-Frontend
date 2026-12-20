import type { PrivatePreparationGuard } from './privateFirstHandoff';
import { fetchRelayCompletion } from './relayCompletionTransport';
// 识图能力探测 + 识图降级（工单⑩·多模态/联网智能降级）。
// 目标：角色选的模型自己能看图 → 照旧直接传图；看不了 → 让「系统AI」通道当"辅助感官"——
// 先看图出一段客观画面描述，把描述作为环境事实随消息喂给角色，仍由角色自己回复(绝不是换成系统AI说话)。
// 判断"能不能收图"三层：①已知模型族(零成本) ②学习到的结果(上次探测/失败记下来,localStorage持久)
// ③极小探测(1x1像素图+maxTokens:4,一次性补全,不污染缓存前缀,每个模型只探一次)。
import { useAppStore } from '../stores/appStore';
import { resolveSystemAiConn } from './summaryGen';

export type VisionVerdict = 'yes' | 'no' | 'unknown';

// 已知"看得懂图"的模型族（多模态）。桥接的 claude/gpt/gemini 都在内 → 走这条零成本判定，行为与现在完全一样。
const VISION_YES_RE = /(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4v|gpt-5|chatgpt|o3(?!-mini)|o4|claude|gemini|qwen[\w.-]*vl|qvq|[\w.-]*omni|glm-4v|glm-4\.\dv|yi-vision|vision|-vl\b|pixtral|llava|internvl|minicpm-v|doubao[\w.-]*(vision|vl)|step-1[vo]|grok-(vision|[4-9])|kimi[\w.-]*(vl|vision|latest|k2)|hunyuan[\w.-]*vision|gemma-3|llama[\w.-]*(vision|scout|maverick))/i;
// 已知纯文本模型族（看不了图）。
const VISION_NO_RE = /(deepseek|gpt-3\.5|o1-mini|o3-mini|glm-[34](?![vV.])|qwen[\w.-]*(turbo|plus|max|long|coder)|moonshot-v1-\d+k$|mistral(?!.*pixtral)|mixtral|minimax-text|baichuan|spark|ernie-(speed|lite|tiny|turbo)|text-embedding|-embed)/i;

// 学习层：探测/实败得出的结论持久记住(按模型名)，下次同模型直接用，不再花探测请求。
const CAP_KEY = 'vision-cap-v1';
function readCap(): Record<string, 'yes' | 'no'> {
  try { return JSON.parse(localStorage.getItem(CAP_KEY) || '{}') || {}; } catch { return {}; }
}
export function rememberVision(model: string, v: 'yes' | 'no'): void {
  try {
    const map = readCap();
    map[(model || '').toLowerCase()] = v;
    localStorage.setItem(CAP_KEY, JSON.stringify(map));
  } catch { /* 写不进就算了，下次再探 */ }
}

export function knownVisionCapability(model?: string): VisionVerdict {
  const m = (model || '').toLowerCase().trim();
  if (!m) return 'unknown';
  const learned = readCap()[m];
  if (learned === 'yes' || learned === 'no') return learned;
  if (VISION_YES_RE.test(m)) return 'yes';
  if (VISION_NO_RE.test(m)) return 'no';
  return 'unknown';
}

// 1x1 像素透明 PNG（几十字节）：探测用，image 输入哪怕按 token 计费也≈0。
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// 探测没结论(鉴权/额度类错误)时的短期缓存，别每条消息都重探。
const probeUnknownAt = new Map<string, number>();

async function probeVision(conn: { baseUrl: string; apiKey: string; model: string }, guard?: PrivatePreparationGuard): Promise<VisionVerdict> {
  const mkey = (conn.model || '').toLowerCase();
  if (Date.now() - (probeUnknownAt.get(mkey) || 0) < 10 * 60 * 1000) return 'unknown';
  try {
    const probe = () => fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model,
        messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: TINY_PNG } }, { type: 'text', text: 'ok' }] }],
        maxTokens: 4, purpose: 'vision-probe-background',
      }),
      relayTimeoutMs: 10000,
    }, { fetcher: fetch });
    const started = guard ? await guard(probe) : { started: true as const, value: probe() };
    if (!started.started) return 'unknown';
    const r = await started.value;
    if (r.ok) { rememberVision(conn.model, 'yes'); return 'yes'; }
    const d: any = await r.json().catch(() => ({}));
    const t = String(d?.error || '').toLowerCase();
    // 明确因图片/多模态报错 → 判定看不了图并记住；鉴权/额度等无关错误不下结论。
    if (/image|vision|multimodal|图片|图像|多模态|不支持|does not support|unsupported|invalid.{0,20}content|content.{0,10}type/.test(t)) {
      rememberVision(conn.model, 'no');
      return 'no';
    }
    probeUnknownAt.set(mkey, Date.now());
    return 'unknown';
  } catch {
    probeUnknownAt.set(mkey, Date.now());
    return 'unknown';
  }
}

/** 这条连接(通道+模型)能不能收图。已知族/学过的零成本秒答；拿不准才做一次极小探测(结果持久记住)。 */
export async function visionCapability(conn: { baseUrl: string; apiKey: string; model: string }, guard?: PrivatePreparationGuard): Promise<VisionVerdict> {
  // 识图优先级：当前角色模型自己能看就自己看；只有探测/学习到它不支持时，才走系统AI辅助。
  // Claude 官方桥接以前可识图，不在这里硬判 no。
  const k = knownVisionCapability(conn.model);
  if (k !== 'unknown') return k;
  return probeVision(conn, guard);
}

export const VISION_HINT_NO_SYSAI =
  '当前角色模型不能读取这张图片，本轮也没有调用别的窗口或通道代看；这一轮可用的内容只有对方随图发送的文字。支持看图的通道包括 Claude 订阅、GPT 订阅和带视觉的自定义 API。';

/** 系统AI"辅助感官"：看图出一段客观画面描述。走一次性补全(不污染任何缓存前缀)；token 计入该角色分账。 */
export async function describeImagesViaSystemAi(
  images: string[],
  userText: string,
  aiId: string,
): Promise<{ ok: true; desc: string } | { ok: false; noSysAi?: boolean; msg: string }> {
  const sys = resolveSystemAiConn(aiId); // 二九八批：识图按【该角色】的系统AI(角色单独配了就用它、没配用全局)——省钱只给识图角色配贵通道
  if (!sys) return { ok: false, noSysAi: true, msg: '未配置系统AI通道' };
  const ask =
    '客观、具体地描述这几张图片的画面内容：有什么人/物/场景/动作/色彩氛围；图里出现的文字要照录。' +
    '用中文，控制在200字内，只描述看得见的，不评价、不猜测拍摄意图。' +
    (userText ? `（发图的人同时说了：「${userText.slice(0, 100)}」，图里与此相关的细节请描述得更细。）` : '');
  try {
    const r = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: sys.baseUrl, apiKey: sys.apiKey, model: sys.modelOverride || sys.model,
        messages: [{ role: 'user', content: [...images.map((url) => ({ type: 'image_url', image_url: { url } })), { type: 'text', text: ask }] }],
        maxTokens: 400, purpose: 'vision-background',
      }),
      relayTimeoutMs: 50000,
    }, { fetcher: fetch });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, msg: String(d?.error || `HTTP ${r.status}`).slice(0, 160) };
    const u = d?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    const desc = String(d?.text || '').trim();
    if (!desc) return { ok: false, msg: '这次没看出内容' };
    return { ok: true, desc };
  } catch (e: any) {
    return { ok: false, msg: e?.name === 'TimeoutError' ? '看图超时' : (e?.message || '网络问题') };
  }
}

// ===== 联网降级：走后端 /api/relay-search（免费 DuckDuckGo 抓取，无需 key）=====
export interface WebSearchResult { title: string; snippet: string; url: string }

/** 联网查一下。成功→ok:true+results；失败→ok:false+msg(人话，供兜底文案)。绝不抛异常打断聊天。 */
export async function searchWeb(
  query: string,
  count = 5,
): Promise<{ ok: boolean; results?: WebSearchResult[]; msg?: string }> {
  const q = (query || '').trim();
  if (!q) return { ok: false, msg: '空的搜索词' };
  try {
    const r = await fetch('/api/relay-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, count }),
      signal: AbortSignal.timeout(20000),
    });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok || d?.error) return { ok: false, msg: String(d?.error || `HTTP ${r.status}`).slice(0, 160) };
    const results: WebSearchResult[] = Array.isArray(d?.results)
      ? d.results.slice(0, count).map((x: any) => ({
          title: String(x?.title || '').slice(0, 200),
          snippet: String(x?.snippet || '').slice(0, 500),
          url: String(x?.url || '').slice(0, 300),
        }))
      : [];
    return { ok: true, results };
  } catch (e: any) {
    return { ok: false, msg: e?.name === 'TimeoutError' ? '联网搜索超时' : (e?.message || '联网失败') };
  }
}
