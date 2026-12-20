import { dispatchGameAssistantPrompt, gameAssistantForSurface, gameAssistantFrameSettings } from '../../utils/gameAssistantSettings';
import { hasGameAssistantRenderWork, renderGameAssistantMessage } from '../../utils/gameAssistant';
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import katex from 'katex';
import { Check, Code, Copy, Download, Eye, Maximize2, X } from 'lucide-react';
import 'katex/dist/katex.min.css';
import { useAppStore } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { canonicalGameAssistantVariables, collectGameAssistantInitialVariables, deepMergeGameVariables, findGameAssistantWorldbookTarget, formatGameAssistantNarrativeDisplay, parseGameAssistantTriggerCommand, readGameAssistantVariables, syncGameAssistantProfileVariables, writeGameAssistantVariables } from '../../utils/gameAssistant';
import { applyTavernMacros } from '../../utils/tavern';
import { readTavernGlobalVars } from '../../utils/tavernMacros';
import { sanitizeCardHtml } from '../../utils/tavernCard';
import { asciiMathToLatex, safeJsonForInlineScript } from '../../utils/advancedRendering';
import { QUOTED_SPEECH_OPACITY, splitChatTextStyles, STAGE_DIRECTION_OPACITY } from '../../utils/stageDirections';
import { chatArtifactTitle, externalHtmlDependencies, formatChatArtifactBytes, hasExecutableHtml, isFullViewportHtmlApp, isStandaloneHtmlDocument, resolveChatHtmlRenderPolicy, splitChatContentSegments, vaultGameAssistantTemplateFiles, type ChatArtifact } from '../../utils/chatArtifacts';
import { copyText } from '../../utils/clipboard';
import { restoreNamedArtifactFences, vaultNamedArtifactFences } from '../../utils/markdownFences.ts';
import { isolatedFrameHostDocument, FITTED_CONTENT_HEIGHT_SOURCE, SILLYTAVERN_SWIPE_SHIM_SOURCE, TAVERN_API_SHIM_SOURCE, buildChildFrameCsp, literalHttpsHosts } from '../../utils/sandboxFrames.ts';
import { StickerContent } from './StickerContent';
import { saveArtifactWithFallback, type ArtifactSaveResult } from '../../utils/artifactSave';
import { artifactPreviewKind } from '../../utils/artifactPreview';
import { isChoicesFenceLanguage, parseChoicesFence } from '../../utils/chatChoices';
import { ArtifactPreview } from './ArtifactPreview';
import { ChatChoices } from './ChatChoices';

/** 酒馆卡 swipe 桥数据：仅当气泡正文是开场白变体时父页才下发。 */
interface TavernSwipeBridge {
  swipes: string[];
  index: number;
  name?: string;
}

interface Props {
  text: string;
  messageId: string;
  roleId?: string;
  roomId?: string;
  isStreaming?: boolean;
  roleName?: string;
  gameCardMode?: boolean;
  contentWidth?: number;
  textColor?: string;
  actionColor?: string;
  quoteColor?: string;
  htmlRenderingEnabled?: boolean;
  allowRoleBridge?: boolean;
  tavernSwipe?: TavernSwipeBridge;
  onTavernSwipe?: (index: number) => void;
}

function formulaHtml(expression: string, ascii = false, mathMlOnly = false): string {
  try {
    return katex.renderToString(ascii ? asciiMathToLatex(expression) : expression, {
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: mathMlOnly ? 'mathml' : 'htmlAndMathml',
    });
  } catch {
    return expression;
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 超过这个长度的纯文字段不再逐段跑 KaTeX：超长回复里的 `$`/反引号大多不是公式，整段同步排版会卡住主线程。 */
export const FORMULA_RENDER_TEXT_CAP = 12_000;

/**
 * 单块隔离：一个 HTML/文件/文字块渲染抛错时只把这一块降级成原文，其他块和整条消息照常显示；
 * 外层 MessageRenderBoundary 仍兜底整条消息。
 */
class SegmentRenderBoundary extends Component<{ source: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: { source: string }) {
    if (previous.source !== this.props.source && this.state.failed) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <details data-segment-render-error className="chat-system-notice my-1 px-3 py-2 text-xs">
        <summary>这一块内容没能渲染，已按原文保留</summary>
        <button type="button" className="mt-1 underline" onClick={() => void copyText(this.props.source)}>复制原文</button>
        <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words text-[11px]">{this.props.source}</pre>
      </details>
    );
  }
}

function ExternalDependencyNote({ html }: { html: string }) {
  const hosts = useMemo(() => externalHtmlDependencies(html), [html]);
  if (!hosts.length) return null;
  return (
    <p data-html-external-deps className="mt-1 text-[10px] leading-snug text-brown-light/60">
      页面引用了外部资源（{hosts.join('、')}），聊天沙箱离线运行不会加载它们，依赖这些库的部分可能不工作；可下载原件后用浏览器打开。
    </p>
  );
}

function renderFormulaString(text: string, htmlContext = false): string {
  const pattern = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([^\n]+?)\\\)|(^|[^\\])\$([^\n$]+?)\$|`([^`\n]+?)`/g;
  let output = '';
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index || 0;
    output += htmlContext ? text.slice(last, at) : escapeHtml(text.slice(last, at));
    const [, displayA, displayB, inlineA, prefix, inlineB, ascii] = match;
    const mathMlOnly = htmlContext;
    if (displayA != null || displayB != null) output += `<div class="formula-display">${formulaHtml(displayA ?? displayB, false, mathMlOnly)}</div>`;
    else if (inlineA != null) output += formulaHtml(inlineA, false, mathMlOnly);
    else if (inlineB != null) output += `${htmlContext ? (prefix || '') : escapeHtml(prefix || '')}${formulaHtml(inlineB, false, mathMlOnly)}`;
    else if (ascii != null) {
      // 反引号在酒馆语义里是行内代码。含 CJK 字符的内容（如碎影江湖弹幕行
      // `【name：text】`）不是数学公式——KaTeX 会把英文字母变斜体变量、
      // + - / 当运算符排版，弹幕走样。CJK 反引号渲染为行内代码元素，
      // 继承颜色、可换行、字号略大于正文（保留弹幕感）；纯 ASCII 仍走 KaTeX。
      if (CJK_RE.test(ascii)) {
        output += `<code data-inline-code>${htmlContext ? ascii : escapeHtml(ascii)}</code>`;
      } else {
        output += formulaHtml(ascii, true, mathMlOnly);
      }
    }
    last = at + match[0].length;
  }
  output += htmlContext ? text.slice(last) : escapeHtml(text.slice(last));
  return output;
}

const CJK_RE = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

function readVariables(roleId: string): Record<string, unknown> {
  try { return JSON.parse(localStorage.getItem(`tavo-vars:${roleId}`) || '{}'); } catch { return {}; }
}

function writeVariables(roleId: string, value: Record<string, unknown>) {
  try { localStorage.setItem(`tavo-vars:${roleId}`, JSON.stringify(value)); } catch { /* 存储满时只让当前面板继续运行 */ }
}

function readGameVariables(roleId: string): Record<string, unknown> {
  const app = useAppStore.getState();
  const role = app.roles.find((item) => item.id === roleId);
  return readGameAssistantVariables(roleId, role ? collectGameAssistantInitialVariables(role, app.worldbooks) : {});
}

function cachedFrameHeight(roleId: string, messageId: string): number | null {
  try {
    // v4 不继承旧版把展开态、内嵌正文滚动区或额外留白写回初始布局的缓存。
    const value = Number(localStorage.getItem(`tavo-frame-height:v4:${roleId}:${messageId}`));
    return Number.isFinite(value) && value >= 32 && value <= 6000 ? Math.round(value) : null;
  } catch { return null; }
}

function cacheFrameHeight(roleId: string, messageId: string, height: number) {
  try { localStorage.setItem(`tavo-frame-height:v4:${roleId}:${messageId}`, String(Math.round(height))); } catch { /* 高度缓存失败不影响卡片 */ }
}

const NATURAL_HTML_MAX_HEIGHT = 12000;

/**
 * 整视口应用（全屏 canvas 小游戏等）的聊天内嵌框高：钉死在视口比例上，
 * 不随沙箱回报的内容高度增长——否则 height:100% 文档的 scrollHeight≈帧高，
 * 会与父框互相反馈一路追到上限。vh 取稳定视口单位（不随工具栏伸缩），
 * 上下界保证小屏可玩、桌面不霸占整屏。全屏预览仍由 fillViewport 铺 100%。
 */
const VIEWPORT_APP_FRAME_HEIGHT = 'clamp(360px, 62vh, 720px)';

function HtmlFrame({ html, messageId, roleId, roomId, javascript, confirmWrites, foreground, compactViewport = false, naturalViewport = false, fillViewport = false, viewportApp = false, roleBridge = false, darkMode = false, tavernSwipe, onTavernSwipe, allowCardNetwork }: { html: string; messageId: string; roleId: string; roomId?: string; javascript: boolean; confirmWrites: boolean; foreground?: string; compactViewport?: boolean; naturalViewport?: boolean; fillViewport?: boolean; viewportApp?: boolean; roleBridge?: boolean; darkMode?: boolean; tavernSwipe?: TavernSwipeBridge; onTavernSwipe?: (index: number) => void; allowCardNetwork?: boolean }) {
  const [reportedHeight, setReportedHeight] = useState(() => naturalViewport ? 520 : (cachedFrameHeight(roleId, messageId) ?? (compactViewport ? 720 : 220)));
  const [frameReady, setFrameReady] = useState(() => naturalViewport ? false : (!compactViewport || cachedFrameHeight(roleId, messageId) !== null));
  // 'script' = 卡代码真的抛错/缺依赖；'network' = 沙箱按 CSP 拦下面板需要的联网资源。
  // 两类必须分开提示：联网资源被拦不等于脚本坏了（面板本身照常渲染、可点）。
  const [scriptError, setScriptError] = useState<null | 'script' | 'network'>(null);
  const [scriptErrorHosts, setScriptErrorHosts] = useState<string[]>([]);
  const frameId = useRef(`tavo-${Math.random().toString(36).slice(2, 10)}`);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const actionPendingRef = useRef(false);
  const naturalHeightCommittedRef = useRef(false);
  const variablesRef = useRef(roleBridge ? readVariables(roleId) : {});
  // swipe 桥的最新快照放 ref：消息监听器不随每次渲染重挂，校验时仍读最新开场白状态。
  const swipeBridgeRef = useRef<TavernSwipeBridge | undefined>(undefined);
  const swipeCallbackRef = useRef(onTavernSwipe);
  swipeBridgeRef.current = tavernSwipe;
  swipeCallbackRef.current = onTavernSwipe;

  useEffect(() => {
    setScriptError(null);
    setScriptErrorHosts([]);
    if (naturalViewport) {
      naturalHeightCommittedRef.current = false;
      setFrameReady(false);
      // 完整 HTML 先在不可见的中性视窗里完成一次排版，量准后整块出现；
      // 第三方脚本失灵时仍有有界退路，不能留下永久空白。
      const fallback = window.setTimeout(() => setFrameReady(true), 2400);
      return () => window.clearTimeout(fallback);
    }
    if (!compactViewport) { setFrameReady(true); return; }
    if (cachedFrameHeight(roleId, messageId) !== null) { setFrameReady(true); return; }
    setFrameReady(false);
    // 卡内第三方脚本即使语法报错、未触发 ResizeObserver 或首个 postMessage 丢失，
    // 也不能让“正在排版”永久盖住已经可以显示的内容。计时只跟消息身份走，
    // 不能被同一条长回复的流式 HTML 增量反复清零。
    const fallback = window.setTimeout(() => setFrameReady(true), 2400);
    return () => window.clearTimeout(fallback);
  }, [compactViewport, html, messageId, naturalViewport, roleId]);

  useEffect(() => {
    if (!roleBridge) return;
    const syncState = (event: Event) => {
      const detail = (event as CustomEvent<{ roleId?: string }>).detail;
      if (detail?.roleId !== roleId) return;
      iframeRef.current?.contentWindow?.postMessage({
        tavoFrame: frameId.current,
        type: 'state-sync',
        variables: readGameVariables(roleId),
      }, '*');
    };
    window.addEventListener('pgy:game-assistant-vars', syncState);
    return () => window.removeEventListener('pgy:game-assistant-vars', syncState);
  }, [roleBridge, roleId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.tavoFrame !== frameId.current) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (data.type === 'tavern-switch-greeting') {
        // 卡内 SillyTavern.saveChat() 的切开局请求。桥数据只在气泡正文是真实开场白
        // 变体时存在（MessageBubble 侧判过）；这里再核下标界内且不原地踏步，然后走
        // 与 ◀/▶ 按钮同一条 editMessage 落库路——不触发模型、不读写沙箱外存储。
        const bridge = swipeBridgeRef.current;
        const target = Number(data.index);
        if (bridge && Number.isInteger(target) && target >= 0 && target < bridge.swipes.length && target !== bridge.index) {
          swipeCallbackRef.current?.(target);
        }
        return;
      }
      if (data.type === 'html-script-error') {
        const reason = data.reason === 'network' ? 'network' : 'script';
        setScriptError((current) => (current === 'script' ? current : reason));
        setScriptErrorHosts((current) => (current.length ? current : (Array.isArray(data.hosts) ? data.hosts.map((h: unknown) => String(h)).filter(Boolean).slice(0, 4) : [])));
        setFrameReady(true);
        return;
      }
      if (data.type === 'height' && typeof data.height === 'number') {
        if (!Number.isFinite(data.height)) return;
        if (naturalViewport && naturalHeightCommittedRef.current) return;
        // 整视口应用的框高已钉成固定视口值，回报高度不再驱动布局、省掉空转重渲染。
        // naturalViewport 文档仍要靠下面这次提交解除排版前隐藏，不能在这里早退。
        if (viewportApp && !naturalViewport && !compactViewport) return;
        const measured = compactViewport && typeof data.contentHeight === 'number'
          ? (data.contentHeight > 0
            ? Math.min(data.height, data.contentHeight)
            // contentHeight=0 = 段里没有任何可见节点（纯 display:none 的 Scene Note、
            // 隐藏模板等）。此刻不能用 scrollHeight：height:100% 文档的 scrollHeight≈帧高，
            // 会跟缓存/初始高自我反馈，把整段隐形内容留成一个空白大洞——塌到最小高。
            : 0)
          : data.height;
        // 命名 HTML 使用自己的实际文档高度。只在不可见排版阶段接收这一次结果，
        // 随后内部观察器断开，避免 100vh 与父 iframe 形成可见的无限追高反馈。
        const nextHeight = naturalViewport
          ? Math.max(80, Math.min(NATURAL_HTML_MAX_HEIGHT, Math.ceil(measured) + 4))
          : Math.max(compactViewport ? 32 : 80, Math.min(compactViewport ? 6000 : 1800, Math.ceil(measured) + (compactViewport ? 1 : 4)));
        if (naturalViewport) naturalHeightCommittedRef.current = true;
        setReportedHeight((current) => Math.abs(current - nextHeight) <= 3 ? current : nextHeight);
        if (compactViewport || naturalViewport) {
          // 只缓存卡片的初始形态。用户展开小剧场后的高度只用于本次显示，
          // 不能让下次重新进入（默认折叠）继续预留整段展开空间。
          if (compactViewport && data.cacheInitial !== false) cacheFrameHeight(roleId, messageId, nextHeight);
          setFrameReady(true);
        }
        return;
      }
      // 普通聊天 HTML、用户发出的 HTML 和可下载附件只有沙箱内显示能力；
      // 只有角色在游戏助手模式生成的非附件卡片可调用写变量/写世界书/触发发送桥。
      if (!roleBridge) return;
      const currentApp = useAppStore.getState();
      const currentRole = currentApp.roles.find((item) => item.id === roleId);
      const currentSettings = gameAssistantFrameSettings(currentRole, roomId, currentApp.rooms);
      if (data.type === 'trigger-slash' && typeof data.command === 'string' && typeof data.requestId === 'string') {
        const source = event.source as Window | null;
        const finish = (accepted: boolean, message: string) => source?.postMessage({
          tavoFrame: frameId.current,
          type: 'slash-result',
          requestId: data.requestId,
          accepted,
          message,
        }, '*');
        if (actionPendingRef.current) { finish(false, '模拟器正在启动，请不要重复点击'); return; }
        actionPendingRef.current = true;
        try {
          const action = parseGameAssistantTriggerCommand(data.command);
          const app = useAppStore.getState();
          const role = app.roles.find((item) => item.id === roleId);
          if (!role || !currentSettings.enabled || currentSettings.rendering?.actions === false) throw new Error('此处的游戏卡发送操作已关闭');
          if (action.writes.length && currentSettings.rendering?.worldbookWrites === false) throw new Error('世界书写入已关闭');
          const pendingBooks = new Map<string, { book: (typeof app.worldbooks)[number]; entries: (typeof app.worldbooks)[number]['entries'] }>();
          const initial = collectGameAssistantInitialVariables(role, app.worldbooks);
          for (const write of action.writes) {
            const target = findGameAssistantWorldbookTarget(role, app.worldbooks, write);
            if (!target) throw new Error('找不到卡片要更新的角色档案，请重新导入这张游戏卡');
            const current = pendingBooks.get(target.book.id)?.entries || target.book.entries;
            const entries = current.map((entry, index) => index === target.entryIndex ? { ...entry, content: write.entryContent } : entry);
            pendingBooks.set(target.book.id, { book: target.book, entries });
            if (currentSettings.variables) syncGameAssistantProfileVariables(roleId, initial, write.entryContent);
          }
          for (const pending of pendingBooks.values()) app.updateWorldbook(pending.book.id, { entries: pending.entries });
          void Promise.resolve(dispatchGameAssistantPrompt(useChatStore.getState(), roleId, roomId, action.prompt)).catch((error) => finish(false, error instanceof Error ? error.message : '发送失败'));
          finish(true, '档案已写入，正在生成开局…');
        } catch (error) {
          finish(false, error instanceof Error ? error.message : '模拟器启动失败');
        } finally {
          actionPendingRef.current = false;
        }
        return;
      }
      if (data.type === 'tavern-send-user' && typeof data.text === 'string' && data.text.trim()) {
        // 卡内 /send：仅 roleBridge 帧可达；帧内手势/冷却/次数闸 + 父页单飞/actions/confirmWrites。
        if (currentRole && currentSettings.enabled && currentSettings.rendering?.actions !== false && !actionPendingRef.current) {
          const label = `发送消息「${String(data.text).slice(0, 40)}${String(data.text).length > 40 ? '…' : ''}」`;
          if (!confirmWrites || window.confirm(`这张角色卡想要${label}，是否允许？`)) {
            actionPendingRef.current = true;
            void Promise.resolve(dispatchGameAssistantPrompt(useChatStore.getState(), roleId, roomId, String(data.text)))
              .catch(() => {}).finally(() => { actionPendingRef.current = false; });
          }
        }
        return;
      }
      if (data.type === 'mvu-state' && data.variables && typeof data.variables === 'object') {
        const app = useAppStore.getState();
        const role = app.roles.find((item) => item.id === roleId);
        if (!role || !currentSettings.enabled || !currentSettings.variables) return;
        const current = readGameAssistantVariables(roleId, collectGameAssistantInitialVariables(role, app.worldbooks));
        writeGameAssistantVariables(roleId, deepMergeGameVariables(current, canonicalGameAssistantVariables(data.variables)));
        return;
      }
      if (data.type !== 'mutation' || typeof data.key !== 'string') return;
      const label = data.op === 'unset' ? `删除变量「${data.key}」` : `修改变量「${data.key}」`;
      const accepted = currentSettings.enabled && currentSettings.variables && (!confirmWrites || window.confirm(`这张角色卡想要${label}，是否允许？`));
      if (accepted) {
        const next = { ...variablesRef.current };
        const storageKey = `${data.scope || 'chat'}:${data.key}`;
        if (data.op === 'unset') delete next[storageKey]; else next[storageKey] = data.value;
        variablesRef.current = next;
        writeVariables(roleId, next);
      }
      (event.source as Window | null)?.postMessage({ tavoFrame: frameId.current, type: 'mutation-result', requestId: data.requestId, accepted }, '*');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [compactViewport, confirmWrites, messageId, naturalViewport, roleBridge, roleId, roomId, viewportApp]);

  const srcDoc = useMemo(() => {
    const safeHtml = javascript ? html : sanitizeCardHtml(html);
    // iframe 画布透明，卡内继承注入基础色的文字最终落在父页底色上。
    // 取真实页面底色喂给沙箱内对比度看护；读不到回退白底，由候选色兜底。主题翻转经 darkMode dep 重测。
    const canvasBg = (() => {
      try {
        const probe = (el: Element | null) => {
          if (!el) return null;
          const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/.exec(getComputedStyle(el).backgroundColor);
          if (!m) return null;
          const a = m[4] == null ? 1 : (m[4].includes('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
          return a > 0 ? { r: +m[1], g: +m[2], b: +m[3] } : null;
        };
        return probe(document.querySelector('.chat-ambient')) ?? probe(document.body) ?? probe(document.documentElement) ?? { r: 255, g: 255, b: 255 };
      } catch { return { r: 255, g: 255, b: 255 }; }
    })();
    const vars = safeJsonForInlineScript(roleBridge ? variablesRef.current : {});
    const statData = safeJsonForInlineScript(roleBridge ? readGameVariables(roleId) : {});
    const currentMessage = roleBridge ? useChatStore.getState().messages.find((row) => row.id === messageId && (roomId ? row.roomId === roomId : !row.roomId && row.aiId === roleId)) : undefined;
    const messageBody = safeJsonForInlineScript(currentMessage?.content || html);
    // SillyTavern 兼容快照：开场白消息给完整 swipes + 当前 swipe_id；其余消息 chat 仍
    // 存在但 swipes 只含本条（酒馆语义：非开局消息没有可切的备选开场白）。
    const swipeBridge = tavernSwipe && Number.isInteger(tavernSwipe.index) && tavernSwipe.index >= 0 && tavernSwipe.index < tavernSwipe.swipes.length ? tavernSwipe : undefined;
    const stChat = safeJsonForInlineScript({
      swipes: swipeBridge ? swipeBridge.swipes.map((line) => String(line)) : [currentMessage?.content || html],
      swipe_id: swipeBridge ? swipeBridge.index : 0,
      mes: swipeBridge ? String(swipeBridge.swipes[swipeBridge.index]) : (currentMessage?.content || html),
      is_user: false,
      name: swipeBridge?.name || '',
    });
    const api = `<script>(function(){
      var frame=${JSON.stringify(frameId.current)}, messageId=${JSON.stringify(messageId)}, roleBridge=${roleBridge ? 'true' : 'false'}, vars=${vars}, statData=${statData}, stChat=${stChat}, stSwipeBase=${swipeBridge ? swipeBridge.index : 0}, seq=0, pending={}, pendingSlash={}, ownFg=${JSON.stringify(foreground || '')}, canvasBg=${JSON.stringify(canvasBg)};
      function sk(key,scope){return (scope||'chat')+':'+key}
      function pathParts(path){return Array.isArray(path)?path.map(String):String(path||'').replace(/\\[(?:"([^"]+)"|'([^']+)'|(\\d+))\\]/g,function(_,a,b,c){return '.'+(a||b||c)}).split('.').filter(Boolean)}
      function getAt(root,path,fallback){var cur=root,parts=pathParts(path);for(var i=0;i<parts.length;i++){if(cur==null||!Object.prototype.hasOwnProperty.call(Object(cur),parts[i]))return fallback;cur=cur[parts[i]]}return cur===undefined?fallback:cur}
      function setAt(root,path,value){var parts=pathParts(path),cur=root;for(var i=0;i<parts.length;i++){var key=parts[i];if(i===parts.length-1){cur[key]=value;break}if(!cur[key]||typeof cur[key]!=='object')cur[key]={};cur=cur[key]}return root}
      function mergeState(target,patch){if(!patch||typeof patch!=='object'||Array.isArray(patch))return target;Object.keys(patch).forEach(function(key){var value=patch[key];if(value&&typeof value==='object'&&!Array.isArray(value)&&target[key]&&typeof target[key]==='object'&&!Array.isArray(target[key]))mergeState(target[key],value);else{try{target[key]=JSON.parse(JSON.stringify(value))}catch(error){target[key]=value}}});return target}
      function send(op,key,value,scope,previous){if(!roleBridge)return;var requestId=frame+':'+(++seq);pending[requestId]={key:key,scope:scope||'chat',previous:previous};parent.postMessage({tavoFrame:frame,type:'mutation',requestId:requestId,op:op,key:key,value:value,scope:scope||'chat'},'*');}
      var api={
        get:function(key,fallback,scope){var k=sk(key,scope);return Object.prototype.hasOwnProperty.call(vars,k)?vars[k]:fallback},
        set:function(key,value,scope){var k=sk(key,scope),old=vars[k];vars[k]=value;send('set',key,value,scope,old);return value},
        update:function(key,value,scope){var k=sk(key,scope),old=vars[k],next=(old&&typeof old==='object'&&value&&typeof value==='object')?Object.assign(Array.isArray(old)?[]:{},old,value):value;vars[k]=next;send('update',key,next,scope,old);return next},
        unset:function(key,scope){var k=sk(key,scope),old=vars[k];delete vars[k];send('unset',key,null,scope,old);return old}
      };
      window.tavo=api;window.TavoJS=api;
      // 酒馆「切开局」兼容垫片（sandboxFrames.ts 导出，本段 api 脚本先于卡脚本执行）。
      ${SILLYTAVERN_SWIPE_SHIM_SOURCE}
      // 酒馆助手通用 API 面：垫片随 api 脚本注入所有带脚本帧；写操作（/send、变量外发）
      // 只在 roleBridge 帧真正生效，私聊/附件帧里调了也只是无害空转 + console.warn。
      ${TAVERN_API_SHIM_SOURCE}
      function feedback(message,ok){
        var old=document.getElementById('__tavo_feedback');if(old)old.remove();
        var box=document.createElement('div');box.id='__tavo_feedback';box.setAttribute('role','status');
        box.textContent=String(message||'');box.style.cssText='position:fixed;left:50%;bottom:18px;z-index:2147483647;transform:translateX(-50%);max-width:86%;padding:10px 14px;border-radius:12px;background:'+(ok?'rgba(31,120,80,.96)':'rgba(145,48,63,.96)')+';color:white;font:600 13px/1.45 system-ui,sans-serif;text-align:center;box-shadow:0 8px 28px rgba(0,0,0,.35)';
        document.body.appendChild(box);setTimeout(function(){if(box.parentNode)box.remove()},3200);
      }
      // sandbox 不开放原生模态框，把卡片 alert 改成页面内可见提示。
      window.alert=function(message){feedback(message,false)};
      // SillyTavern/酒馆助手环境自带 toastr 全局；缺它卡片会整段 ReferenceError。映射到面板内反馈条。
      window.toastr=Object.assign({success:function(m){feedback(m,true)},info:function(m){feedback(m,true)},warning:function(m){feedback(m,false)},error:function(m){feedback(m,false)},clear:function(){},remove:function(){}},window.toastr||{});
      // 错误提示交给外层卡片，避免 body 隐藏或作者 CSS 把提示也藏起来。
      // 失败分两类：'script'=卡代码真抛错/缺依赖；'network'=沙箱按策略拦下面板要用的联网资源
      // （connect-src 'none' → fetch/XHR 报 TypeError）。面板本身已运行、可点，提示必须区分，
      // 不能把联网缺口误报成“脚本未能运行”；真脚本错误永远优先于联网提示。
      var cspBlockedHosts=[];
      var scriptFailureKind=null;
      function reportFailure(kind){
        if(scriptFailureKind==='script')return;
        if(scriptFailureKind==='network'&&kind==='network')return;
        scriptFailureKind=kind;
        parent.postMessage({tavoFrame:frame,type:'html-script-error',reason:kind,hosts:cspBlockedHosts},'*');
      }
      function failureKind(reason){
        var text=String((reason&&(reason.stack||reason.message))||reason||'');
        return /failed to fetch|load failed|network ?error|net::|fetch failed|err_internet|err_network/i.test(text)?'network':'script';
      }
      function scriptFailure(reason){reportFailure(failureKind(reason))}
      // 「加载阶段」= 页面脚本启动到 load 后 1500ms 内。此阶段的脚本错误照旧立即上报：
      // 缺垫片/依赖的 ReferenceError、语法错、初始化崩都在这里，通常意味着页面没跑起来。
      // load 没触发时 loadPhase 恒真，等于一切错误立即报——保守方向不静默。
      var loadPhase=true;
      addEventListener('load',function(){setTimeout(function(){loadPhase=false},1500)});
      // 加载结束后由用户交互（pointer/touch/mouse/键盘/持续拖动）带出的运行期错误：
      // 单次多是页面临时分支缺陷（比如先 pointerdown 读未初始化状态），不打扰用户；
      // 只在 10 秒滑窗内累计 ≥3 次才报横幅——那说明页面在持续出错。
      // 被压下的单次仍 console.warn 留在沙箱控制台可排查；非交互路径（定时器/自发异步）立即报。
      var lastGestureAt=0,runtimeHits=[];
      var GESTURE_EVENTS=['pointerdown','pointerup','pointermove','mousedown','mouseup','mousemove','touchstart','touchmove','touchend','click','keydown'];
      for(var gi=0;gi<GESTURE_EVENTS.length;gi++)addEventListener(GESTURE_EVENTS[gi],function(){lastGestureAt=Date.now()},true);
      function runtimeFailure(reason){
        if(loadPhase||!(lastGestureAt&&Date.now()-lastGestureAt<=1600)){scriptFailure(reason);return}
        try{console.warn('[pgy-frame] 交互期脚本错误已计入抑制窗口',reason)}catch(e){}
        var now=Date.now();runtimeHits.push(now);
        runtimeHits=runtimeHits.filter(function(t){return now-t<=10000});
        if(runtimeHits.length>=3){runtimeHits.length=0;scriptFailure(reason)}
      }
      document.addEventListener('securitypolicyviolation',function(e){
        if(!e)return;
        var host=String(e.blockedURI||'').replace(/^[a-z][a-z0-9+.-]*:\\/\\//i,'').split('/')[0];
        if(host&&cspBlockedHosts.indexOf(host)<0&&cspBlockedHosts.length<4)cspBlockedHosts.push(host);
        // 联网/子资源类指令被拦=面板确实尝试用在线资源；字体/图片等装饰类被拦不单独报。
        if(/^(connect-src|media-src|frame-src|worker-src|object-src|script-src|default-src)/.test(String(e.violatedDirective||'')))reportFailure('network');
      });
      addEventListener('error',function(event){if(event.message)runtimeFailure(event.error||event.message)});
      addEventListener('unhandledrejection',function(event){runtimeFailure(event.reason)});
      window.triggerSlash=function(command){return new Promise(function(resolve,reject){
        if(!roleBridge){var disabled=new Error('普通 HTML 不能调用角色操作');feedback(disabled.message,false);reject(disabled);return}
        if(typeof command!=='string'||command.length>64000){var err=new Error('启动指令为空或过长');feedback(err.message,false);reject(err);return}
        var requestId=frame+':slash:'+(++seq);pendingSlash[requestId]={resolve:resolve,reject:reject};
        parent.postMessage({tavoFrame:frame,type:'trigger-slash',requestId:requestId,command:command},'*');
        setTimeout(function(){var p=pendingSlash[requestId];if(!p)return;delete pendingSlash[requestId];var timeoutError=new Error('模拟器启动超时，请重试');feedback(timeoutError.message,false);p.reject(timeoutError)},15000);
      })};
      // SillyTavern/MVU 显示层兼容面：卡可读写当前角色变量，但仍在
      // sandbox + connect-src none 内，不能读父页、Cookie或把数据发出去。
      window.getCurrentMessageId=function(){return messageId};
      function variableEnvelope(){return Object.assign({},statData,{stat_data:statData,display_data:statData})}
      function replaceMvuState(next){
        if(!roleBridge)return Promise.resolve(variableEnvelope());
        if(!next||typeof next!=='object')return Promise.resolve(variableEnvelope());
        var body=next.stat_data&&typeof next.stat_data==='object'?next.stat_data:(next.display_data&&typeof next.display_data==='object'?next.display_data:next);
        mergeState(statData,body);
        parent.postMessage({tavoFrame:frame,type:'mvu-state',variables:body},'*');
        var result=variableEnvelope();
        return Promise.resolve(window.eventEmit&&window.Mvu&&window.Mvu.events?window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED,result):null).then(function(){return result});
      }
      window.getChatMessages=function(){return [{message_id:messageId,role:'assistant',message:${messageBody},data:variableEnvelope()}]};
      window.getAllVariables=variableEnvelope;
      window.getVariables=window.getAllVariables;
      window.TavernHelper=Object.assign({},window.TavernHelper||{}, {
        getVariables:function(){return variableEnvelope()},
        setVariables:function(next){return replaceMvuState(next)},
        getChatMessages:window.getChatMessages,
        getCurrentMessageId:window.getCurrentMessageId
      });
      var compatEvents={};
      window.eventOn=function(name,fn){if(typeof fn!=='function')return;var key=String(name),list=compatEvents[key]||(compatEvents[key]=[]);list.push(fn)};
      window.eventOnce=function(name,fn){if(typeof fn!=='function')return;var wrap=function(){var list=compatEvents[String(name)]||[];compatEvents[String(name)]=list.filter(function(item){return item!==wrap});return fn.apply(null,arguments)};window.eventOn(name,wrap)};
      window.eventEmit=async function(name){var args=Array.prototype.slice.call(arguments,1),list=(compatEvents[String(name)]||[]).slice();for(var i=0;i<list.length;i++)await list[i].apply(null,args)};
      window.Mvu=Object.assign({},window.Mvu||{}, {
        events:Object.assign({},window.Mvu&&window.Mvu.events||{}, {
          VARIABLE_INITIALIZED:'mag_variable_initialized',
          VARIABLE_UPDATE_STARTED:'mag_variable_update_started',
          COMMAND_PARSED:'mag_command_parsed',
          VARIABLE_UPDATE_ENDED:'mag_variable_update_ended',
          BEFORE_MESSAGE_UPDATE:'mag_before_message_update',
          SINGLE_VARIABLE_UPDATED:'mag_variable_updated'
        }),
        getMvuData:function(){return variableEnvelope()},
        replaceMvuData:function(next){return replaceMvuState(next)}
      });
      window.waitGlobalInitialized=async function(){return true};
      window.errorCatched=function(fn){return async function(){try{return await fn.apply(this,arguments)}catch(error){console.error(error);feedback('状态栏脚本读取失败',false)}}};
      // 外部脚本在无网络沙箱中不会加载；给常见的简单 jQuery 写法一层本地 DOM 兼容，
      // 让角色页的点击、切换、输入和 class/style 操作不因只缺 CDN 而整段停掉。
      function tinyQuery(value,root){
        var ready=function(fn){if(typeof fn!=='function')return;if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',fn,{once:true});else setTimeout(fn,0)};
        if(typeof value==='function'){ready(value);return}
        var nodes=[];try{
          if(value&&value.nodes)nodes=value.nodes.slice();
          else if(typeof value==='string'&&/^\\s*</.test(value)){var template=document.createElement('template');template.innerHTML=value.trim();nodes=Array.from(template.content.children)}
          else if(typeof value==='string')nodes=Array.from((root||document).querySelectorAll(value));
          else if(value&&typeof value.length==='number'&&!value.nodeType&&value!==window)nodes=Array.from(value);
          else if(value)nodes=[value];
        }catch(error){}
        var api={nodes:nodes,length:nodes.length,ready:ready,get:function(index){return index===undefined?nodes.slice():nodes[index<0?nodes.length+index:index]},eq:function(index){return tinyQuery(api.get(index))},first:function(){return tinyQuery(nodes[0])},each:function(fn){nodes.forEach(function(node,index){fn.call(node,index,node)});return api},text:function(next){if(next===undefined)return nodes[0]&&nodes[0].textContent||'';nodes.forEach(function(node){node.textContent=String(next)});return api},html:function(next){if(next===undefined)return nodes[0]&&nodes[0].innerHTML||'';nodes.forEach(function(node){node.innerHTML=String(next)});return api},val:function(next){if(next===undefined)return nodes[0]&&nodes[0].value;nodes.forEach(function(node){node.value=next});return api},on:function(name,selector,fn){if(typeof selector==='function'){fn=selector;selector=null}String(name||'').split(/\\s+/).filter(Boolean).forEach(function(eventName){nodes.forEach(function(node){node.addEventListener(eventName,function(event){var target=selector&&event.target&&event.target.closest?event.target.closest(selector):node;if(!selector||target&&node.contains(target))return fn&&fn.call(target,event)})})});return api},one:function(name,fn){nodes.forEach(function(node){node.addEventListener(name,fn,{once:true})});return api},trigger:function(name){nodes.forEach(function(node){node.dispatchEvent(new Event(name,{bubbles:true,cancelable:true}))});return api},click:function(fn){return typeof fn==='function'?api.on('click',fn):(nodes.forEach(function(node){node.click()}),api)},addClass:function(name){var list=String(name||'').split(/\\s+/).filter(Boolean);nodes.forEach(function(node){node.classList.add.apply(node.classList,list)});return api},removeClass:function(name){var list=String(name||'').split(/\\s+/).filter(Boolean);nodes.forEach(function(node){node.classList.remove.apply(node.classList,list)});return api},toggleClass:function(name,force){nodes.forEach(function(node){if(force===undefined)node.classList.toggle(name);else node.classList.toggle(name,!!force)});return api},hasClass:function(name){return !!(nodes[0]&&nodes[0].classList.contains(name))},attr:function(name,next){if(next===undefined&&typeof name==='string')return nodes[0]&&nodes[0].getAttribute(name);nodes.forEach(function(node){if(name&&typeof name==='object')Object.keys(name).forEach(function(key){node.setAttribute(key,name[key])});else if(next==null)node.removeAttribute(name);else node.setAttribute(name,next)});return api},prop:function(name,next){if(next===undefined)return nodes[0]&&nodes[0][name];nodes.forEach(function(node){node[name]=next});return api},css:function(name,next){if(next===undefined&&typeof name==='string')return nodes[0]?getComputedStyle(nodes[0])[name]:undefined;nodes.forEach(function(node){if(name&&typeof name==='object')Object.keys(name).forEach(function(key){node.style[key]=name[key]});else node.style[name]=next});return api},show:function(){nodes.forEach(function(node){node.style.display=''});return api},hide:function(){nodes.forEach(function(node){node.style.display='none'});return api},toggle:function(){nodes.forEach(function(node){node.style.display=getComputedStyle(node).display==='none'?'':'none'});return api},fadeIn:function(){return api.show()},fadeOut:function(){return api.hide()},find:function(selector){var found=[];nodes.forEach(function(node){found=found.concat(Array.from(node.querySelectorAll(selector)))});return tinyQuery(found)},closest:function(selector){return tinyQuery(nodes.map(function(node){return node.closest&&node.closest(selector)}).filter(Boolean))},append:function(value){nodes.forEach(function(node){if(typeof value==='string')node.insertAdjacentHTML('beforeend',value);else if(value&&value.nodeType)node.appendChild(value.cloneNode(true))});return api},prepend:function(value){nodes.forEach(function(node){if(typeof value==='string')node.insertAdjacentHTML('afterbegin',value);else if(value&&value.nodeType)node.insertBefore(value.cloneNode(true),node.firstChild)});return api},empty:function(){nodes.forEach(function(node){node.replaceChildren()});return api},remove:function(){nodes.forEach(function(node){node.remove()});return api},data:function(name,next){if(next===undefined)return nodes[0]&&nodes[0].dataset&&nodes[0].dataset[name];nodes.forEach(function(node){if(node.dataset)node.dataset[name]=next});return api}};
        for(var i=0;i<nodes.length;i++)api[i]=nodes[i];return api;
      }
      tinyQuery.fn={jquery:'tavo-dom-compat'};tinyQuery.each=function(value,fn){Object.keys(value||{}).forEach(function(key){fn.call(value[key],key,value[key])})};tinyQuery.extend=function(target){for(var i=1;i<arguments.length;i++)Object.assign(target,arguments[i]||{});return target};
      window.$=window.$||tinyQuery;window.jQuery=window.jQuery||window.$;
      // Tailwind/Lucide/Feather 的 CDN 缺席不应让后续原生交互初始化一起抛错。
      window.tailwind=window.tailwind||{config:{}};window.lucide=window.lucide||{createIcons:function(){}};window.feather=window.feather||{replace:function(){}};
      window._=Object.assign({},window._||{}, {
        get:function(root,path,fallback){return getAt(root,path,fallback)},
        set:function(root,path,value){return setAt(root,path,value)},
        add:function(a,b){return Number(a||0)+Number(b||0)},
        clamp:function(value,min,max){return Math.min(Number(max),Math.max(Number(min),Number(value)))},
        has:function(root,path){return getAt(root,path,undefined)!==undefined},
        unset:function(root,path){var parts=pathParts(path),cur=root;for(var i=0;i<parts.length-1;i++){cur=cur&&cur[parts[i]];if(cur==null)return false}return cur?delete cur[parts[parts.length-1]]:false},
        update:function(root,path,fn){var next=typeof fn==='function'?fn(getAt(root,path,undefined)):fn;setAt(root,path,next);return root},
        cloneDeep:function(value){try{return JSON.parse(JSON.stringify(value))}catch(error){return value}},
        isArray:Array.isArray,
        isObject:function(value){return value!==null&&typeof value==='object'},
        pickBy:function(root,predicate){var out={};Object.keys(root||{}).forEach(function(key){if(predicate(root[key],key))out[key]=root[key]});return out}
      });
      document.addEventListener('DOMContentLoaded',function(){setTimeout(function(){window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED,variableEnvelope())},0)},{once:true});
      window.addEventListener('message',function(e){var d=e.data;if(!d||d.tavoFrame!==frame)return;
        if(d.type==='measure-request'){if(typeof scheduleInitial==='function')scheduleInitial();else if(typeof reportNow==='function')reportNow();return}
        if(d.type==='state-sync'&&d.variables&&typeof d.variables==='object'){
          Object.keys(statData).forEach(function(key){delete statData[key]});mergeState(statData,d.variables);
          Promise.resolve(window.eventEmit&&window.Mvu&&window.Mvu.events?window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED,variableEnvelope()):null).then(function(){if(typeof reportNow==='function')reportNow()});return
        }
        if(d.type==='mutation-result'){var p=pending[d.requestId];if(!p)return;if(!d.accepted){var k=sk(p.key,p.scope);if(p.previous===undefined)delete vars[k];else vars[k]=p.previous}delete pending[d.requestId];return}
        if(d.type==='slash-result'){var s=pendingSlash[d.requestId];if(!s)return;delete pendingSlash[d.requestId];feedback(d.message,d.accepted);if(d.accepted)s.resolve(d.message);else s.reject(new Error(d.message||'模拟器启动失败'))}
      });
      // 游戏卡显示策略：历史正文控制永远不属于“本轮最新剧情”；纯正文不应再套自己的纵向滚动条。
      // 只处理明确的历史交互控件，以及没有任何交互后代的纯文字容器；所有未知卡内 UI 都按结构保留，绝不依赖栏目名称白名单。
      function normalizeGameCardFlow(){
        if(!${compactViewport ? 'true' : 'false'}||!document.body)return;
        var historyRe=/(?:历史|过往|旧)(?:第\\s*[零〇一二三四五六七八九十百千万\\d]+\\s*层)?\\s*(?:正文|原文|剧情)|(?:第\\s*[零〇一二三四五六七八九十百千万\\d]+\\s*层|上一层|前一层)\\s*(?:历史)?\\s*(?:正文|原文|剧情)|history\\s*(?:layer|text|narrative)/i;
        var controls=document.querySelectorAll('details,summary,button,[role="button"],[role="tab"]');
        for(var h=0;h<controls.length;h++){
          var control=controls[h],label=String(control.textContent||'').replace(/\\s+/g,' ').trim().slice(0,120);
          if(!label||!historyRe.test(label))continue;
          var target=control.closest('details')||control;
          target.setAttribute('data-tavo-history-control','true');
        }
        var nodes=document.body.querySelectorAll('article,main,section,div,p,pre,blockquote');
        for(var i=0;i<nodes.length;i++){
          var el=nodes[i];
          if(el.hasAttribute('data-tavo-flow-expanded')||el.closest('details')||el.closest('[data-tavo-history-control]'))continue;
          if(el.querySelector('button,input,select,textarea,summary,nav,[role="button"],[role="tab"],[role="tablist"],[role="dialog"],[contenteditable="true"]'))continue;
          var text=String(el.textContent||'').trim();if(text.length<80)continue;
          var style=getComputedStyle(el),scrolls=style.overflowY==='auto'||style.overflowY==='scroll';
          if(!scrolls||el.scrollHeight<=el.clientHeight+3)continue;
          el.setAttribute('data-tavo-flow-expanded','true');
          el.style.setProperty('height','auto','important');
          el.style.setProperty('min-height','0','important');
          el.style.setProperty('max-height','none','important');
          el.style.setProperty('overflow-y','visible','important');
        }
      }
      // 对比度看护：卡 HTML 面板可以写死深/浅底色，而我们的基础字色随 App 主题注入（foreground）。
      // 只挑“继承了注入基础色”的文字——底色换到对比度不足时就地改亮/暗候选；卡作者自设颜色一律不动。
      function pgyParseColor(v){
        v=String(v||'').trim();
        var h=/^#([0-9a-f]{3,8})$/i.exec(v);
        if(h){var s=h[1],n=s.length;if(n===3||n===4)return{r:parseInt(s[0]+s[0],16),g:parseInt(s[1]+s[1],16),b:parseInt(s[2]+s[2],16),a:n===4?parseInt(s[3]+s[3],16)/255:1};if(n===6||n===8)return{r:parseInt(s.slice(0,2),16),g:parseInt(s.slice(2,4),16),b:parseInt(s.slice(4,6),16),a:n===8?parseInt(s.slice(6,8),16)/255:1}}
        var m=/rgba?\\(\\s*([\\d.eE+-]+)[\\s,]+([\\d.eE+-]+)[\\s,]+([\\d.eE+-]+)(?:[\\s,/]+([\\d.]+%?))?\\s*\\)/i.exec(v);if(!m)return null;
        var a=m[4]==null?1:(String(m[4]).indexOf('%')>=0?parseFloat(m[4])/100:parseFloat(m[4]));return{r:+m[1],g:+m[2],b:+m[3],a:isNaN(a)?1:a}
      }
      // ownFg 是十六进制/任意 CSS 色——先用 style 赋值归一成 rgb() 再解析，保证比较成立。
      var pgyOurs=(function(){try{var probe=document.createElement('span');probe.style.color=ownFg||'';return pgyParseColor(probe.style.color||ownFg)}catch(e){return pgyParseColor(ownFg)}})();
      function pgyLum(c){function f(v){v=v/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)}return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b)}
      function pgyOver(fg,bg){var a=fg.a+(1-fg.a)*bg.a;return a<=0?{r:0,g:0,b:0,a:0}:{r:(fg.a*fg.r+(1-fg.a)*bg.a*bg.r)/a,g:(fg.a*fg.g+(1-fg.a)*bg.a*bg.g)/a,b:(fg.a*fg.b+(1-fg.a)*bg.a*bg.b)/a,a:1}}
      function pgyNormCssColor(t){try{var p=document.createElement('span');p.style.color=String(t||'');return pgyParseColor(p.style.color||'')}catch(e){return null}}
      // “底板”与“装饰薄雾”的分界：背景图/渐变取各色标最大 alpha，≥0.35 才算卡自画表面；
      // 卡常画一层 5% 纹理或 pseudo 花纹装饰——那层不算底板，低对比文字仍要兜底可读。
      function pgyImageIsSurface(img){
        if(!img||img==='none')return false;
        if(img.indexOf('url(')>=0)return true;
        // 函数括号里的逗号先换空格（rgba(1,2,3,.5) → rgba(1 2 3 .5)），再按顶层逗号切色标；
        // 每个色标只取开头的“函数/十六进制/关键字”本体，位置 35px/35% 不干扰。
        var safe=String(img).replace(/\\([^()]*\\)/g,function(g){return g.replace(/,/g,' ')});
        safe=safe.replace(/\\)\\s*$/,'');  // 只剥渐变函数自己的收尾括号，色函数的闭括号要留住
        var tokens=safe.split(','),maxA=0;
        for(var i=0;i<tokens.length;i++){
          var t=tokens[i].trim().replace(/^[a-z-]*gradient\\(/i,'').trim();
          if(/^[-\\d.]+(deg|rad|turn|grad)\\b|^to\\s|^at\\s|^circle\\b|^ellipse\\b/.test(t))continue;
          var cm=/^([a-zA-Z-]+\\([^()]*\\)|#[0-9a-fA-F]+|[a-zA-Z]+)/.exec(t);
          if(!cm)continue;
          var ct=cm[1];
          if(/^transparent\\b/i.test(ct))continue;
          // 空格分隔的 4 段函数色补 '/'（rgba(143 46 46 0.05) → .../ 0.05），否则解析失败。
          var fm=/^([a-zA-Z-]+)\\((.*)\\)$/.exec(ct);
          if(fm&&ct.indexOf('/')<0){var nums=fm[2].trim().split(/\\s+/);if(nums.length>=4)ct=fm[1]+'('+nums.slice(0,3).join(' ')+' / '+nums.slice(3).join(' ')+')'}
          var c=pgyNormCssColor(ct);
          if(c){if(c.a>maxA)maxA=c.a;continue}
          if(fm)return true;  // var()/color-mix 识别不了 → 保守当底板
        }
        return maxA>=0.35;
      }
      // authored=卡自画底板（实色/渐变/图片/伪元素面）——卡自带配色原样保留；只有落到我们画布上的字才担可读责任。
      function pgyEffBg(el){
        var acc={r:canvasBg.r,g:canvasBg.g,b:canvasBg.b,a:1},found=false,p=el;
        while(p&&p.nodeType===1){
          var cs=getComputedStyle(p),c=pgyParseColor(cs.backgroundColor);
          if(c&&c.a>0){acc=pgyOver(c,acc);if(c.a>=0.35)found=true;if(c.a>=0.999)break}
          if(pgyImageIsSurface(cs.backgroundImage))found=true;
          if(p===el||p===el.parentElement){for(var k=0;k<2;k++){var pe=getComputedStyle(p,k===0?'::before':'::after');if(pe){var pc=pgyParseColor(pe.backgroundColor);if(pc&&pc.a>=0.35)found=true;if(pgyImageIsSurface(pe.backgroundImage))found=true}}}
          p=p.parentElement;
        }
        return{color:acc,authored:found}
      }
      function pgyRatio(fg,bg){var l1=pgyLum(fg),l2=pgyLum(bg);return l1>l2?(l1+0.05)/(l2+0.05):(l2+0.05)/(l1+0.05)}
      function pgyHsl(c){var r=c.r/255,g=c.g/255,b=c.b/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,s=0,h=0,d=mx-mn;if(d){s=l>0.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?((g-b)/d+(g<b?6:0)):mx===g?(b-r)/d+2:(r-g)/d+4;h/=6}return{h:h,s:s,l:l}}
      function pgyHslRgb(h,s,l){function f(p,q,t){if(t<0)t+=1;if(t>1)t-=1;if(t<1/6)return p+(q-p)*6*t;if(t<1/2)return q;if(t<2/3)return p+(q-p)*(2/3-t)*6;return p}var q=l<0.5?l*(1+s):l+s-l*s,p=2*l-q;if(s<=0)return{r:l*255,g:l*255,b:l*255};return{r:f(p,q,h+1/3)*255,g:f(p,q,h)*255,b:f(p,q,h-1/3)*255}}
      // 卡色保色相只调亮度：往“能到 4.5”的方向步进，够不到就取途中最优。
      function pgyFixColor(cur,bg){
        var hsl=pgyHsl(cur),dir=pgyLum(bg)<0.18?1:-1,best=cur,bestR=pgyRatio(cur,bg);
        for(var i=1;i<=20;i++){
          var l=Math.min(1,Math.max(0,hsl.l+dir*i*0.05));
          var c=pgyHslRgb(hsl.h,hsl.s,l),r=pgyRatio(c,bg);
          if(r>=4.5)return c;
          if(r>bestR){bestR=r;best=c}
          if(l===0||l===1)break;
        }
        return best;
      }
      var pgyFixedColors=typeof WeakMap!=='undefined'?new WeakMap():null;
      function pgyEnsureContrast(){
        try{
          var ours=pgyOurs||pgyParseColor(ownFg);if(!ours||!document.body)return;
          var nodes=document.body.querySelectorAll('*');
          for(var i=0;i<nodes.length;i++){
            var el=nodes[i],hasText=false;
            for(var j=0;j<el.childNodes.length;j++){var ch=el.childNodes[j];if(ch.nodeType===3&&String(ch.textContent||'').trim()){hasText=true;break}}
            if(!hasText)continue;
            var cs=getComputedStyle(el);if(cs.display==='none'||cs.visibility==='hidden')continue;
            var cur=pgyParseColor(cs.color),flagged=pgyFixedColors&&pgyFixedColors.get(el);
            var base=flagged?flagged.orig:cur;
            if(!base)continue;
            var isOurs=Math.abs(base.r-ours.r)<2&&Math.abs(base.g-ours.g)<2&&Math.abs(base.b-ours.b)<2;
            var info=pgyEffBg(el),bg=info.color;
            // 我们改过色的卡字：卡后来自己画出底板→把颜色还卡（卡自带配色优先）。
            if(flagged&&!isOurs&&info.authored){el.style.removeProperty('color');pgyFixedColors.delete(el);continue}
            if(!flagged&&!isOurs&&info.authored)continue;
            if(pgyRatio(base,bg)>=4.5){if(flagged){el.style.removeProperty('color');pgyFixedColors.delete(el)}continue}
            var pick=isOurs
              ?(pgyRatio({r:245,g:247,b:250,a:1},bg)>=pgyRatio({r:16,g:20,b:24,a:1},bg)?{r:245,g:247,b:250}:{r:16,g:20,b:24})
              :pgyFixColor(base,bg);
            var want='rgb('+Math.round(pick.r)+','+Math.round(pick.g)+','+Math.round(pick.b)+')';
            if(!flagged&&pgyFixedColors)pgyFixedColors.set(el,{orig:cur});
            if(el.style.color!==want)el.style.setProperty('color',want);
          }
        }catch(e){}
      }
      var pgyContrastTimer=0;
      function pgyQueueContrast(){clearTimeout(pgyContrastTimer);pgyContrastTimer=setTimeout(pgyEnsureContrast,140)}
      pgyQueueContrast();document.addEventListener('DOMContentLoaded',pgyQueueContrast);addEventListener('load',pgyQueueContrast);
      // 主题切换/折叠展开都靠交互事件即时重测；属性翻主题（如卡内 class/data-theme）由属性观察兜底，不做定时轮询以免多卡常驻耗电。
      document.addEventListener('toggle',pgyQueueContrast,true);document.addEventListener('click',pgyQueueContrast,true);document.addEventListener('change',pgyQueueContrast,true);
      try{new MutationObserver(function(muts){for(var k=0;k<muts.length;k++){if(muts[k].type==='attributes'||muts[k].addedNodes.length){pgyQueueContrast();break}}}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','data-theme','data-mode']})}catch(e){}
      // 卡片常按独立网页写 100vh/800px 外壳，scrollHeight 会把末尾空画布也塞进聊天。
      // 贴底测高仅量可见文字/控件/媒体及其邻近外框（与 GameCardPlay 共用 sandboxFrames 的同一份
      // 源码，含 position:fixed 底锚规则）；不改写卡内 height、min-height、overflow，
      // 因而按钮、弹层和内部滚动仍按原卡规则工作。
      ${FITTED_CONTENT_HEIGHT_SOURCE}
      var reportTimer=0,lastReported=-1;
      function reportNow(){try{
        normalizeGameCardFlow();
        var full=document.documentElement.scrollHeight;
        var fitted=${compactViewport ? 'fittedContentHeight()' : '0'};
        var chosen=fitted>0?Math.min(full,fitted):full;
        if(Math.abs(chosen-lastReported)<=2)return;lastReported=chosen;
        parent.postMessage({tavoFrame:frame,type:'height',height:full,contentHeight:fitted,cacheInitial:${compactViewport ? 'initialCacheReport' : 'true'}},'*')
      }catch(e){}}
      function scheduleReport(){clearTimeout(reportTimer);reportTimer=setTimeout(reportNow,180)}
      ${naturalViewport ? `
      // 完整网页先在不可见视窗中排版，稳定后只提交一次真实文档高度。
      // 提交后永久断开观察器；100vh 只以校准视窗为参照，不会和父层循环追高。
      var initialPending=true,observer=null,hardTimer=0;
      function finishInitial(){if(!initialPending)return;initialPending=false;clearTimeout(reportTimer);clearTimeout(hardTimer);try{observer&&observer.disconnect()}catch(e){}reportNow()}
      function scheduleInitial(){if(!initialPending)return;clearTimeout(reportTimer);reportTimer=setTimeout(finishInitial,220)}
      try{observer=new ResizeObserver(scheduleInitial);observer.observe(document.documentElement)}catch(e){}
      addEventListener('load',scheduleInitial);setTimeout(scheduleInitial,0);hardTimer=setTimeout(finishInitial,1400);
      try{document.fonts&&document.fonts.ready&&document.fonts.ready.then(scheduleInitial)}catch(e){}
      ` : compactViewport ? `
      // 游戏卡先在固定校准视窗内静默排版；连续 360ms 无尺寸变化后只提交一次。
      // 提交后断开观察，避免 100vh 随 iframe 高度互相追逐形成页面上下漂移。
      var initialPending=true,initialCacheReport=true,observer=null,hardTimer=0;
      function finishInitial(){if(!initialPending)return;initialPending=false;clearTimeout(reportTimer);clearTimeout(hardTimer);try{observer&&observer.disconnect()}catch(e){}reportNow();initialCacheReport=false}
      function scheduleInitial(){if(!initialPending)return;clearTimeout(reportTimer);reportTimer=setTimeout(finishInitial,360)}
      try{observer=new ResizeObserver(scheduleInitial);observer.observe(document.documentElement)}catch(e){}
      addEventListener('load',scheduleInitial);setTimeout(scheduleInitial,0);hardTimer=setTimeout(finishInitial,1400);
      try{document.fonts&&document.fonts.ready&&document.fonts.ready.then(scheduleInitial)}catch(e){}
      function reportInteraction(){if(initialPending)return;clearTimeout(reportTimer);reportTimer=setTimeout(reportNow,140)}
      document.addEventListener('toggle',reportInteraction,true);document.addEventListener('click',reportInteraction,true);document.addEventListener('change',reportInteraction,true);
      ` : `
      try{new ResizeObserver(scheduleReport).observe(document.documentElement)}catch(e){}addEventListener('load',scheduleReport);setTimeout(scheduleReport,0);try{document.fonts&&document.fonts.ready&&document.fonts.ready.then(scheduleReport)}catch(e){}
      `}
    })();</script>`;
    // 整视口应用不能吃 height:auto 改写：它的画布/覆盖层就是按视口尺寸排的，
    // 改成 auto 会让 height:100% 失去参照、帧高被内容撑到视口外。
    const compactGuardStyle = naturalViewport && !viewportApp
      ? '<style data-tavo-natural-preview-guard>html,body{height:auto!important;min-height:0!important;max-height:none!important;overflow-y:auto!important;overflow-x:hidden!important}</style>'
      : compactViewport
        ? '<style data-tavo-compact-guard>html,body{height:auto!important;min-height:0!important;max-height:none!important;overflow-y:hidden!important}details:not([open]){height:auto!important;min-height:0!important;max-height:none!important;overflow:hidden!important}details:not([open])>:not(summary){display:none!important}[data-tavo-history-control="true"]{display:none!important}</style>'
        : '';
    // 守卫放在卡片自带 style 之后，避免模型后写的固定高度重新盖过折叠规则。
    // color-scheme:light dark 与 sandboxFrames 外壳同款：让嵌套画布随 App 手动 scheme 保持透明，
    // 缺省时深色主题下画布被浏览器强制涂成不透明白（卡片周围白边）。
    // 一〇二七批·卡联网：开关开时按 C 混合方案放宽（img/media 放 https:，connect/font/style 用静态白名单）；
    // 关闭时逐字节等于旧值——默认分支保留字面量，既有源码锁测试仍能匹配。
    const csp = allowCardNetwork
      ? buildChildFrameCsp({ allow: true, hosts: literalHttpsHosts(html) })
      : "default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'";
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html{color-scheme:light dark}html,body{margin:0;padding:0;background:transparent;color:${foreground || 'inherit'};font:inherit;overflow-x:hidden}img,video{max-width:100%;height:auto}.formula-display{overflow-x:auto;padding:.3rem 0;text-align:center}${katexCssFix}</style>${api}</head><body>${safeHtml}${compactGuardStyle}</body></html>`;
  }, [compactViewport, darkMode, foreground, html, javascript, messageId, naturalViewport, roleBridge, roleId, roomId, tavernSwipe, allowCardNetwork]);
  const frameUrl = useMemo(() => URL.createObjectURL(allowCardNetwork
    ? new Blob([isolatedFrameHostDocument(srcDoc, { net: { allow: true, hosts: literalHttpsHosts(html) } })], { type: 'text/html' })
    : new Blob([isolatedFrameHostDocument(srcDoc, { allowLocalMedia: true })], { type: 'text/html' })), [srcDoc, allowCardNetwork, html]);
  useEffect(() => () => URL.revokeObjectURL(frameUrl), [frameUrl]);

  return (
    <div
      className={`min-w-0 max-w-full ${fillViewport ? 'h-full' : ''}`}
      data-card-viewport={compactViewport ? 'compact' : undefined}
      style={{
        overflowAnchor: compactViewport ? 'none' : undefined,
        position: compactViewport && !frameReady ? 'relative' : undefined,
        minHeight: compactViewport && !frameReady ? 32 : undefined,
        overflow: compactViewport && !frameReady ? 'hidden' : undefined,
      }}
    >
      {scriptError === 'script' && (
        <details data-html-script-error className="chat-system-notice my-2 px-3 py-2 text-xs">
          <summary>这份页面的脚本未能运行</summary>
          <div>代码可能不完整、依赖沙箱不加载的外网脚本，或用到了当前页面不支持的功能。页面其余部分仍可尝试点击；可以复制原文检查，聊天记录仍然保留。</div>
        </details>
      )}
      {scriptError === 'network' && (
        <details data-html-script-error data-script-error-reason="network" className="chat-system-notice my-2 px-3 py-2 text-xs">
          <summary>这块面板需要联网资源，聊天沙箱未加载</summary>
          <div>{allowCardNetwork
            ? `这张卡已允许联网，但它访问的${scriptErrorHosts.length ? `（${scriptErrorHosts.join('、')}）` : ''}不在卡内写明的地址里，仍被拦下；可下载原件后用浏览器打开。`
            : `面板脚本本身在跑，但它要访问的在线资源${scriptErrorHosts.length ? `（${scriptErrorHosts.join('、')}）` : ''}被沙箱拦下——联网功能（在线音乐/字体/数据接口等）不可用，其余部分仍可点击；可在角色设置里打开「允许这个角色的卡联网」。`}</div>
        </details>
      )}
      {compactViewport && !frameReady && (
        <div className="flex h-8 items-center justify-center text-[10px] tracking-[0.12em] text-brown-light/45">正在排版游戏卡…</div>
      )}
      <iframe
        ref={iframeRef}
        title="高级渲染内容"
        sandbox="allow-scripts allow-modals allow-forms"
        src={frameUrl}
        onLoad={() => {
          const requestMeasure = () => iframeRef.current?.contentWindow?.postMessage({ tavoFrame: frameId.current, type: 'measure-request' }, '*');
          requestMeasure();
          window.setTimeout(requestMeasure, 260);
          window.setTimeout(requestMeasure, 900);
        }}
        className="block w-full border-0 bg-transparent"
        style={{
          // 元素级 color-scheme：嵌套画布要随嵌入方的已用 scheme 保持透明，元素声明必须
          // 覆盖 App 的 light/dark 两种——缺一就被浏览器强制涂白（卡片四周白边）。
          colorScheme: 'light dark',
          height: fillViewport ? '100%' : reportedHeight,
          // 整视口应用钉固定视口高，回报高度一律不参与布局（全屏态保持 100%）。
          ...(viewportApp && !fillViewport ? { height: VIEWPORT_APP_FRAME_HEIGHT } : {}),
          ...(compactViewport && !frameReady ? { position: 'absolute', inset: '0 0 auto 0', visibility: 'hidden', pointerEvents: 'none' } : {}),
          ...(naturalViewport && !frameReady ? { visibility: 'hidden', pointerEvents: 'none' } : {}),
        }}
        data-natural-html-preview={naturalViewport ? true : undefined}
        data-fullscreen-html-preview={fillViewport ? true : undefined}
        data-viewport-app={viewportApp ? true : undefined}
        data-advanced-render-frame
      />
    </div>
  );
}

// iframe 不能读取父页面 CSS，保留 KaTeX 最关键的字体回落；完整 KaTeX CSS 仍用于普通文字公式。
const katexCssFix = '.katex{font-size:1.05em;white-space:nowrap}.katex-display{display:block;margin:.4em 0;overflow-x:auto;overflow-y:hidden}';

function downloadArtifact(artifact: ChatArtifact): void {
  // 三级回退的最后一级：传统 a.download。
  // 下载永远用惰性二进制 MIME；HTML/SVG 的执行型 MIME 只交给下方无同源权限的 sandbox 预览。
  const url = URL.createObjectURL(new Blob([artifact.body], { type: 'application/octet-stream' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = artifact.name;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const SAVE_RESULT_LABEL: Partial<Record<ArtifactSaveResult, string>> = { saved: '已保存', shared: '已分享' };

function ArtifactBar({ artifact, onFullscreen, previewing, onTogglePreview }: { artifact: ChatArtifact; onFullscreen?: () => void; previewing?: boolean; onTogglePreview?: () => void }) {
  const [copied, setCopied] = useState(false);
  const [saveLabel, setSaveLabel] = useState('');
  const savingRef = useRef(false);
  const title = useMemo(() => chatArtifactTitle(artifact), [artifact]);
  const save = () => {
    if (savingRef.current) return;
    savingRef.current = true;
    // 保存面板 → 系统分享（iOS PWA 可“存储到文件”）→ a.download；必须在本次点击里同步发起。
    void saveArtifactWithFallback(artifact, () => downloadArtifact(artifact))
      .then((result) => { const label = SAVE_RESULT_LABEL[result]; if (label) { setSaveLabel(label); window.setTimeout(() => setSaveLabel(''), 1500); } })
      .catch(() => downloadArtifact(artifact))
      .finally(() => { savingRef.current = false; });
  };
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-t-xl border border-b-0 border-cream-dark/25 dark:border-accent/15 bg-cream-dark/12 dark:bg-white/[0.04] px-2.5 py-1.5 text-[10px] text-brown-light/65" data-chat-artifact-name={artifact.name}>
      <span className="min-w-0 flex-1 truncate">{title} · {formatChatArtifactBytes(artifact.body)}</span>
      <button type="button" className="inline-flex min-h-7 items-center gap-1 px-1.5 text-accent/80" onPointerDown={(event) => event.stopPropagation()} onClick={async (event) => { event.stopPropagation(); const ok = await copyText(artifact.body); if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 1200); } }}>
        {copied ? <Check size={12} /> : <Copy size={12} />}{copied ? '已复制' : '复制'}
      </button>
      {onTogglePreview && <button type="button" className="inline-flex min-h-7 items-center gap-1 px-1.5 text-accent/80" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onTogglePreview(); }} aria-pressed={!!previewing} data-chat-artifact-preview-toggle>{previewing ? <Code size={12} /> : <Eye size={12} />}{previewing ? '原文' : '预览'}</button>}
      {onFullscreen && <button type="button" className="inline-flex min-h-7 items-center gap-1 px-1.5 text-accent/80" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onFullscreen(); }} aria-label="全屏显示 HTML"><Maximize2 size={12} />全屏</button>}
      <button type="button" className="inline-flex min-h-7 items-center gap-1 px-1.5 text-accent/80" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); save(); }}>
        {saveLabel ? <><Check size={12} />{saveLabel}</> : <><Download size={12} />下载</>}
      </button>
    </div>
  );
}

/** 普通文件卡：md/csv/json 可在“预览/原文”间切换；预览全是 React 文字节点。 */
function FileArtifactBlock({ artifact, body }: { artifact: ChatArtifact; body: string }) {
  const previewKind = useMemo(() => artifactPreviewKind({ name: artifact.name, language: artifact.language, body }), [artifact.name, artifact.language, body]);
  const [previewing, setPreviewing] = useState(false);
  return (
    <div className="min-w-0 max-w-full" data-chat-artifact="file">
      <ArtifactBar artifact={artifact} previewing={previewing} onTogglePreview={previewKind ? () => setPreviewing((value) => !value) : undefined} />
      {previewKind && previewing
        ? <ArtifactPreview kind={previewKind} text={body} fileName={artifact.name} />
        : <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-b-xl border border-cream-dark/25 dark:border-accent/15 bg-cream-dark/8 dark:bg-black/10 px-3 py-2.5 text-[11px] leading-relaxed">{body}</pre>}
    </div>
  );
}

function FullscreenHtmlPreview({ artifact, html, messageId, roleId, javascript, confirmWrites, allowCardNetwork, onClose }: { artifact: ChatArtifact; html: string; messageId: string; roleId: string; javascript: boolean; confirmWrites: boolean; allowCardNetwork?: boolean; onClose: () => void }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', onKeyDown); };
  }, [onClose]);
  const title = useMemo(() => chatArtifactTitle(artifact, html), [artifact, html]);
  return createPortal(
    <div className="fixed inset-0 z-[2147483000] flex h-[100dvh] w-screen flex-col bg-cream dark:bg-[#11100f]" role="dialog" aria-modal="true" aria-label={`${title}全屏预览`} data-chat-html-fullscreen onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      <div className="flex min-h-12 shrink-0 items-center gap-3 border-b border-cream-dark/30 dark:border-white/10 px-3 pt-[env(safe-area-inset-top)]">
        <span className="min-w-0 flex-1 truncate text-sm text-brown dark:text-[#edf1f7]">{title}</span>
        <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-brown-light active:bg-cream-dark/25 dark:text-[#edf1f7] dark:active:bg-white/10" onClick={onClose} aria-label="关闭全屏"><X size={20} /></button>
      </div>
      <div className="min-h-0 flex-1">
        <HtmlFrame html={html} messageId={`${messageId}:fullscreen`} roleId={roleId} javascript={javascript} confirmWrites={confirmWrites} fillViewport allowCardNetwork={allowCardNetwork} />
      </div>
    </div>,
    document.body,
  );
}

export function AdvancedMessageContent({ text, messageId, roleId = 'global', roomId, isStreaming = false, roleName, gameCardMode = false, contentWidth = 100, textColor, actionColor, quoteColor, htmlRenderingEnabled = true, allowRoleBridge = false, tavernSwipe, onTavernSwipe }: Props) {
  const currentRole = useAppStore((state) => state.roles.find((role) => role.id === roleId));
  const allowCardNetwork = !!currentRole?.allowCardNetwork;
  const currentRoom = useAppStore((state) => roomId ? state.rooms.find((room) => room.id === roomId) : undefined);
  const worldbooks = useAppStore((state) => state.worldbooks);
  const effectiveRole = useMemo(() => currentRole ? { ...currentRole, gameAssistant: gameAssistantForSurface(currentRole, currentRoom) } : undefined, [currentRole, currentRoom]);
  // 外观或角色脚本开关变化不重跑显示模板，防止无关设置让卡片重新初始化。
  const templateRole = useMemo(() => currentRole ? { ...currentRole, gameAssistant: gameAssistantForSurface(currentRole, currentRoom) } : undefined,
    [currentRole?.id, currentRole?.name, currentRole?.worldbookIds, currentRole?.gameAssistant?.enabled,
      currentRole?.gameAssistant?.templates, currentRole?.gameAssistant?.renderTemplates,
      currentRole?.gameAssistant?.renderContentInjection, currentRole?.gameAssistant?.source,
      currentRole?.gameAssistant?.initialVariables, currentRoom?.gameAssistantEnabled]);
  const [displayTemplate, setDisplayTemplate] = useState<{ key: object; text: string; warning?: string } | null>(null);
  const javascriptMode = useAppStore((state) => state.advancedRenderJavascript);
  const confirmWrites = useAppStore((state) => state.tavoJsConfirm);
  const formulaEnabled = useAppStore((state) => state.formulaRenderEnabled);
  const choicesEnabled = useAppStore((state) => state.choicesRenderEnabled !== false);
  const darkMode = useAppStore((state) => state.darkMode) === 'dark';
  const userName = useAppStore((state) => state.userProfile?.name || '用户');
  const templateInput = useMemo(() => ({ text, role: templateRole, worldbooks, userName, vault: vaultGameAssistantTemplateFiles(text) }), [text, templateRole, worldbooks, userName]);
  const needsTemplate = !isStreaming && allowRoleBridge && !!templateRole && hasGameAssistantRenderWork(templateRole, templateInput.vault.text, worldbooks);
  useEffect(() => {
    if (!needsTemplate || !templateInput.role) return;
    let cancelled = false;
    void renderGameAssistantMessage(templateInput.role, templateInput.vault.text, templateInput.worldbooks, templateInput.userName).then((result) => {
      if (!cancelled) setDisplayTemplate({ key: templateInput, text: restoreNamedArtifactFences(result.text, templateInput.vault), warning: result.warning });
    });
    return () => { cancelled = true; };
  }, [templateInput, needsTemplate]);
  const templateReady = displayTemplate?.key === templateInput;
  const displayedText = needsTemplate && templateReady ? displayTemplate.text : text;
  const [fullscreenSegment, setFullscreenSegment] = useState<number | null>(null);
  const segments = useMemo(() => {
    const artifactVault = gameCardMode ? vaultGameAssistantTemplateFiles(displayedText) : vaultNamedArtifactFences(displayedText);
    // 一〇二六批：显示层全量宏——{{getvar}} 状态栏能读到角色 stat_data（只读快照，
    // 显示渲染不落写）；时钟/随机按展示时刻取值，与酒馆渲染口径一致。
    const expanded = applyTavernMacros(artifactVault.text, {
      user: userName,
      char: roleName,
      vars: roleId ? readGameAssistantVariables(roleId) : undefined,
      globalVars: readTavernGlobalVars(),
    });
    return splitChatContentSegments(restoreNamedArtifactFences(expanded, artifactVault));
  }, [displayedText, userName, roleName, roleId, gameCardMode]);
  // 有模板时等同一输入快照求值完成后才挂载可执行卡，避免原稿/成稿脚本执行两遍。
  if (needsTemplate && !templateReady) return <div role="status" className="min-h-10 py-2 text-[11px] text-brown-light/60">正在处理卡片模板…</div>;
  return (
    <div className={gameCardMode ? 'min-w-0 max-w-full space-y-0' : 'min-w-0 max-w-full space-y-2'} data-advanced-message={messageId}>
      {needsTemplate && templateReady && displayTemplate.warning && <p role="status" className="text-[11px] text-rose-warm">{displayTemplate.warning}</p>}
      {segments.map((segment, index) => <SegmentRenderBoundary key={index} source={segment.source || segment.body}>{renderSegment(segment, index)}</SegmentRenderBoundary>)}
    </div>
  );

  function renderSegment(segment: (typeof segments)[number], index: number) {
    {
        if (segment.type === 'html') {
          // 不在原始 HTML/JS 字符串里做公式正则替换：脚本和 CSS 中的 `$` 不是数学定界符，误改会破坏卡片。
          const body = segment.body;
          // 游戏卡长期允许模型用无文件名的 ```html 围栏包住状态栏；它仍算角色卡。
          // 只有 filename=/file: 明确命名的 HTML 才是可交付附件，永远不给角色状态桥。
          const { roleBridge: segmentRoleBridge, renderHtml, javascript: enableJs } = resolveChatHtmlRenderPolicy({
            htmlRenderingEnabled,
            allowRoleBridge,
            explicitName: segment.artifact.explicitName,
            javascriptMode,
            gameRendering: effectiveRole?.gameAssistant.rendering,
            hasScript: hasExecutableHtml(body),
          });
          // 裸写的整份 HTML 文档（不带围栏名、downloadable=false）同样是可交付产物：
          // 在普通聊天里也给操作条——复制/下载原件、全屏预览——否则全屏小游戏连入口都没有。
          // 游戏卡模式里的酒馆卡段（无名非附件）照旧不挂条，碎影那套卡规则一行不动。
          const bareDocument = !segment.downloadable && isStandaloneHtmlDocument(body);
          // 「整视口应用」（canvas/fixed 覆盖层 + innerWidth/100vh/height:100%/inset:0 度量）：
          // 不参与自然测高也不吃 height:auto 改写，iframe 用固定视口高，游戏画布才能被看见。
          const viewportApp = !gameCardMode && isFullViewportHtmlApp(body);
          const showArtifactBar = (segment.downloadable && (!gameCardMode || segment.artifact.explicitName))
            || (!gameCardMode && bareDocument);
          if (!renderHtml) {
            return (
              <div key={index} className="min-w-0 max-w-full" data-chat-artifact={showArtifactBar ? 'html-source' : undefined}>
                {showArtifactBar && <ArtifactBar artifact={segment.artifact} />}
                <pre className={`${showArtifactBar ? 'rounded-b-xl' : 'rounded-xl'} max-h-72 overflow-auto whitespace-pre-wrap break-words border border-cream-dark/25 dark:border-accent/15 bg-cream-dark/8 dark:bg-black/10 px-3 py-2.5 text-[11px] leading-relaxed`}>{body}</pre>
              </div>
            );
          }
          return (
            <div key={index} className="min-w-0 max-w-full" data-chat-artifact={showArtifactBar ? 'html' : undefined}>
              {showArtifactBar && <ArtifactBar artifact={segment.artifact} onFullscreen={() => setFullscreenSegment(index)} />}
              <div className={showArtifactBar ? 'overflow-hidden rounded-b-xl border border-cream-dark/25 dark:border-accent/15' : undefined}>
                <HtmlFrame html={body} messageId={messageId} roleId={roleId} roomId={roomId} javascript={enableJs} confirmWrites={confirmWrites} foreground={gameCardMode ? (textColor || (darkMode ? '#edf1f7' : '#344054')) : undefined} compactViewport={gameCardMode && !showArtifactBar} naturalViewport={showArtifactBar && !viewportApp} viewportApp={viewportApp} roleBridge={segmentRoleBridge} darkMode={darkMode} tavernSwipe={tavernSwipe} onTavernSwipe={onTavernSwipe} allowCardNetwork={allowCardNetwork} />
              </div>
              {!enableJs && hasExecutableHtml(body) && (
                <p data-html-js-disabled className="mt-1 text-[10px] leading-snug text-brown-light/60">此页面含脚本，已按设置关闭</p>
              )}
              {showArtifactBar && <ExternalDependencyNote html={body} />}
              {fullscreenSegment === index && <FullscreenHtmlPreview artifact={segment.artifact} html={body} messageId={messageId} roleId={roleId} javascript={enableJs} confirmWrites={confirmWrites} allowCardNetwork={allowCardNetwork} onClose={() => setFullscreenSegment(null)} />}
            </div>
          );
        }
        if (segment.type === 'file') {
          const fileCard = <FileArtifactBlock key={index} artifact={segment.artifact} body={segment.body} />;
          // ```choices 围栏（未命名）→ React 按钮组；只认角色消息，开关关闭或格式不合规时原样显示为文件卡。
          const choiceOptions = choicesEnabled && !segment.artifact.explicitName && isChoicesFenceLanguage(segment.artifact.language)
            ? parseChoicesFence(segment.body)
            : null;
          if (choiceOptions) return <ChatChoices key={index} options={choiceOptions} messageId={messageId} roleId={roleId} roomId={roomId} fallback={fileCard} />;
          return fileCard;
        }
        const displayBody = gameCardMode ? formatGameAssistantNarrativeDisplay(segment.body) : segment.body;
        const paragraphs = gameCardMode ? displayBody.split(/\n{2,}/).filter(Boolean) : [displayBody];
        return (
          <div
            key={index}
            className={gameCardMode ? 'space-y-3.5 mx-auto' : undefined}
            data-game-card-narrative={gameCardMode ? true : undefined}
            style={gameCardMode ? { width: `${Math.max(60, Math.min(100, contentWidth))}%`, color: textColor } : undefined}
          >
            {paragraphs.map((paragraph, paragraphIndex) => (
              <p key={paragraphIndex} className="whitespace-pre-wrap">
                <StickerContent text={paragraph} renderText={(plainText) => splitChatTextStyles(plainText).map((part, partIndex) => {
                  const className = part.tone === 'action' ? 'stage-direction-text' : part.tone === 'quote' ? 'quoted-speech-text' : undefined;
                  const style = part.tone === 'action'
                    ? { color: actionColor || 'inherit', opacity: STAGE_DIRECTION_OPACITY }
                    : part.tone === 'quote'
                      ? { color: quoteColor || 'var(--color-accent)', opacity: QUOTED_SPEECH_OPACITY }
                      : undefined;
                  return formulaEnabled && part.text.length <= FORMULA_RENDER_TEXT_CAP
                    ? <span key={partIndex} className={className} style={style} dangerouslySetInnerHTML={{ __html: renderFormulaString(part.text) }} />
                    : <span key={partIndex} className={className} style={style}>{part.text}</span>;
                })} />
              </p>
            ))}
          </div>
        );
    }
  }
}
