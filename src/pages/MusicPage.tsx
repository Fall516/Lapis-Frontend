import { useState, useEffect, useRef } from 'react';
import { Music, Plus, X, Play, Check, Loader2, RefreshCw, Headphones } from 'lucide-react';
import { useMusicPlayer } from '../components/MusicPlayer';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { ModuleSummary } from '../components/ModuleSummary';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { EmptyState } from '../components/EmptyState';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { boardMemory } from '../utils/memoryService';
import { useSaveFlash } from '../utils/useSaveFlash';

interface Song {
  id: number;
  title: string;
  artist: string;
  requested_by: string;
  note: string;
  played: boolean;
  created_at: string;
}

export function MusicPage() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const { aiFilter, viewAiId, roles } = useRoleView('music');
  const cacheKey = `music-songs-${viewAiId}`;
  const cachedSongs = useRef(getCache<Song[]>(cacheKey));
  const firstLoad = useRef(true);
  const [songs, setSongs] = useState<Song[]>(() => cachedSongs.current ?? []);
  const [loading, setLoading] = useState(!cachedSongs.current);
  const [refreshing, setRefreshing] = useState(false);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState(false);
  const songFlash = useSaveFlash(); // 八九五批：保存失败可见化
  const [saveErr, setSaveErr] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [tab, setTab] = useState<'queue' | 'played'>('queue');
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  // 网易云账号（2026-07-12 第六十七批）：贴一次 MUSIC_U Cookie → 服务器存 data/netease-cookie.txt，
  // 之后点歌就是你的登录身份（VIP歌、海外IP被拒的歌都能播）。走 PEEK_KEY 门禁（和查岗同一把，localStorage 'peek-key'）。
  const [showMu, setShowMu] = useState(false);
  const [muVal, setMuVal] = useState('');
  const [muMsg, setMuMsg] = useState('');
  const [muSaving, setMuSaving] = useState(false); // 九九三批：异步保存加载态
  const saveMusicU = async () => {
    if (muSaving) return;
    const key = (localStorage.getItem('peek-key') || '').trim();
    if (!key) { setMuMsg('先到 设置→查岗 填一次接入密钥（和这里共用同一把）'); return; }
    setMuSaving(true); // 九九三批：保存期间转圈+防双击
    try {
      const r = await fetch('/api/music163/cookie', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, musicU: muVal.trim() }) });
      const d = await r.json();
      if (d?.ok) { setMuMsg(muVal.trim() ? '存好了，之后点歌就是你的网易云身份（含VIP）' : '已清除，退回游客身份'); setMuVal(''); }
      else setMuMsg(d?.error || '没存上');
    } catch { setMuMsg('服务器没接到，稍后再试'); }
    finally { setMuSaving(false); }
    setTimeout(() => setMuMsg(''), 6000);
  };

  const load = async () => {
    const key = cacheKey;
    let q = supabase.from('song_requests').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q.order('created_at', { ascending: false });
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setSongs(data);
    }
    if (keyRef.current === key) setLoading(false);
  };

  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      if (cachedSongs.current) return;
    } else {
      // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，不再挂着上一位的等网络
      const cached = getCache<Song[]>(cacheKey);
      setSongs(cached ?? []);
      setLoading(cached === null);
    }
    load();
  }, [viewAiId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const addSong = async () => {
    if (!title.trim()) return;
    setAdding(true);
    setSaveErr('');
    const { data: ins, error } = await supabase.from('song_requests').insert({
      title: title.trim(),
      artist: artist.trim(),
      note: note.trim(),
      requested_by: 'user',
      ai_id: aiFilter || currentAiId,
    }).select('id');
    // 二九六批·失败保留你填的不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setAdding(false); setSaveErr(`没点上：${error.message || '网络或云端出错'}。你填的还在，稍后再点一次`); songFlash.flashFail(); return; }
    // 板块内容进记忆(开关 boardToMemory)：点的歌顺手记一条简短记忆，零 token、按 id 幂等
    boardMemory(aiFilter || currentAiId, 'song_requests', (ins as any)?.[0]?.id, { title: title.trim(), artist: artist.trim(), note: note.trim() });
    setTitle('');
    setArtist('');
    setNote('');
    setShowForm(false);
    await load();
    setAdding(false);
  };

  const togglePlayed = async (id: number, played: boolean) => {
    await supabase.from('song_requests').update({ played: !played }).eq('id', id);
    await load();
  };

  const deleteSong = async (id: number) => {
    await supabase.from('song_requests').delete().eq('id', id);
    await load();
  };

  const queueCount = songs.filter((s) => !s.played).length;
  const playedCount = songs.filter((s) => s.played).length;
  const filtered = songs.filter((s) => (tab === 'queue' ? !s.played : s.played));

  const nameOf = (id: string) => (id === 'user' ? '我' : (roles.find((r) => r.id === id)?.name || '角色'));

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="animate-spin text-sky" size={24} />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Jukebox"
        title="点歌台"
        icon={<Music size={22} className="text-sky shrink-0" strokeWidth={1.8} />}
        subtitle="点给彼此的歌，与藏在里面的话"
        focusValue={songs.length}
        focusLabel="songs"
        controls={<>
          <RoleViewPicker pageKey="music" />
          <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
          <GenerateOnceButton moduleKey="music" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={load} title="让 TA 点一首歌" />
          <button
            onClick={() => setShowForm(!showForm)}
            title="手动添加"
              className="p-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-white/40 dark:border-white/10 shadow-sm text-brown-light/40 hover:text-sky active:opacity-75 transition-all"
          >
            {showForm ? <X size={16} /> : <Plus size={16} />}
          </button>
        </>}
      />

      <ModuleSummary
        module="music"
        moduleName="点歌"
        generatePrompt="[指令-生成摘要]读取song_requests全部记录。统计已播放/未播放、各requested_by的数量百分比。150字内概括歌曲风格偏好和推荐趋势。列出最近5首歌名和推荐人。估算token数(每首约20tokens)。UPSERT到module_summaries(module='music')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {showForm && (
        <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3.5 animate-fade-in">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="歌名"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[15px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          <input
            value={artist}
            onChange={(e) => setArtist(e.target.value)}
            placeholder="歌手（选填）"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 text-[13.5px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="想说的话（选填）"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[13.5px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={addSong}
            disabled={adding || !title.trim()}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${songFlash.failed ? songFlash.failClass : ''}`}
          >
            {songFlash.failed ? '没点上，再点一次' : adding ? '点歌中…' : '点这首歌'}
          </button>
        </div>
      )}

      {/* 栏目式下划线 tab —— 待播 / 已播 */}
      <div className="border-b border-brown-light/12 dark:border-brown-light/10">
        <div className="flex items-center gap-6 -mb-px">
          {(['queue', 'played'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`relative shrink-0 pb-2.5 text-[12.5px] tracking-[0.05em] transition-colors ${tab === t ? 'text-brown font-medium' : 'text-brown-light/45 hover:text-brown-light/70'}`}
            >
              {t === 'queue' ? '待播' : '已播'} <span className="text-[10px] text-brown-light/30 font-mono">{t === 'queue' ? queueCount : playedCount}</span>
              {tab === t && <span className="absolute left-0 right-0 -bottom-px h-[1.5px] rounded-full bg-accent" />}
            </button>
          ))}
        </div>
      </div>

      {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
      {filtered.length === 0 ? (
        <EmptyState en={tab === 'queue' ? 'Empty Queue' : 'Nothing Played'} zh={tab === 'queue' ? '还没有点歌，添一首放给彼此听吧' : '还没有播放过的歌'} />
      ) : (
        /* 三四七〇批：frost-lite=壁纸态下给编辑式曲目单垫磨砂承托卡；无壁纸零样式 */
        <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08] frost-lite">
          {filtered.map((song, i) => (
            <div key={song.id} className="group flex items-start gap-3.5 py-3.5">
              {/* 编辑式曲目序号 */}
              <span className="font-display text-[15px] text-brown-light/30 w-6 text-right shrink-0 pt-0.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {String(i + 1).padStart(2, '0')}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <h3 className="font-serif text-[15px] text-brown leading-snug">{song.title}</h3>
                  {song.artist && (
                    <span className="font-serif text-[12px] text-brown-light/45 italic">{song.artist}</span>
                  )}
                </div>
                {song.note && (
                  <p className="font-serif text-[12.5px] text-brown-light/55 italic mt-1 leading-[1.7]">「{song.note}」</p>
                )}
                <div className="text-[9px] text-brown-light/35 tracking-[0.16em] uppercase font-display mt-1.5">
                  {nameOf(song.requested_by)} 点 · {new Date(song.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                </div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                {/* 真播放（2026-07-12）：走网易云搜第一首→服务器代理推流，全局迷你条里控制 */}
                <button
                  onClick={() => useMusicPlayer.getState().play(song.title, song.artist)}
                  title="放这首歌（网易云）"
                  className="p-2 rounded-full text-brown-light/35 hover:text-accent hover:bg-accent/8 transition-colors"
                >
                  <Headphones size={15} />
                </button>
                <button
                  onClick={() => togglePlayed(song.id, song.played)}
                  title={song.played ? '标记为未播' : '标记为已播'}
                  className={`p-2 rounded-full transition-colors ${
                    song.played
                      ? 'text-mint hover:bg-mint/10'
                      : 'text-brown-light/35 hover:text-sky hover:bg-sky/8'
                  }`}
                >
                  {song.played ? <Check size={15} /> : <Play size={15} />}
                </button>
                <TwoTapDelete onConfirm={() => deleteSong(song.id)} title="删除这首歌" armedTitle="再点一次，这首歌就删了" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── 网易云账号（脚注式入口）：很多歌"游客身份"拿不到播放地址，贴一次 MUSIC_U 就都能放 ── */}
      <div className="pt-2 pb-1">
        <button onClick={() => setShowMu((v) => !v)} className="w-full flex items-center gap-2.5 text-left active:scale-[0.995] transition-transform">
          <Music size={12} className="text-sky/50 shrink-0" strokeWidth={1.6} />
          <span className="font-serif text-[11.5px] text-brown-light/50">有的歌放不了？登录你的网易云就能放（VIP歌也行）</span>
          <span className="flex-1 h-px bg-gradient-to-r from-brown-light/15 to-transparent" />
          <span className="text-brown-light/35 text-[10px] shrink-0 font-display tracking-[0.15em]">{showMu ? '收起' : '设置'}</span>
        </button>
        {showMu && (
          <div className="mt-3 space-y-2.5 px-0.5">
            <p className="text-[10.5px] text-brown-light/45 leading-[1.8] font-serif">
              手机浏览器打开 music.163.com 登录后，在浏览器 Cookie 里找到 <span className="font-display">MUSIC_U</span> 的值贴进来（只存在你自己的服务器上，不进代码库）。留空保存＝清除、退回游客身份。
            </p>
            <div className="flex items-center gap-2.5">
              <input value={muVal} onChange={(e) => setMuVal(e.target.value)} placeholder="粘贴 MUSIC_U 的值…" type="password"
                className="flex-1 min-w-0 bg-transparent border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-1.5 font-serif text-[12.5px] text-brown focus:outline-none focus:border-accent/50" />
              <button onClick={saveMusicU} disabled={muSaving} className="px-3.5 py-1.5 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[11px] tracking-[0.12em] hover:bg-accent/10 active:scale-95 transition-all disabled:opacity-40 shrink-0 flex items-center gap-1.5">{muSaving && <Loader2 size={11} className="animate-spin" />} 保存</button>
            </div>
            {muMsg && <div className="text-[11px] font-serif text-accent/80">{muMsg}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
