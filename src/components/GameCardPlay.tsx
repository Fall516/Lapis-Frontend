import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileInput, Send, RotateCcw, History, Check, Sparkles, BookMarked, Regex, TriangleAlert, Trash2, Dices, Users } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useGameCards, useCardPlay, hasSavedCardGame, savedCardGameIds, rewireCardCast, type Conn, type CardChar } from '../stores/gameCardStore';
import { cardAvatarSource, extractCardCandidates, extractCardJsonFromPng, extractCardJsonFromWebp, extractCardPackageResources, normalizeCard, makeCardCover, applyCardMacros, cardMacroContext, resolveCharxVisuals, sanitizeCardHtml, splitHtmlSegments, type GameCard } from '../utils/tavernCard';
import { extractCharxCard, readCardTextFile, CHARX_PACKAGE_MAX_BYTES } from '../utils/cardFile';
import { readGameAssistantVariables } from '../utils/gameAssistant';
import { readTavernGlobalVars } from '../utils/tavernMacros';
import { parsePresetFile, parseWorldbookFile, parseRegexFile, parseTavernJsonText, assemblePreset, assemblePresetDepthTail, applyRegex } from '../utils/tavern';
import { playerName } from '../utils/gameMilestone';
import { RoleAvatar } from './RoleAvatar';
import { Expl } from './Expl';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { builtinStarterCard, findBuiltinStarterCard, builtinNightStoreCard, findBuiltinNightStoreCard } from '../utils/builtinGameCard';
import { resolveGameCardKpConn, resolveGameCardRoleConn, selectableGameCardKpConnections } from '../utils/gameCardKp';
import { buildRecentGameCardChatContext } from '../utils/gameCardContinuity';
import { conversationKeyFor, useChatStore } from '../stores/chatStore';
import { isolatedFrameHostDocument, FITTED_CONTENT_HEIGHT_SOURCE, buildChildFrameCsp, literalHttpsHosts } from '../utils/sandboxFrames.ts';
import { externalHtmlDependencies } from '../utils/chatArtifacts.ts';

// 平行时空 · 游戏卡模式：玩别的老师做的酒馆(SillyTavern)角色/游戏卡。
// 可带自家角色同行：卡的系统当 KP 跑剧情，你和角色分别做出反应（角色走各自通道）。
// 卡的状态栏这类 HTML 面板普遍靠**卡自带的 <script> 画内容**，所以放进沙箱 iframe 里跑
// （sandbox 只给 allow-scripts：脚本被关在小盒子里，碰不到 App 的页面/数据，比直接内联更安全）。

// ── 沙箱 iframe：跑卡自带的 HTML+JS 面板，高度由内部汇报自适应 ──
function HtmlFrame({ html, allowNetwork }: { html: string; allowNetwork?: boolean }) {
  const [h, setH] = useState(160);
  const idRef = useRef(`gc${Math.random().toString(36).slice(2, 9)}`);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      // 贴底测高=可见内容的包围盒底边（折叠 details/100vh 空壳/fixed 底锚层都不会虚报）；
      // scrollHeight 至少是视口高，只作上限不作量。极小面板给一个能点开的下限。
      if (d && d.gcFrame === idRef.current && typeof d.h === 'number') setH(Math.min(1600, Math.max(28, Math.ceil(d.h) + 2)));
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);
  const srcdoc = useMemo(() => {
    const reporter = `<script>(function(){var id=${JSON.stringify(idRef.current)};${FITTED_CONTENT_HEIGHT_SOURCE}
      function send(){try{var full=document.documentElement.scrollHeight;var fitted=fittedContentHeight();parent.postMessage({gcFrame:id,h:fitted>0?Math.min(full,fitted):full},'*')}catch(e){}}try{new ResizeObserver(send).observe(document.body)}catch(e){}window.addEventListener('load',send);setInterval(send,900);send();})();<\/script>`;
    // color-scheme:light dark 与 sandboxFrames 外壳同款声明——文档支持嵌入方任一已用
    // scheme，嵌套画布才允许透明；缺省时深色 App 主题下画布被强制涂白（卡片四周白边）。
    // 一〇二七批·卡联网：开关开时按 C 混合方案放宽（关闭时逐字节等于旧值——默认分支保留字面量）。
    const csp = allowNetwork
      ? buildChildFrameCsp({ allow: true, hosts: literalHttpsHosts(html) })
      : "default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'";
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html{color-scheme:light dark}html,body{margin:0;padding:0;background:transparent;}img{max-width:100%;}</style></head><body>${html}${reporter}</body></html>`;
  }, [html, allowNetwork]);
  const frameUrl = useMemo(() => URL.createObjectURL(allowNetwork
    ? new Blob([isolatedFrameHostDocument(srcdoc, { net: { allow: true, hosts: literalHttpsHosts(html) } })], { type: 'text/html' })
    : new Blob([isolatedFrameHostDocument(srcdoc, { allowLocalMedia: true })], { type: 'text/html' })), [srcdoc, allowNetwork, html]);
  useEffect(() => () => URL.revokeObjectURL(frameUrl), [frameUrl]);
  return (
    <iframe sandbox="allow-scripts" src={frameUrl} title="卡片面板"
      // 元素级 color-scheme 才是嵌套画布透明的真闸：嵌入方已用 scheme 必须落在
      // 元素声明的支持集内，否则浏览器把画布强制涂成不透明白（深色 App 下的白边/白块）。
      className="w-full rounded-xl border border-accent/12 bg-transparent" style={{ height: h, colorScheme: 'light dark' }} />
  );
}

// 卡内嵌了外链资源(CDN 库/字体/媒体)时给一行说明：沙箱离线运行不会加载它们——与聊天侧
// ExternalDependencyNote 同口径，避免「播放器没声音/样式不对」看起来像渲染坏了。
function FrameDepsNote({ html }: { html: string }) {
  const hosts = useMemo(() => externalHtmlDependencies(html), [html]);
  if (!hosts.length) return null;
  return (
    <p className="text-[10px] text-brown-light/55 leading-snug px-1">
      这块面板引用了外部资源（{hosts.join('、')}）；卡片面板离线沙箱里不会加载它们，依赖外网的功能（如在线音乐）不会生效。
    </p>
  );
}

// ── KP 输出渲染：卡自带正则(显示层)→宏→切段：html 段进沙箱 iframe(脚本能跑)，文本段照常 ──
// depth=酒馆语义的「距对话末尾条数」：卡正则的 minDepth/maxDepth 按它生效（如播放器只画最近N条）。
const KpBubble = memo(function KpBubble({ text, card, depth = 0 }: { text: string; card: GameCard; depth?: number }) {
  const allowNetwork = !!card.allowNetwork;
  const segs = useMemo(() => {
    const withRegex = card.regexEntries.length
      ? applyRegex([{ id: 'card', name: 'card', entries: card.regexEntries }], text, 2, depth)
      : text;
    // 一〇二六批：正则渲染结果过全量宏（卡字段/stat_data 只读快照——状态栏常见 {{getvar::...}}）。
    // V3 nickname：{{char}}/<BOT> 角色名优先昵称。
    return splitHtmlSegments(applyCardMacros(withRegex, playerName(), card.nickname || card.name, cardMacroContext(card, playerName(), {
      vars: readGameAssistantVariables(`gamecard:${card.id || card.name}`, card.helperVariables),
      globalVars: readTavernGlobalVars(),
    })));
  }, [text, card, depth]);
  return (
    <div className="space-y-2">
      {segs.map((s, i) => s.type === 'html' ? (
        /<script/i.test(s.body)
          ? <div key={i}><HtmlFrame html={s.body} allowNetwork={allowNetwork} /><FrameDepsNote html={s.body} /></div>
          : <div key={i} className="rounded-xl border border-accent/12 bg-cream-dark/8 dark:bg-[#221f1c]/60 px-3 py-2.5 overflow-x-auto max-w-full [&_img]:max-w-full"
              dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(s.body) }} />
      ) : (
        <div key={i} className="font-serif text-[12.5px] text-brown-light/90 leading-[1.75] whitespace-pre-wrap rounded-xl border border-accent/12 bg-cream-dark/8 dark:bg-[#221f1c]/60 px-3.5 py-2.5">
          {s.body}
        </div>
      ))}
    </div>
  );
});

// 玩家消息同样过卡自带的 placement=1 显示层正则（酒馆里 placement=1 的 markdownOnly 条目
// 对用户消息的显示也生效；scope='display' 显式取显示域，promptOnly 清洗器不碰展示）。
// 多数卡不会改变用户原话；真的产出 HTML 段时走和 KP 一样的切段渲染。
const YouBubble = memo(function YouBubble({ text, card, depth = 0 }: { text: string; card: GameCard; depth?: number }) {
  const allowNetwork = !!card.allowNetwork;
  const segs = useMemo(() => {
    if (!card.regexEntries.length) return null;
    const out = applyRegex([{ id: 'card', name: 'card', entries: card.regexEntries }], text, 1, depth, 'display');
    if (out === text) return null;
    return splitHtmlSegments(applyCardMacros(out, playerName(), card.nickname || card.name));
  }, [text, card, depth]);
  if (!segs) return <div className="whitespace-pre-wrap">{text}</div>;
  return (
    <div className="space-y-2">
      {segs.map((s, i) => s.type === 'html' ? (
        /<script/i.test(s.body)
          ? <div key={i}><HtmlFrame html={s.body} allowNetwork={allowNetwork} /><FrameDepsNote html={s.body} /></div>
          : <div key={i} className="overflow-x-auto max-w-full [&_img]:max-w-full" dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(s.body) }} />
      ) : (
        <div key={i} className="whitespace-pre-wrap">{s.body}</div>
      ))}
    </div>
  );
});

export function GameCardPlay({ onExit }: { onExit: () => void }) {
  const cards = useGameCards((s) => s.cards);
  const kpConnectionIds = useGameCards((s) => s.kpConnectionIds);
  const addCard = useGameCards((s) => s.addCard);
  const removeCard = useGameCards((s) => s.removeCard);
  const setKpConnectionId = useGameCards((s) => s.setKpConnectionId);
  const updateCard = useGameCards((s) => s.updateCard);
  const st = useCardPlay();
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const presets = useAppStore((s) => s.presets);
  const addPreset = useAppStore((s) => s.addPreset);
  const addWorldbook = useAppStore((s) => s.addWorldbook);
  const addRegexScript = useAppStore((s) => s.addRegexScript);

  const fileRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const [selId, setSelId] = useState<string>('');
  const [presetId, setPresetId] = useState<string>('');
  const [greetIdx, setGreetIdx] = useState(0);
  const [castIds, setCastIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [confirmDel, setConfirmDel] = useState('');
  const [input, setInput] = useState('');

  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }); }, [st.log]);
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(''), 3500); };

  const kpConnections = selectableGameCardKpConnections(apiConnections);
  // 角色通道解析（同平行时空：A=订阅桥接 B=中转站；解析不出→氛围兜底）
  const resolveRoleConn = (r: any): Conn | undefined => resolveGameCardRoleConn(r, subscriptionService, apiConnections) || undefined;
  const buildCast = (ids: string[]): CardChar[] => roles.filter((r) => ids.includes(r.id)).map((r) => ({
    aiId: r.id,
    name: r.name,
    color: r.color,
    avatar: r.avatar,
    persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }),
    chatContext: buildRecentGameCardChatContext(useChatStore.getState().messages, r.id, playerName(), r.name),
    conversationKey: conversationKeyFor(r.id, null),
    conn: resolveRoleConn(r) || null,
  }));
  const toggleCast = (id: string) => setCastIds((m) => (m.includes(id) ? m.filter((x) => x !== id) : m.length >= 3 ? m : [...m, id]));

  const onImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const f of files) {
      try {
        if (/\.(png|apng)$/i.test(f.name) || f.type === 'image/png') {
          const json = await extractCardJsonFromPng(await f.arrayBuffer());
          const found = extractCardCandidates(json);
          if (found.length !== 1) { flash(`「${f.name}」里没找到卡数据（不是酒馆卡 PNG）`); continue; }
          const cover = await makeCardCover(f);
          const norm = normalizeCard(found[0]);
          const id = addCard({ ...norm, cover });
          setSelId(id); setGreetIdx(0);
          flash(`已导入《${norm.name}》`);
        } else if (/\.webp$/i.test(f.name) || f.type === 'image/webp') {
          // 旧 TavernAI 生态的 WebP 卡：卡 JSON 在 EXIF UserComment，封面直接用这张图
          const json = await extractCardJsonFromWebp(await f.arrayBuffer());
          const found = extractCardCandidates(json);
          if (found.length !== 1) { flash(`「${f.name}」里没找到卡数据（不是酒馆卡 WebP）`); continue; }
          const cover = await makeCardCover(f);
          const norm = normalizeCard(found[0]);
          const id = addCard({ ...norm, cover });
          setSelId(id); setGreetIdx(0);
          flash(`已导入《${norm.name}》`);
        } else if (/\.charx$/i.test(f.name)) {
          // CHARX = zip 卡包（card.json + assets/）：内嵌头像/背景等资源按 V3 assets 声明落位
          // 一〇二七加固批：整包超限先按 f.size 挡（连 arrayBuffer 都不读），extractCharxCard 内部同上限兜底。
          if (f.size > CHARX_PACKAGE_MAX_BYTES) { flash(`「${f.name}」卡包过大（上限 64MB）`); continue; }
          const pkg = await extractCharxCard(await f.arrayBuffer());
          const found = pkg ? extractCardCandidates(pkg.json) : [];
          if (found.length !== 1) { flash(`「${f.name}」不是有效的 CHARX 卡包`); continue; }
          const visuals = await resolveCharxVisuals(pkg!);
          const norm = normalizeCard(found[0]);
          const id = addCard({ ...norm, cover: visuals.cover });
          setSelId(id); setGreetIdx(0);
          flash(`已导入《${norm.name}》${visuals.ignoredAssets ? `（${visuals.ignoredAssets} 个内嵌附加资源暂不支持已跳过）` : ''}`);
        } else {
          // 八三三批(VF)：剥UTF-8 BOM再parse；一〇二六批：UTF-16 卡 JSON 经编码嗅探也能读
          const json = parseTavernJsonText(await readCardTextFile(f));
          const found = extractCardCandidates(json);
          const packaged = extractCardPackageResources(json);
          if (found.length || packaged.length) {
            let lastId = '';
            const names: string[] = [];
            for (const cardJson of found) {
              const norm = normalizeCard(cardJson);
              lastId = addCard({ ...norm, cover: cardAvatarSource(cardJson) });
              names.push(norm.name);
            }
            if (lastId) { setSelId(lastId); setGreetIdx(0); }
            const resourceCounts = { preset: 0, worldbook: 0, regex: 0 };
            packaged.forEach((resource, index) => {
              const base = `${f.name.replace(/\.json$/i, '')} · 配套${index + 1}`;
              if (resource.kind === 'preset') addPreset(parsePresetFile(resource.json, base));
              else if (resource.kind === 'worldbook') addWorldbook(parseWorldbookFile(resource.json, base));
              else addRegexScript(parseRegexFile(resource.json, base));
              resourceCounts[resource.kind] += 1;
            });
            const resourceLabel = [
              resourceCounts.preset ? `预设${resourceCounts.preset}` : '',
              resourceCounts.worldbook ? `世界书${resourceCounts.worldbook}` : '',
              resourceCounts.regex ? `正则${resourceCounts.regex}` : '',
            ].filter(Boolean).join('、');
            const cardLabel = found.length === 1 ? `《${names[0]}》` : found.length ? `${found.length} 张卡` : '';
            flash(`已导入${[cardLabel, resourceLabel].filter(Boolean).join('及配套')}`);
          } else if (Array.isArray(json?.prompts)) {
            addPreset(parsePresetFile(json, f.name.replace(/\.json$/i, '')));
            flash('认出来这是「预设」，已放进酒馆预设库（下面就能挂上）');
          } else if (json?.entries || (Array.isArray(json) && json[0]?.content !== undefined && json[0]?.findRegex === undefined)) {
            addWorldbook(parseWorldbookFile(json, f.name.replace(/\.json$/i, '')));
            flash('认出来这是「世界书」，已放进酒馆世界书库');
          } else if ((Array.isArray(json) ? json[0] : json)?.findRegex !== undefined || (Array.isArray(json) ? json[0] : json)?.scriptName) {
            addRegexScript(parseRegexFile(json, f.name.replace(/\.json$/i, '')));
            flash('认出来这是「正则」，已放进酒馆正则库');
          } else flash(`「${f.name}」看不出是卡/预设/世界书/正则`);
        }
      } catch { flash(`「${f.name}」读取失败（文件坏了或格式不对）`); }
    }
  };

  const sel = cards.find((c) => c.id === selId) || null;
  const kpConnectionId = sel ? (kpConnectionIds[sel.id] || '') : '';
  const kpConn = resolveGameCardKpConn(kpConnectionId, apiConnections);
  const savedCard = hasSavedCardGame(cards);
  const savedIds = savedCardGameIds(cards); // 二〇五二批：分卡存档——每张有进度的卡都亮徽章、可各自续局

  const start = () => {
    if (!sel) return;
    if (!kpConn) { flash('先为这张卡选择一条可用的自定义连接'); return; }
    const preset = presetId ? presets.find((p) => p.id === presetId) : undefined;
    const presetText = preset ? assemblePreset(preset) : '';
    // 一〇二六批：预设@depth段（小剧场/字数类格式条例多写在这）与 openai_max_tokens 一起进局。
    // depthText 存原文不展开——buildCardTurnTail 每轮换 dynamic 口径真实求值（{{input}}/{{user}} 等
    // 逐轮生效，同聊天路 tailOnce('psd') 语义）；稳定半 presetText 照旧走 stable 口径。
    const presetDepthText = preset ? assemblePresetDepthTail(preset) : '';
    st.begin(sel, kpConn, { stable: presetText, depthText: presetDepthText, maxTokens: preset?.params?.max_tokens }, greetIdx, buildCast(castIds));
  };

  const doResume = (cardId?: string) => {
    const targetId = cardId || savedCard?.id || '';
    const conn = resolveGameCardKpConn(kpConnectionIds[targetId] || '', apiConnections);
    if (!conn) { flash('先为这张卡选择一条可用的自定义连接'); return; }
    if (!st.resume(cards, conn, targetId)) return;
    // 用当前角色配置把同行角色的通道重建回去
    const meta = useCardPlay.getState().cast;
    rewireCardCast(meta.map((m) => {
      const r = roles.find((x) => x.id === m.aiId);
      return r ? {
        ...m,
        persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 1800, { includeCreativeRules: true }),
        conversationKey: conversationKeyFor(r.id, null),
        conn: resolveRoleConn(r) || null,
      } : m;
    }));
  };

  const sendAct = () => { if (!input.trim() || st.thinking) return; st.act(input); setInput(''); };

  // ───────── 对局中 ─────────
  if (st.phase === 'playing' && st.card) {
    const card = st.card;
    return (
      <div className="h-full flex flex-col p-4">
        <div className="flex items-center justify-between shrink-0">
          <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown flex items-center gap-1" title="先出去逛逛，随时能续上"><ArrowLeft size={13} /> 返回</button>
          <div className="text-[10px] text-brown-light/45 truncate max-w-[40%]">{card.creator ? `by ${card.creator}` : '酒馆游戏卡'}</div>
          <button onClick={() => st.reset()} className="text-[11px] text-brown-light/40 hover:text-maple flex items-center gap-1"><RotateCcw size={11} /> 结束这局</button>
        </div>

        <div className="shrink-0 mt-2.5 relative overflow-hidden glass-v4 rounded-2xl p-3 flex items-center gap-2.5">
          {card.cover
            ? <img src={card.cover} alt="" className="w-9 h-9 rounded-xl object-cover shrink-0" />
            : <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-accent/12 to-gold/6 flex items-center justify-center shrink-0">🎴</div>}
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-serif v4-ink font-medium truncate">{card.name}</div>
            <div className="text-[10px] text-brown-light/45">第 {st.turns} 轮{st.cast.length ? ` · 同行：${st.cast.map((c) => c.name).join('、')}` : ' · 你就是这局的主角'}</div>
          </div>
          {st.cast.length > 0 && (
            <div className="flex -space-x-1.5 shrink-0">
              {st.cast.map((c) => <RoleAvatar key={c.aiId} name={c.name} color={c.color} avatar={c.avatar} size={22} className="ring-1 ring-cream dark:ring-[#1c1917]" />)}
            </div>
          )}
        </div>

        <div ref={logRef} className="flex-1 overflow-y-auto mt-3 space-y-3 pr-0.5">
          {st.log.map((e, i) => {
            // 酒馆 depth 语义：距对话末尾的消息条数（0=最新）。供卡正则 minDepth/maxDepth 判定。
            const msgDepth = st.log.length - 1 - i;
            if (e.role === 'you') return (
              <div key={e.id} className="flex justify-end"><div className="max-w-[82%] text-[12.5px] text-brown bg-accent/10 rounded-2xl rounded-br-md px-3 py-2"><YouBubble text={e.text} card={card} depth={msgDepth} /></div></div>
            );
            if (e.role === 'char') return (
              <div key={e.id} className="flex gap-2">
                <RoleAvatar name={e.name || '角色'} color={e.color} avatar={e.avatar} size={24} className="mt-0.5 shrink-0" />
                <div className="max-w-[82%]">
                  <div className="text-[9px] text-brown-light/40 mb-0.5">{e.name}</div>
                  <div className="text-[12.5px] text-brown-light/85 leading-relaxed bg-cream-dark/15 dark:bg-white/[0.07] rounded-2xl rounded-tl-md px-3 py-2 whitespace-pre-wrap">
                    {e.loading ? <span className="text-brown-light/40">在酝酿反应…</span> : e.text}
                  </div>
                </div>
              </div>
            );
            return (
              <div key={e.id}>
                {e.loading
                  ? <div className="text-[11px] text-brown-light/40 px-3 py-2">这个世界正在推进…</div>
                  : <KpBubble text={e.text} card={card} depth={msgDepth} />}
              </div>
            );
          })}
        </div>

        {st.err && <div className="text-[11px] text-maple text-center py-1 shrink-0">{st.err}</div>}

        <div className="shrink-0 mt-2 flex gap-2">
          <input value={input} onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) sendAct(); }}
            disabled={st.thinking} placeholder={st.thinking ? '世界正在推进…' : '你的行动 / 台词…'}
            className="flex-1 px-4 py-3 rounded-2xl bg-cream-dark/15 dark:bg-white/[0.07] text-brown text-[13px] outline-none border border-transparent focus:border-accent/40 disabled:opacity-50" />
          <button onClick={sendAct} disabled={st.thinking || !input.trim()}
            className="px-4 rounded-2xl bg-gradient-to-r from-accent to-lavender text-cream text-sm font-medium disabled:opacity-35 shadow flex items-center gap-1">
            <Send size={15} />
          </button>
        </div>
      </div>
    );
  }

  // ───────── 卡库 + 开局设置 ─────────
  const greetings = sel ? [sel.firstMes, ...sel.alternateGreetings].filter(Boolean) : [];
  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <button onClick={onExit} className="text-xs text-brown-light/40 hover:text-brown flex items-center gap-1"><ArrowLeft size={13} /> 返回</button>

      <div className="space-y-1.5">
        <h2 className="page-title flex items-center gap-2">🎴 游戏卡</h2>
        {/* 一一五〇批：页首简介收进可折叠（文案未动） */}
        <Expl summary="游戏卡是什么" text="玩别的老师做的酒馆(SillyTavern)角色/游戏卡——导入那张 PNG 图就行，数据都藏在图里；还可以带上自己的角色一起进去。" />
      </div>

      {savedCard && (
        <button onClick={() => doResume()}
          className="w-full flex items-center gap-3 rounded-2xl border border-accent/25 bg-accent/6 dark:bg-accent/10 backdrop-blur-md px-4 py-3 text-left active:opacity-75 transition-all">
          <History size={16} className="text-accent shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] text-brown font-medium">继续上一局《{savedCard.name}》</div>
            <div className="text-[10px] text-brown-light/45 truncate">回到你上次离开的地方</div>
          </div>
        </button>
      )}

      {/* 导入 + 卡库 */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="text-[11px] text-brown-light/45 tracking-wide flex items-center gap-1.5"><Sparkles size={13} className="text-accent/60" /> 我的卡（{cards.length}）</div>
          <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 text-[10.5px] text-accent/75 hover:text-accent active:scale-95 transition-all">
            <FileInput size={13} /> 导入卡 / 预设 / 世界书 / 正则
          </button>
          <input ref={fileRef} type="file" accept=".png,.apng,.webp,.json,.charx" multiple className="hidden" onChange={onImport} />
        </div>
        {note && <div className="text-[10.5px] text-accent/85 leading-relaxed">{note}</div>}
        {cards.length === 0 && (
          <div className="rounded-2xl border border-dashed border-brown-light/20 px-4 py-5 text-center space-y-2.5">
            <div className="text-[11px] text-brown-light/40 leading-relaxed">
              还没有卡。点右上角「导入」，选老师发的那张 PNG 卡图（或 JSON 卡文件）——或者先试试自带的两张，口味任挑：
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <button onClick={() => {
                const existing = findBuiltinStarterCard(cards);
                const id = existing ? existing.id : addCard(builtinStarterCard());
                setSelId(id); setGreetIdx(0); setConfirmDel('');
              }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[11.5px] bg-accent/12 border border-accent/30 text-accent hover:bg-accent/18 active:scale-95 transition-all">
                🏮 《雾港旅店》· 温暖悬疑
              </button>
              <button onClick={() => {
                const existing = findBuiltinNightStoreCard(cards);
                const id = existing ? existing.id : addCard(builtinNightStoreCard());
                setSelId(id); setGreetIdx(0); setConfirmDel('');
              }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[11.5px] bg-gold/12 border border-gold/30 text-gold hover:bg-gold/18 active:scale-95 transition-all">
                🏪 《长夜便利店》· 治愈日常
              </button>
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          {cards.map((c) => {
            const on = selId === c.id;
            return (
              <button key={c.id} onClick={() => { setSelId(on ? '' : c.id); setGreetIdx(0); setConfirmDel(''); }}
                className={`relative overflow-hidden text-left glass-v4 rounded-2xl transition-all active:scale-[0.98] ${on ? 'ring-2 ring-accent/50 bg-accent/8' : 'hover:ring-1 hover:ring-accent/30'}`}>
                {c.cover
                  ? <img src={c.cover} alt="" className="w-full h-24 object-cover" />
                  : <div className="w-full h-24 bg-gradient-to-br from-accent/10 to-gold/6 flex items-center justify-center text-2xl">🎴</div>}
                <div className="p-2.5">
                  <div className="text-[12px] font-serif v4-ink font-medium truncate flex items-center gap-1">
                    {on && <Check size={12} className="text-accent shrink-0" strokeWidth={3} />}{c.name}
                  </div>
                  <div className="text-[9px] text-brown-light/40 mt-1 flex items-center gap-2">
                    {savedIds.has(c.id) && <span className="flex items-center gap-0.5 text-accent/80"><History size={9} /> 有进度</span>}
                    {c.bookEntries.length > 0 && <span className="flex items-center gap-0.5"><BookMarked size={9} /> {c.bookEntries.length}</span>}
                    {c.regexEntries.length > 0 && <span className="flex items-center gap-0.5"><Regex size={9} /> {c.regexEntries.length}</span>}
                    {c.hasHelperScripts && <span className="flex items-center gap-0.5 text-gold/80" title="带扩展脚本，个别特效可能出不来"><TriangleAlert size={9} /> 脚本</span>}
                    {c.creator && <span className="truncate">by {c.creator}</span>}
                  </div>
                </div>
                <span role="button" tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); confirmDel === c.id ? (removeCard(c.id), setConfirmDel(''), selId === c.id && setSelId('')) : setConfirmDel(c.id); }}
                  className={`absolute top-1.5 right-1.5 rounded-full backdrop-blur px-1.5 py-1 text-[9px] flex items-center gap-0.5 ${confirmDel === c.id ? 'bg-maple/85 text-white' : 'bg-black/25 text-white/85'}`}>
                  <Trash2 size={10} />{confirmDel === c.id ? '确认删？' : ''}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 开局设置 */}
      {sel && (
        <section className="space-y-3 glass-v4 rounded-2xl p-3.5">
          <div className="text-[12px] font-serif v4-ink font-medium">开局《{sel.name}》</div>
          {savedIds.has(sel.id) && (
            <button onClick={() => doResume(sel.id)}
              className="w-full flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/6 dark:bg-accent/10 px-3 py-2 text-left active:scale-[0.99] transition-all">
              <History size={13} className="text-accent shrink-0" />
              <span className="text-[11px] text-brown">这张卡有没玩完的一局，点这里接着玩（往下重新开局会覆盖这份进度）</span>
            </button>
          )}
          {sel.notes && <div className="text-[10px] text-brown-light/50 leading-relaxed rounded-lg bg-cream-dark/10 dark:bg-white/[0.04] px-2.5 py-2 whitespace-pre-wrap line-clamp-4">📝 作者说明：{sel.notes}</div>}

          <div className="space-y-1">
            <span className="text-[10px] text-brown-light/45">谁来当 KP（跑剧情的通道）</span>
            <select value={kpConnectionId} onChange={(e) => setKpConnectionId(sel.id, e.target.value)}
              className="w-full rounded-xl bg-cream-dark/12 dark:bg-white/[0.07] border border-accent/15 px-3 py-2 text-[12px] text-brown outline-none">
              <option value="">为这张卡选择自定义连接</option>
              {kpConnections.map((c) => <option key={c.id} value={c.id}>{c.name}（{c.model}）</option>)}
            </select>
          </div>
          <Expl className="-mt-1.5" text="这类卡提示词很重，建议用便宜或免费的通道" />
          <Expl className="-mt-1.5" text="选择只记在这张卡上；不会读取系统AI，也不会拿角色通道当KP。复杂卡和推理模型可能要等1～3分钟。" />

          {/* 一〇二七批·卡联网开关：每张卡独立，默认关 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-brown">允许这张卡联网</div>
                <div className="text-[10px] text-brown-light/45 mt-0.5">
                  {sel.allowNetwork ? '卡的面板可加载外部图片、音乐和卡里写明的接口' : '卡的面板在离线沙箱里运行，不加载外部资源'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => updateCard(sel.id, { allowNetwork: !sel.allowNetwork })}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${sel.allowNetwork ? 'bg-accent' : 'bg-cream-dark/40 dark:bg-[#2a2724]'}`}
                aria-pressed={!!sel.allowNetwork}
                aria-label="允许这张卡联网"
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${sel.allowNetwork ? 'translate-x-5' : ''}`} />
              </button>
            </div>
            <Expl className="-mt-1" text="打开后，这张卡的面板可以加载外部图片、音乐和卡里写明的接口（例如在线播放器）。卡里的脚本仍然看不到你的聊天、记忆和账号；被访问的网站能看到你的 IP。默认关闭。" />
          </div>

          {/* 带谁一起进去（可不带=单人玩卡） */}
          <div className="space-y-1.5">
            <span className="text-[10px] text-brown-light/45 flex items-center gap-1"><Users size={11} /> 带角色一起进去（可选 · 最多3个）</span>
            {/* 一一五〇批：同行机制说明改可折叠 */}
            <Expl text="剧情由卡推进，你和TA们分别反应；选中的角色会带正常聊天与长期记忆进来，结束后也会记住这局" />
            <div className="grid grid-cols-4 gap-2">
              {roles.map((r) => {
                const on = castIds.includes(r.id);
                const ready = !!resolveRoleConn(r);
                return (
                  <button key={r.id} onClick={() => toggleCast(r.id)}
                    className={`relative page-card flex flex-col items-center gap-1 py-2 transition-all active:scale-[0.98] ${on ? 'ring-2 ring-accent bg-accent/8' : 'hover:ring-1 hover:ring-accent/40'}`}>
                    {on && <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-accent flex items-center justify-center"><Check size={10} className="text-white" strokeWidth={3} /></span>}
                    <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={28} />
                    <div className="text-[10px] text-brown truncate max-w-full">{r.name}</div>
                    <div className={`text-[8px] ${on ? 'text-accent/80' : ready ? 'text-mint/70' : 'text-brown-light/30'}`}>{on ? '已入队' : ready ? '本人出演' : '氛围兜底'}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {presets.length > 0 && (
            <label className="block space-y-1">
              <span className="text-[10px] text-brown-light/45">配套预设（可选，老师给了就挂上）</span>
              <select value={presetId} onChange={(e) => setPresetId(e.target.value)}
                className="w-full rounded-xl bg-cream-dark/12 dark:bg-white/[0.07] border border-accent/15 px-3 py-2 text-[12px] text-brown outline-none">
                <option value="">不用预设</option>
                {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}

          {greetings.length > 1 && (
            <label className="block space-y-1">
              <span className="text-[10px] text-brown-light/45 flex items-center gap-1"><Dices size={11} /> 开场白（这张卡有 {greetings.length} 个开局）</span>
              <select value={greetIdx} onChange={(e) => setGreetIdx(Number(e.target.value))}
                className="w-full rounded-xl bg-cream-dark/12 dark:bg-white/[0.07] border border-accent/15 px-3 py-2 text-[12px] text-brown outline-none">
                {/* 一七七二批：标签同正文预览一样套宏——不然带 {{user}} 的卡在下拉里花括号原样示人 */}
                {greetings.map((g, i) => <option key={i} value={i}>{i === 0 ? '默认开局' : `开局 ${i + 1}`} · {applyCardMacros(g, playerName(), sel.nickname || sel.name, cardMacroContext(sel, playerName())).replace(/\s+/g, ' ').slice(0, 24)}…</option>)}
              </select>
            </label>
          )}

          {!kpConn && <div className="text-[10px] text-maple">{kpConnections.length ? '请为这张卡选择一条自定义连接。' : '还没有可用的自定义连接——先去 设置→聊天与模型 添加一条。'}</div>}

          <button onClick={start} disabled={!kpConn}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-accent to-lavender text-cream text-sm font-medium shadow disabled:opacity-40 active:scale-[0.98] transition-all">
            开始《{sel.name}》{castIds.length ? `（${castIds.length}位同行）` : ''}
          </button>
        </section>
      )}
    </div>
  );
}
