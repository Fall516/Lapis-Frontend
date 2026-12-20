import { useState, useEffect, useRef, Suspense } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { lazySafe } from '../utils/lazySafe';
import { Bookmark, BookmarkCheck, Plus, X, Copy, Images, ImageDown, Share2, Loader2, Volume2, Square } from 'lucide-react';
import { useAppStore, type CollectedMsg } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { RoleViewPicker, useRoleView, ALL_ROLES_VIEW } from '../components/RoleViewPicker';
import { copyText } from '../utils/clipboard';
import { cacheGetAllChunked } from '../utils/cache';
import { projectChatAlbumRow, chatAlbumImageId } from '../utils/albumScan';
import { deleteRoamPostcard, getRoamPostcards, repairRoamPostcard } from '../stores/roamStore';
import { supabase } from '../utils/supabase';
import { listKeptImages, keepImage, removeKeptImage, repairKeptImage, repairKeptImages } from '../utils/keptImages';
import { buildMomentCardText } from '../utils/momentCardText';
import { StickerContent } from '../components/chat/StickerContent';
import { shareOrDownloadImage } from '../utils/shareImage';
import { TopToast } from '../components/TopToast';
import { StarlightConstellation } from '../components/StarlightConstellation';
import { chatVoicePlaybackIds, collectedVoiceRows, hasCollectedVoice } from '../utils/collectedVoice';
import { estimateRoleVoiceSeconds } from '../utils/roleVoiceMessage';
import { ttsSpeak, type TtsState } from '../utils/tts';

// 1106·用户要求「语音也要能够收藏进收藏室」：收藏条目里独占一行的 [语音条:…] 在这里渲染成可播放的语音卡。
// 播放走聊天同一条 tts.ts（角色线路/音色/语种/风格、同句设备缓存、点击才合成、角色关掉语音则提示）；
// 收藏数据结构与收藏动作都不变，content 仍是消息原文，不进模型也不进记忆。
function CollectedVoiceCard({ playbackId, text, aiId }: { playbackId: string; text: string; aiId: string }) {
  const [state, setState] = useState<TtsState>('idle');
  const [error, setError] = useState('');
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const duration = estimateRoleVoiceSeconds(text);
  const bars = Math.max(5, Math.min(12, Math.round(duration / 2)));
  useEffect(() => {
    const onTts = (event: Event) => {
      const detail = (event as CustomEvent).detail as { id?: string; state?: TtsState };
      if (detail.id === playbackId && detail.state) setState(detail.state);
    };
    window.addEventListener('tts-state', onTts);
    return () => window.removeEventListener('tts-state', onTts);
  }, [playbackId]);
  const togglePlay = async () => {
    setError('');
    const result = await ttsSpeak(playbackId, text, aiId);
    if (!result.ok && result.msg) setError(result.msg);
  };
  return (
    <div className="max-w-[min(72vw,320px)] select-none">
      <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-lavender/20 bg-lavender/[0.06] px-3 py-2.5 text-brown dark:text-[#e4ddd4]">
        <button
          type="button"
          onClick={togglePlay}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors ${state === 'idle' ? 'border-accent/15 bg-accent/[0.06] text-accent' : 'border-accent/30 bg-accent/12 text-accent'}`}
          aria-label={state === 'playing' ? '停止收藏的语音' : '播放收藏的语音'}
          title={state === 'playing' ? '停止' : '播放语音'}
        >
          {state === 'loading' ? <Loader2 size={14} className="animate-spin" /> : state === 'playing' ? <Square size={11} /> : <Volume2 size={15} />}
        </button>
        <button type="button" onClick={togglePlay} className="flex h-8 min-w-24 flex-1 items-center gap-[3px]" aria-label="播放这条收藏的语音">
          {Array.from({ length: bars }, (_, index) => {
            const center = (bars - 1) / 2;
            const height = Math.max(6, Math.round(16 - Math.abs(index - center) * 2.2));
            return <span key={index} className={`w-[3px] rounded-full ${state === 'playing' ? 'bg-accent/75' : 'bg-brown-light/35'}`} style={{ height }} />;
          })}
        </button>
        <span className="shrink-0 font-mono text-[9px] tabular-nums text-brown-light/45">{duration}s</span>
        <button type="button" onClick={() => setTranscriptOpen((open) => !open)} className="shrink-0 text-[9px] text-accent/65" aria-expanded={transcriptOpen}>文字</button>
      </div>
      {transcriptOpen && <div className="mt-1 rounded-xl border border-accent/10 bg-white/55 px-3 py-2 font-serif text-[12px] leading-relaxed text-brown-light/80 backdrop-blur-sm dark:bg-[#1c1a17]/55">{text}</div>}
      {error && <div className="mt-1 px-1 text-[9px] leading-relaxed text-rose-warm/85">{error}</div>}
    </div>
  );
}

// 二三三〇批·收藏的话也能存成卡片（二二〇〇聊天时刻卡的第二入口）：点开才拉画卡分包，本页零增重。
const MomentCardModal = lazySafe(() => import('../components/chat/MomentCardModal'), (m) => m.MomentCardModal, 'MomentCardModal');

// 「收藏」板块：①句子=长按气泡收藏的话；②相册=自动聚合所有图片（聊天里的图/生成的图、漫游明信片、梦境配图），
// 零拷贝零上传——相册只是把已经存在的图片汇到一处看，按角色可筛，点开大图。
// 一七八批·大图里新增「收藏」：把图存进手机本地图库（IndexedDB，永久）；梦境图本地存成功后
// 顺手删掉云端 Supabase 那份（用户点名：收藏=存本地+服务器删除，省空间也防外链失效）。

// 二七一〇批：来源加「时刻卡片」——二二〇〇批起 keepImage(source:'时刻卡片') 的卡一直存在，
// 但旧union没这个成员：角标查色落 undefined（透明破角标）、筛选片也没它的位。
interface AlbumItem { id?: string; src: string; ts: number; aiId: string; source: '聊天' | '明信片' | '梦境' | '时刻卡片'; note?: string; kept?: boolean; keptOnly?: boolean }

const HIDDEN_NOTE_KEY = 'collections-hidden-album-notes';
const HIDDEN_IMAGE_KEY = 'collections-hidden-album-images';
const noteKey = (it: Pick<AlbumItem, 'source' | 'src' | 'ts'>) => `${it.source}|${it.ts}|${it.src.slice(0, 120)}`;
const imageKey = (it: Pick<AlbumItem, 'source' | 'src' | 'ts'>) => `${it.source}|${it.ts}|${it.src.slice(0, 120)}`;
function readHiddenNotes(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_NOTE_KEY) || '[]')); } catch { return new Set(); }
}
function readHiddenImages(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_IMAGE_KEY) || '[]')); } catch { return new Set(); }
}
function hideAlbumNote(it: AlbumItem) {
  const next = readHiddenNotes();
  next.add(noteKey(it));
  try { localStorage.setItem(HIDDEN_NOTE_KEY, JSON.stringify([...next].slice(-500))); } catch { /* ignore */ }
}
function hideAlbumImage(it: AlbumItem) {
  const next = readHiddenImages();
  next.add(imageKey(it));
  try { localStorage.setItem(HIDDEN_IMAGE_KEY, JSON.stringify([...next].slice(-800))); } catch { /* ignore */ }
}

function AlbumGo({ to, onGo, children }: { to: string; onGo: (page: string) => void; children: string }) {
  return (
    <button type="button" onClick={() => onGo(to)} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">
      {children}
    </button>
  );
}

export function Collections() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const collectedMsgs = useAppStore((s) => s.collectedMsgs);
  const removeCollectedMsg = useAppStore((s) => s.removeCollectedMsg);
  const toggleCollectMsg = useAppStore((s) => s.toggleCollectMsg);
  const [cardMsg, setCardMsg] = useState<CollectedMsg | null>(null); // 二三三〇批：存成卡片的目标
  const { aiFilter, viewAiId, roles } = useRoleView('collections');
  const [showInput, setShowInput] = useState(false);
  const [newText, setNewText] = useState('');
  const [toast, setToast] = useState('');
  const [tab, setTab] = useState<'words' | 'album'>('words');
  const [voiceOnly, setVoiceOnly] = useState(false); // 1106：句子页「只看语音」——只留含语音条的收藏
  const [srcFilter, setSrcFilter] = useState<'全部' | '已收藏' | AlbumItem['source']>('全部'); // 一三三批·相册按来源分类筛选；一七八批加「已收藏」
  const [album, setAlbum] = useState<AlbumItem[]>([]);
  const [albumLoaded, setAlbumLoaded] = useState(false);
  const [albumRevision, setAlbumRevision] = useState(0);
  const [viewer, setViewer] = useState<AlbumItem | null>(null);
  const [sharing, setSharing] = useState(false); // 二七一〇批：大图分享中防连点
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(new Set());
  const [retryingImageId, setRetryingImageId] = useState<string | null>(null);
  const imageRetryTried = useRef(new Set<string>());

  const flash = (t: string) => { setToast(t); window.setTimeout(() => setToast(''), 1400); };

  // ── 相册聚合（概览首屏就需要真实数量；本地为主 + 梦境一次轻查询）──
  useEffect(() => {
    let cancelled = false;
    setAlbumLoaded(false);
    void (async () => {
      const items: AlbumItem[] = [];
      // ① 聊天里的图片——只收角色发的/系统生成的（[画图:]/[自拍:] 等）；
      // 用户自己发的图不进相册（2026-07-10 用户点名：相册是"收到的"，不是"发出的"）。
      // 一一八三批：旧法 cacheGetAll 一次 getAll 整店物化（几万行正文+base64 原图同时进内存+
      // 单轮反序列化冻主线程）；改走分片游标+逐行投影（projectChatAlbumRow）——非图片行落 null
      // 正文不留内存，150行/批、批间让主线程一拍；id 组装公式在 albumScan.ts 里逐字节保形。
      try {
        const rows = await cacheGetAllChunked('messages', 150, projectChatAlbumRow);
        for (const row of rows) {
          if (!row) continue;
          for (const src of row.images) {
            items.push({ id: chatAlbumImageId(row.idPart, src), src, ts: row.ts, aiId: row.aiId, source: '聊天' });
          }
        }
      } catch { /* 本地缓存读不了就跳过 */ }
      // ② 漫游明信片（localStorage 按角色）
      try {
        for (const r of roles) {
          for (const p of await getRoamPostcards(r.id)) {
            if (p?.img) items.push({ id: p.id, src: p.img, ts: Date.parse(p.created_at) || 0, aiId: r.id, source: '明信片', note: p.text });
          }
        }
      } catch { /* 忽略 */ }
      // ③ 梦境配图（云端 dream_records.image_url）
      try {
        const { data } = await supabase.from('dream_records')
          .select('id, ai_id, image_url, content, created_at')
          .not('image_url', 'is', null)
          .order('created_at', { ascending: false })
          .limit(100);
        for (const d of (data || []) as any[]) {
          if (d.image_url) items.push({ id: String(d.id || d.image_url), src: d.image_url, ts: Date.parse(d.created_at) || 0, aiId: d.ai_id || 'companion', source: '梦境', note: (d.content || '').slice(0, 60) });
        }
      } catch { /* 云端查不了就只看本地 */ }
      // ④ 已收藏的本地图库（一七八批）：和现存来源对上号的标 kept；原件已经没了的（比如梦境云端已删）单独补进来
      try {
        await repairKeptImages();
        const kept = await listKeptImages();
        const liveIds = new Set(items.map((it) => it.id).filter(Boolean));
        for (const it of items) { if (it.id && kept.some((k) => k.id === it.id && k.local && k.src.startsWith('data:image/'))) it.kept = true; }
        for (const k of kept) {
          if (k.id && !liveIds.has(k.id)) {
            items.push({ id: k.id, src: k.src, ts: k.ts, aiId: k.aiId, source: (k.source as AlbumItem['source']) || '聊天', note: k.note, kept: k.local && k.src.startsWith('data:image/'), keptOnly: true });
          }
        }
      } catch { /* 本地图库读不了就只看现存的 */ }
      const hiddenNotes = readHiddenNotes();
      const hiddenImages = readHiddenImages();
      for (const it of items) {
        if (hiddenNotes.has(noteKey(it))) delete it.note;
      }
      const visible = items.filter((it) => !hiddenImages.has(imageKey(it)));
      visible.sort((a, b) => b.ts - a.ts);
      if (!cancelled) { setAlbum(visible); setAlbumLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [roles, albumRevision]);
  useEffect(() => {
    const refresh = () => setAlbumRevision((n) => n + 1);
    window.addEventListener('pgy-postcards-changed', refresh);
    return () => window.removeEventListener('pgy-postcards-changed', refresh);
  }, []);

  const retryAlbumImage = async (target: AlbumItem, manual = false) => {
    const key = String(target.id || imageKey(target));
    if (retryingImageId === key) return;
    if (!manual && imageRetryTried.current.has(key)) {
      setFailedImageIds((old) => new Set(old).add(key));
      return;
    }
    imageRetryTried.current.add(key);
    setRetryingImageId(key);
    let src = '';
    if (target.source === '明信片' && target.id) {
      const repaired = await repairRoamPostcard(target.aiId, target.id);
      src = repaired?.img || '';
    }
    if (!src && target.id) {
      const kept = await repairKeptImage(target.id);
      src = kept?.src || '';
    }
    if (src) {
      setAlbum((old) => old.map((it) => (it.id === target.id ? { ...it, src, kept: true } : it)));
      setViewer((old) => old && old.id === target.id ? { ...old, src, kept: true } : old);
      setFailedImageIds((old) => { const next = new Set(old); next.delete(key); return next; });
    } else {
      setFailedImageIds((old) => new Set(old).add(key));
    }
    setRetryingImageId(null);
  };

  // aiFilter=null 表示"全部角色"；否则只看该角色
  const list = (collectedMsgs || [])
    .filter((c) => (aiFilter ? c.aiId === aiFilter : true))
    .filter((c) => (voiceOnly ? hasCollectedVoice(c.content) : true))
    .sort((a, b) => b.collectedAt - a.collectedAt);
  const albumList = album
    .filter((it) => (aiFilter ? it.aiId === aiFilter : true))
    .filter((it) => (srcFilter === '全部' ? true : srcFilter === '已收藏' ? !!it.kept : it.source === srcFilter));

  const roleName = (aiId: string) => roles.find((r) => r.id === aiId)?.name || '角色';
  const fmt = (ts: number) => { const d = bjShift(ts); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; }; // 二九三〇批：北京钟

  const addManual = () => {
    const content = newText.trim();
    if (!content) return;
    const aiId = aiFilter || currentAiId || 'companion';
    toggleCollectMsg({ id: `fav-manual-${Date.now()}`, aiId, role: 'user', name: '我', content, timestamp: Date.now(), collectedAt: Date.now() });
    setNewText(''); setShowInput(false); flash('已添加');
  };
  const deleteViewerNote = () => {
    if (!viewer) return;
    hideAlbumNote(viewer);
    const nextViewer = { ...viewer, note: undefined };
    setViewer(nextViewer);
    setAlbum((prev) => prev.map((it) => noteKey(it) === noteKey(viewer) ? { ...it, note: undefined } : it));
    flash('已删掉这句');
  };
  const deleteViewerImage = () => {
    if (!viewer) return;
    const target = viewer;
    if (target.source === '明信片' && target.id && !target.keptOnly) void deleteRoamPostcard(target.aiId, target.id);
    if (target.kept && target.id) void removeKeptImage(target.id); // 收藏过的一并从本地图库删掉，不然还会冒回来
    hideAlbumImage(target);
    setAlbum((prev) => prev.filter((it) => imageKey(it) !== imageKey(target)));
    setViewer(null);
    flash(target.source === '明信片' ? '已删除这张明信片' : '已从相册移除');
  };
  // 一七八批·收藏=存进手机本地图库；梦境图本地真的拿到字节后，云端 Supabase 那份顺手删掉（省服务器空间）。
  const [keeping, setKeeping] = useState(false);
  const keepViewerImage = async () => {
    if (!viewer || viewer.kept || keeping) return;
    setKeeping(true);
    const target = viewer;
    const id = target.id || imageKey(target);
    const r = await keepImage({ id, src: target.src, ts: target.ts, aiId: target.aiId, source: target.source, note: target.note });
    let cloudMsg = '';
    if (r.ok && r.local && target.source === '梦境' && target.id && /^\d+$/.test(String(target.id))) {
      // 红线：只有本地字节存成功(local)才删云端；只存了外链绝不删——绝不先删后存
      const { error } = await supabase.from('dream_records').update({ image_url: null }).eq('id', Number(target.id));
      if (!error) cloudMsg = '，云端那份已删';
    }
    // 二四〇批·与漫游页「接收」对称：明信片字节真落进本地图库后，清掉 localStorage 临时相册的原件
    // 腾配额（那本相册12张封顶还会被配额挤丢）；显示由收藏副本接管，漫游页和收藏室都照常可见。
    if (r.ok && r.local && target.source === '明信片' && target.id && !target.keptOnly) {
      void deleteRoamPostcard(target.aiId, target.id);
    }
    setKeeping(false);
    if (!r.ok) { flash('没存上，再试一次'); return; }
    if (r.local) {
      setAlbum((prev) => prev.map((it) => (imageKey(it) === imageKey(target) ? { ...it, kept: true } : it)));
      setViewer({ ...target, kept: true });
      flash(`已存进手机本地图库${cloudMsg}`);
    } else {
      flash('旧图片网址已经失效，暂时找不回原图；不会假装已存进手机');
    }
  };

  const SOURCE_COLOR: Record<AlbumItem['source'], string> = { 聊天: '#8fa0c0', 明信片: '#d67c43', 梦境: '#9a8fc0', 时刻卡片: '#bf8568' };
  // 老数据可能带没登记过的来源字符串（keptImages 直存 source）——查不到色给个茶棕兜底，不出透明破角标。
  const srcColor = (s: string) => SOURCE_COLOR[s as AlbumItem['source']] || '#b08a68';

  // 二七一〇批·大图一键分享/存手机：与时刻卡片弹窗同一条管线（面板优先、下载兜底）。
  const shareViewerImage = async () => {
    if (!viewer || sharing) return;
    setSharing(true);
    try {
      const r = await shareOrDownloadImage(viewer.src, viewer.source, viewer.ts);
      if (r === 'downloaded') flash('已开始下载');
      else if (r === 'failed') flash('这张没能分享出去（旧图链接可能已失效）');
    } finally { setSharing(false); }
  };

  // 五七〇〇批：相册空态可点。聊天带着收藏室正在看的角色；漫游再写 pageRoleViews。全部角色不改 currentAiId。
  // 跳转零 fetch 零模型。句子页空态仍只说挑话，不给假路。
  const goAlbumSource = (page: string) => {
    const st = useAppStore.getState();
    if (viewAiId && viewAiId !== ALL_ROLES_VIEW) {
      st.setCurrentAiId(viewAiId);
      if (page === 'roaming') st.setPageRoleView('roaming', viewAiId);
    }
    st.setPage(page);
  };

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker={tab === 'album' ? 'Kept Moments' : 'Kept Words'}
        title="收藏"
        icon={<Bookmark size={22} className="text-rose-warm shrink-0" strokeWidth={1.8} />}
        subtitle={tab === 'album' ? '一起留下的每一张画面' : '你亲手留住的每一句话'}
        focusValue={tab === 'album' ? (albumLoaded ? albumList.length : '…') : list.length}
        focusLabel="kept"
        controls={<>
          <RoleViewPicker pageKey="collections" />
          {tab === 'words' && (
            <button onClick={() => setShowInput(!showInput)} className="p-2 rounded-xl text-brown-light/40 hover:text-rose-warm transition-colors" title="手动添加一条收藏">
              {showInput ? <X size={16} /> : <Plus size={16} />}
            </button>
          )}
        </>}
      />

      <StarlightConstellation
        items={[
          { id: 'words', label: '留下的话', value: list.length, color: '#bf8568', children: list.slice(0, 5).map((item) => ({ id: `word:${item.id}`, label: '收藏原话', value: 1, detail: item.content })) },
          {
            id: 'album',
            label: '留下的画面',
            value: albumList.length,
            color: '#8fa9bf',
            children: albumList
              .filter((item) => item.id != null && String(item.id).trim() !== '')
              .slice(0, 5)
              .map((item) => ({ id: `album:${String(item.id)}`, label: item.source, value: 1, detail: item.note || `${item.source} · ${fmt(item.ts)}` })),
          },
        ]}
        center={list.length + albumList.length}
        centerSub="亲手留下"
        accent="#bf8568"
        compact
        ariaLabel="收藏的Fall星群概览"
        loading={!albumLoaded}
        onSelect={(item) => {
          const selectedId = String(item.id);
          if (!selectedId.startsWith('album:')) {
            setTab('words');
            return;
          }
          setTab('album');
          const sourceId = selectedId.slice('album:'.length);
          const selected = albumList.find((albumItem) => albumItem.id != null && String(albumItem.id) === sourceId);
          if (selected) setViewer(selected);
        }}
      />

      {/* 句子/相册 双页签（细线胶囊） */}
      <div className="flex items-center gap-1.5">
        {([['words', '句子', Bookmark], ['album', '相册', Images]] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11.5px] border transition-all active:scale-95 ${
              tab === id ? 'border-accent/40 bg-accent/10 text-brown dark:text-[#f2ead9] font-medium' : 'border-cream-dark/40 dark:border-accent/15 text-brown-light/55'
            }`}
          >
            <Icon size={12} /> {label}
          </button>
        ))}
        {tab === 'words' && (
          <button
            onClick={() => setVoiceOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] border transition-all active:scale-95 ${
              voiceOnly ? 'border-accent/40 bg-accent/10 text-brown dark:text-[#f2ead9] font-medium' : 'border-cream-dark/40 dark:border-accent/15 text-brown-light/55'
            }`}
            title="只看含语音条的收藏"
            aria-pressed={voiceOnly}
          >
            <Volume2 size={12} /> 只看语音
          </button>
        )}
        <span className="ml-auto text-[9px] text-brown-light/35 tracking-[0.14em] uppercase font-display shrink-0">{aiFilter ? roleName(aiFilter) : 'all'}</span>
      </div>

      {tab === 'words' && (
        <>
          <div className="flex items-center gap-2.5 border-b border-brown-light/12 dark:border-brown-light/10 pb-2.5">
            <span className="text-[10px] text-brown-light/45 font-serif truncate">长按聊天气泡 → 收藏，就会留在这里</span>
          </div>

          {showInput && (
            <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3 animate-fade-in">
              <textarea
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) { e.preventDefault(); addManual(); } }}
                placeholder="手动收藏一句话…"
                className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 border-none resize-none focus:outline-none leading-[1.85] h-16"
                autoFocus
              />
              <button
                onClick={addManual}
                disabled={!newText.trim()}
                className="w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition"
              >
                留住这句
              </button>
            </div>
          )}

          {list.length === 0 ? (
            /* 一一四〇批：手搓分节眉/空态收编进公共组件 */
            <EmptyState en="Nothing Kept" zh="还没有收藏，挑出你想留住的话" />
          ) : (
            // 档案式：色点 + 名字/时间做眉，衬线正文，hairline 分隔
            <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
              {list.map((c) => {
                const mine = c.role === 'user';
                return (
                  <div key={c.id} className="group relative pl-4 py-4">
                    <span className={`absolute left-0 top-[19px] w-2 h-2 rounded-full ${mine ? 'bg-rose-warm' : 'bg-lavender'}`} />
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className={`text-[10.5px] tracking-wide ${mine ? 'text-rose-warm/90' : 'text-lavender'}`}>{c.name || (mine ? '我' : roleName(c.aiId))}</span>
                      {!aiFilter && !mine && <span className="text-[9px] text-brown-light/30 tracking-[0.12em] uppercase font-display">{roleName(c.aiId)}</span>}
                      <span className="ml-auto text-[9px] font-mono text-brown-light/30">{fmt(c.timestamp)}</span>
                      <button onClick={() => { const text = [c.content, c.innerVoice ? `【心声】\n${c.innerVoice}` : '', c.thinking ? `【thinking】\n${c.thinking}` : ''].filter(Boolean).join('\n\n'); copyText(text).then((ok) => flash(ok ? '已复制' : '复制失败')); }} className="text-brown-light/25 hover:text-accent active:scale-95 transition-all p-2.5 -m-2" title="复制"><Copy size={12} /></button>
                      {/* 二三三〇批：收藏的话一键画成纪念卡（与聊天长按「存成卡片」同一张卡） */}
                      <button onClick={() => { if (!buildMomentCardText(c)) { flash('这条没有可入卡的内容'); return; } setCardMsg(c); }} className="text-brown-light/25 hover:text-accent active:scale-95 transition-all p-2.5 -m-2" title="存成卡片"><ImageDown size={12} /></button>
                      <TwoTapDelete onConfirm={() => removeCollectedMsg(c.id)} title="删除这句" size={12} />
                    </div>
                    {!mine && hasCollectedVoice(c.content) ? (() => {
                      // playbackId 与聊天气泡同口径（`${message.id}:voice:${rowIdx}`，rowIdx 按该角色的气泡模式推导）：
                      // 聊天里点过的语音在这里直接命中同一份缓存，不再付费合成第二次。
                      const chatIds = chatVoicePlaybackIds(c.id, c.content, roles.find((r) => r.id === c.aiId)?.bubbleMode || 'short');
                      let voiceOrdinal = 0;
                      return (
                        <div className="space-y-2">
                          {collectedVoiceRows(c.content).map((row, index) => {
                            if (row.kind !== 'voice') return <p key={`${c.id}:text:${index}`} className="font-serif text-[13.5px] text-brown/90 leading-[1.85] whitespace-pre-wrap break-words"><StickerContent text={row.text} /></p>;
                            const playbackId = chatIds[voiceOrdinal] || `${c.id}:voice:fav${voiceOrdinal}`;
                            voiceOrdinal += 1;
                            return <CollectedVoiceCard key={playbackId} playbackId={playbackId} text={row.text} aiId={c.aiId} />;
                          })}
                        </div>
                      );
                    })() : (
                      <p className="font-serif text-[13.5px] text-brown/90 leading-[1.85] whitespace-pre-wrap break-words"><StickerContent text={c.content} /></p>
                    )}
                    {c.thinking && (
                      <div className="mt-2.5 rounded-xl border border-lavender/15 bg-lavender/[0.06] px-3 py-2.5">
                        <div className="text-[9.5px] text-lavender/75 tracking-wide mb-1">提供方 thinking</div>
                        <div className="font-serif text-[11.5px] text-brown-light/65 leading-[1.75] whitespace-pre-wrap break-words">{c.thinking}</div>
                      </div>
                    )}
                    {c.innerVoice && (
                      <div className="mt-2.5 rounded-xl border border-rose-warm/15 bg-rose-warm/[0.05] px-3 py-2.5">
                        <div className="text-[9.5px] text-rose-warm/75 tracking-wide mb-1">心声</div>
                        <div className="font-serif text-[11.5px] text-brown-light/65 leading-[1.75] whitespace-pre-wrap break-words">{c.innerVoice}</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === 'album' && (
        <>
          <div className="flex items-center gap-2.5 border-b border-brown-light/12 dark:border-brown-light/10 pb-2.5">
            <span className="text-[10px] text-brown-light/45 font-serif truncate">聊天图/明信片/梦/时刻卡片——都在这里；点开大图可分享，按🔖收藏＝永久存进手机</span>
          </div>
          {/* 一三三批·按来源分类（用户0714：收藏室图片要能分聊天/明信片等）；一七八批加「已收藏」=存进手机本地的 */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['全部', '聊天', '明信片', '梦境', '时刻卡片', '已收藏'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSrcFilter(s)}
                className={`px-2.5 py-1 rounded-full text-[10.5px] border transition-all active:scale-95 ${
                  srcFilter === s ? 'border-accent/40 bg-accent/10 text-brown dark:text-[#f2ead9] font-medium' : 'border-cream-dark/35 dark:border-accent/12 text-brown-light/50'
                }`}
                style={s !== '全部' && s !== '已收藏' && srcFilter === s ? { borderColor: `${srcColor(s)}66`, backgroundColor: `${srcColor(s)}1a` } : undefined}
              >
                {s}{s !== '全部' && <span className="ml-1 opacity-60">{album.filter((it) => (s === '已收藏' ? !!it.kept : it.source === s) && (aiFilter ? it.aiId === aiFilter : true)).length}</span>}
              </button>
            ))}
          </div>
          {albumList.length === 0 ? (
            <EmptyState en="No Moments Yet" zh={<>还没有图片——<AlbumGo to="chat" onGo={goAlbumSource}>聊天</AlbumGo>发图、让TA画图、<AlbumGo to="roaming" onGo={goAlbumSource}>漫游</AlbumGo>明信片都会自动收进来</>} />
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {albumList.map((it, i) => (
                <button key={`${it.src.slice(0, 40)}-${i}`} onClick={() => setViewer(it)} className="relative aspect-square rounded-xl overflow-hidden active:scale-[0.97] transition-transform">
                  {failedImageIds.has(String(it.id || imageKey(it))) ? (
                    <span className="absolute inset-0 flex items-center justify-center px-2 bg-cream-dark/30 dark:bg-white/[0.04] text-[9px] leading-relaxed text-brown-light/50">原图链接失效<br />点开可重试</span>
                  ) : (
                    <img decoding="async" loading="lazy" src={it.src} className="w-full h-full object-cover" alt="" onError={() => void retryAlbumImage(it)} />
                  )}
                  <span className="absolute left-1 bottom-1 px-1.5 py-0.5 rounded-full text-[7.5px] text-white/95 backdrop-blur-sm" style={{ backgroundColor: `${srcColor(it.source)}cc` }}>{it.source}</span>
                  {it.kept && <span className="absolute right-1 top-1 p-0.5 rounded-full bg-black/35 text-white/95 backdrop-blur-sm"><BookmarkCheck size={9} /></span>}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* 大图查看器：细线边框半透明模糊卡 */}
      {viewer && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 pgy-overlay" onClick={() => setViewer(null)}>
          <div className="max-w-lg w-full rounded-2xl border modal-line modal-sheet backdrop-blur-xl p-3 space-y-2.5" onClick={(e) => e.stopPropagation()}>
            {/* 一三三批：明信片大图上叠TA的手写字（楷体栈，显示层叠加，老明信片也生效） */}
            <div className="relative">
              {failedImageIds.has(String(viewer.id || imageKey(viewer))) ? (
                <div className="min-h-52 rounded-xl flex flex-col items-center justify-center gap-2 px-6 text-center bg-cream-dark/20 dark:bg-white/[0.03]">
                  <div className="text-[11px] leading-relaxed text-brown-light/55">这张旧图的原链接已经失效，手机里也没有留下原字节。</div>
                  <button onClick={() => void retryAlbumImage(viewer, true)} disabled={retryingImageId === String(viewer.id || imageKey(viewer))} className="text-[10px] text-accent px-2.5 py-1 rounded-lg border border-accent/20 disabled:opacity-40">
                    {retryingImageId === String(viewer.id || imageKey(viewer)) ? '正在重试…' : '再试一次找回'}
                  </button>
                </div>
              ) : (
                <img src={viewer.src} className="w-full max-h-[62vh] object-contain rounded-xl" alt="" onError={() => void retryAlbumImage(viewer)} />
              )}
              {viewer.source === '明信片' && viewer.note && !failedImageIds.has(String(viewer.id || imageKey(viewer))) && (
                <div className="absolute inset-x-0 bottom-0 px-4 pb-3 pt-10 rounded-b-xl bg-gradient-to-t from-black/50 via-black/20 to-transparent pointer-events-none">
                  <p className="postcard-hand text-white/95 text-[16px] leading-relaxed">{viewer.note.slice(0, 64)}{viewer.note.length > 64 ? '…' : ''}</p>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 px-1">
              <span className="px-2 py-0.5 rounded-full text-[9px] text-white/95" style={{ backgroundColor: `${srcColor(viewer.source)}cc` }}>{viewer.source}</span>
              <span className="text-[10px] text-brown-light/50">{roleName(viewer.aiId)}</span>
              {viewer.ts > 0 && <span className="ml-auto text-[9px] font-mono text-brown-light/35">{fmt(viewer.ts)}</span>}
              {/* 二七一〇批：一键分享/存手机——卡片、明信片、梦境图从相册就能出App，不用回聊天重新生成 */}
              <button
                onClick={shareViewerImage}
                disabled={sharing || failedImageIds.has(String(viewer.id || imageKey(viewer)))}
                className="p-1 text-brown-light/35 hover:text-accent transition-colors disabled:opacity-40"
                title="分享 / 存到手机（iPhone 走分享面板可直接存相册）"
              >
                {sharing ? <Loader2 size={14} className="animate-spin" /> : <Share2 size={14} />}
              </button>
              <button
                onClick={keepViewerImage}
                className={`p-1 transition-colors ${viewer.kept ? 'text-accent' : 'text-brown-light/35 hover:text-accent'}`}
                title={viewer.kept ? '已收藏（在手机本地图库里）' : '收藏：存进手机本地图库；梦境图会顺手删掉云端那份'}
              >
                {viewer.kept ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
              </button>
              <TwoTapDelete onConfirm={deleteViewerImage} title="删除这张图" size={14} />
              <button onClick={() => setViewer(null)} className="p-2 -m-1 text-brown-light/40 active:scale-95 transition-all"><X size={14} /></button>
            </div>
            {viewer.note && (
              <div className="flex items-start gap-2 px-1">
                <p className="font-serif italic text-[11.5px] text-brown-light/60 leading-relaxed flex-1">“{viewer.note}”</p>
                <TwoTapDelete onConfirm={deleteViewerNote} title="删除这句" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* 二三三〇批·时刻卡片弹窗（懒加载）：收藏条目按原消息id开卡，与聊天入口存的是同一张卡不重复占位 */}
      {cardMsg && (
        <Suspense fallback={null}>
          <MomentCardModal
            message={{ id: cardMsg.id, content: cardMsg.content, timestamp: cardMsg.timestamp, role: cardMsg.role, aiId: cardMsg.aiId, thinking: cardMsg.thinking, innerVoice: cardMsg.innerVoice }}
            name={cardMsg.name || (cardMsg.role === 'user' ? '我' : roleName(cardMsg.aiId))}
            accent={roles.find((r) => r.id === cardMsg.aiId)?.color || '#bf8568'}
            onClose={() => setCardMsg(null)}
          />
        </Suspense>
      )}

      <TopToast message={toast} />
    </div>
  );
}
