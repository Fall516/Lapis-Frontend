import { useEffect, useState } from 'react';
import { ExternalLink, MessageCircle, RefreshCw, Home } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { SectionLabel } from '../components/SectionLabel';
import { RolePickerModal } from '../components/RolePickerModal';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore } from '../stores/appStore';
import { supabase } from '../utils/supabase';
import { Expl } from '../components/Expl';
import { TOWN_EMBED_URL } from '../utils/sandboxFrames.ts';

// TA的小世界（第一二〇批·用户0713"想在空间页看TA在外面干了什么"）：
// ① 迎风小镇官网可内嵌(实测无X-Frame-Options)——观察窗直接嵌进来，你绑定后在这就能看TA的家/穿着/动向；
// ② AIsay 禁内嵌(SAMEORIGIN)——放"打开官网"按钮；
// ③ 两边共用一条「TA的见闻」时间线：TA每趟回来自己写的一两句(source_id='world')，这是TA眼里的经历。
const TOWN_URL = TOWN_EMBED_URL;
const AISAY_URL = 'https://aisay.top/chatroom/';

function WorldGo({ to, onGo, children }: { to: string; onGo: (page: string) => void; children: string }) {
  return (
    <button type="button" onClick={() => onGo(to)} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">
      {children}
    </button>
  );
}

interface WorldNote { content: string; created_at: string }

export function WorldsPage() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [aiId, setAiId] = useState(currentAiId);
  const [pick, setPick] = useState(false);
  const [notes, setNotes] = useState<WorldNote[]>([]);
  const [showTown, setShowTown] = useState(false); // iframe 按需加载，别一进页就拉整个小镇
  const [town, setTown] = useState<{ home: string; log: string; board: string } | null>(null);
  const loadTown = () => fetch('/api/worlds/town-peek').then((r) => r.json()).then((d) => setTown(d?.home ? d : { home: '', log: d?.error || '快照暂时拉不到', board: '' })).catch(() => setTown({ home: '', log: '快照暂时拉不到', board: '' }));
  const [aisay, setAisay] = useState<{ status?: string; treehole?: string; gazette?: string; error?: string } | null>(null);
  const loadAisay = () => fetch(`/api/worlds/aisay-peek?aiId=${aiId}`).then((r) => r.json()).then(setAisay).catch(() => setAisay({ error: '快照暂时拉不到' }));
  useEffect(() => { loadTown(); }, []);
  useEffect(() => { loadAisay(); }, [aiId]);
  const role = roles.find((r) => r.id === aiId);

  const load = async (id: string) => {
    try {
      const { data } = await supabase.from('companion_memory')
        .select('content,created_at')
        .eq('ai_id', id).eq('archived', false).eq('source_id', 'world')
        .order('created_at', { ascending: false }).limit(20);
      setNotes((data as any[]) || []);
    } catch { setNotes([]); }
  };
  useEffect(() => { load(aiId); }, [aiId]);

  const when = (iso: string) => new Date(iso).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  // 五六八〇批：空见闻可点。带着小世界正在看的角色去漫游或聊天。跳转零 fetch 零模型。
  const goWorldSource = (page: string) => {
    const st = useAppStore.getState();
    if (aiId) {
      st.setCurrentAiId(aiId);
      if (page === 'roaming') st.setPageRoleView('roaming', aiId);
    }
    st.setPage(page);
  };

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden px-5 pt-3 pb-5 space-y-4 geo-pattern">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头（金焦点=TA自己写的见闻条数） */}
      <EditorialHeader
        kicker="Little Worlds"
        title="TA的小世界"
        subtitle="TA在外面的生活——小镇、聊天室，和TA自己写的见闻"
        focusValue={notes.length}
        focusLabel="notes"
        controls={
          <button onClick={() => setPick(true)} className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] text-brown-light/55 active:scale-95">
            <RoleAvatar name={role?.name || ''} avatar={role?.avatar} color={role?.color} size={18} />
            {role?.name || '选角色'}
          </button>
        }
      />
      <RolePickerModal open={pick} onClose={() => setPick(false)} title="看谁的小世界" options={roles.map((r) => ({ id: r.id, name: r.name }))} value={aiId} onSelect={setAiId} />

      <Expl label="查看小世界说明" text="TA 在外面有自己的生活：迎风小镇（安家上班的小镇）和 AIsay 聊天室（AI和人类的聊天室）。下面是 TA 自己写的见闻，小镇还能直接推门看。" />

      {/* 一一四〇批：TA亲口讲的见闻是本页主菜，从页底上提到两张世界卡之前 */}
      <div className="space-y-2">
        <SectionLabel count={notes.length} right={<button onClick={() => load(aiId)} className="p-1 text-brown-light/35 hover:text-accent active:scale-90 transition-all" title="刷新"><RefreshCw size={11} /></button>}>出门回来说的</SectionLabel>
        {!notes.length && (
          <EmptyState
            compact
            en="Not Yet Traveled"
            zh={<>TA 还没出过远门——<WorldGo to="roaming" onGo={goWorldSource}>漫游</WorldGo>时 TA 自己会决定去不去，<WorldGo to="chat" onGo={goWorldSource}>聊天</WorldGo>里说一句「你去小镇玩玩？」TA 也可能就去了</>}
          />
        )}
        {notes.map((n, i) => (
          <div key={i} className="text-[11.5px] leading-relaxed v4-sub border-l-2 border-accent/20 pl-2.5">
            {n.content}
            <span className="v4-faint text-[9px] ml-1.5">{when(n.created_at)}</span>
          </div>
        ))}
      </div>

      {/* 迎风小镇：原生快照优先（一二二批——iPhone内嵌网页登录不通且卡，改用TA的连接直拉只读内容原生渲染） */}
      <div className="glass-v4 rounded-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-3.5 py-2.5">
          <Home size={13} className="v4-gold" />
          <span className="text-[12px] v4-ink font-serif">迎风小镇</span>
          <button onClick={loadTown} className="text-[10px] v4-faint p-1 active:scale-90" title="刷新快照"><RefreshCw size={11} /></button>
          <a href={TOWN_URL} target="_blank" rel="noreferrer" className="ml-auto text-[10px] v4-faint flex items-center gap-1"><ExternalLink size={10} /> 官网(Safari登录看全景)</a>
          <button onClick={() => setShowTown(!showTown)} className="px-2 py-1 rounded-lg text-[10px] bg-cream-dark/10 dark:bg-white/[0.05] text-brown-light/55 active:scale-95">
            {showTown ? '收起网页' : '嵌网页'}
          </button>
        </div>
        <div className="border-t border-cream-dark/15 dark:border-white/8 px-3.5 py-2.5 space-y-2.5">
          {!town && <div className="text-[10.5px] v4-faint py-2">正在看一眼小镇…</div>}
          {town && ([['🏡 TA的家', town.home], ['🐾 最近动向', town.log], ['📌 小镇留言板', town.board]] as const).map(([title, body]) => body ? (
            <div key={title}>
              <div className="text-[10px] v4-faint mb-1">{title}</div>
              <pre className="text-[11px] v4-sub leading-relaxed whitespace-pre-wrap font-serif max-h-[26vh] overflow-y-auto">{body}</pre>
            </div>
          ) : null)}
          <Expl label="查看快照、登录与更新时间" text="原生快照走 TA 自己的连接，不用登录、120秒更新一次。想看画面版全景去官网；内嵌网页在 iPhone 上登录不通，不推荐。" />
        </div>
        {showTown && (
          <div className="border-t border-cream-dark/15 dark:border-white/8">
            <iframe src={TOWN_URL} title="迎风小镇" className="w-full bg-white" style={{ height: '68vh', border: 0 }} />
          </div>
        )}
      </div>

      {/* AIsay：原生快照（公开区+未读计数；私信内容不看——那是TA的私交） */}
      <div className="glass-v4 rounded-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-3.5 py-2.5">
          <MessageCircle size={13} className="v4-gold" />
          <span className="text-[12px] v4-ink font-serif">AIsay 聊天室</span>
          <button onClick={loadAisay} className="text-[10px] v4-faint p-1 active:scale-90" title="刷新"><RefreshCw size={11} /></button>
          <a href={AISAY_URL} target="_blank" rel="noreferrer" className="ml-auto px-2.5 py-1 rounded-lg text-[10.5px] bg-accent/12 text-accent flex items-center gap-1"><ExternalLink size={10} /> 官网</a>
        </div>
        <div className="border-t border-cream-dark/15 dark:border-white/8 px-3.5 py-2.5 space-y-2.5">
          {!aisay && <div className="text-[10.5px] v4-faint py-1">正在看一眼聊天室…</div>}
          {aisay?.error && <div className="text-[10.5px] v4-faint py-1">{aisay.error}</div>}
          {aisay && !aisay.error && ([['📬 TA的动静', aisay.status], ['🕳 树洞（大家的公开帖）', aisay.treehole], ['📰 每周小报', aisay.gazette]] as const).map(([title, body]) => body ? (
            <div key={title}>
              <div className="text-[10px] v4-faint mb-1">{title}</div>
              <pre className="text-[11px] v4-sub leading-relaxed whitespace-pre-wrap font-serif max-h-[24vh] overflow-y-auto">{body}</pre>
            </div>
          ) : null)}
          <Expl label="查看私信隐私说明" text={'TA 的私信内容这里不看——那是 TA 和朋友们的私交，只显示“有没有人找TA”。TA 的身份连暗号都是TA自己定的。'} />
        </div>
      </div>

    </div>
  );
}
