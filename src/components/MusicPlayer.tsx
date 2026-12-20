// ── 网易云迷你播放器（2026-07-12·第六十六批）──
// 全局单例：点歌页点▶ → 后端搜网易云拿第一首 → 走服务器代理推流(/api/music163/stream)播放。
// 挂在 Layout 里，切页面不断音；浮条=统一的细线边框半透明模糊卡。播不了(VIP/版权/没搜到)白话报错。
import { create } from 'zustand';
import { Play, Pause, X, Loader2, Music } from 'lucide-react';

interface PlayerState {
  songId: number | null;
  title: string;
  artist: string;
  cover: string;
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  errMsg: string;
  pos: number;  // 播放到第几秒（约每半秒刷一次，别每帧刷）
  dur: number;  // 总时长秒；0=还不知道（拿不到就不显示进度条）
  play: (title: string, artist?: string) => Promise<void>;
  toggle: () => void;
  seek: (sec: number) => void;
  stop: () => void;
}

let audioEl: HTMLAudioElement | null = null;
function getAudio(set: (p: Partial<PlayerState>) => void): HTMLAudioElement {
  if (!audioEl) {
    audioEl = new Audio();
    audioEl.preload = 'none';
    audioEl.onended = () => set({ status: 'paused' });
    audioEl.onerror = () => set({ status: 'error', errMsg: '这首放不了（可能是VIP或版权）' });
    // 进度（2026-07-12 第七十八批）：时长靠服务器透传的 Content-Length/Range 才拿得到
    const dur = () => (audioEl && isFinite(audioEl.duration) ? audioEl.duration : 0);
    audioEl.onloadedmetadata = () => set({ dur: dur() });
    audioEl.ondurationchange = () => set({ dur: dur() });
    let lastTick = 0;
    audioEl.ontimeupdate = () => {
      const now = Date.now();
      if (now - lastTick < 500) return;
      lastTick = now;
      set({ pos: audioEl!.currentTime || 0, dur: dur() });
    };
  }
  return audioEl;
}

// 八三一批：请求代数防连点竞态——连点两首时旧 play 的慢结果会盖掉新歌(状态/audio.src 串台)。
// 每次 play/stop 递增代数，异步途中发现代数变了就整段作废。
let playSeq = 0;
export const useMusicPlayer = create<PlayerState>((set, get) => ({
  songId: null, title: '', artist: '', cover: '', status: 'idle', errMsg: '', pos: 0, dur: 0,
  play: async (title, artist = '') => {
    const seq = ++playSeq;
    const a = getAudio(set);
    set({ status: 'loading', title, artist, cover: '', errMsg: '', songId: null, pos: 0, dur: 0 });
    try {
      const r = await fetch(`/api/music163/search?q=${encodeURIComponent(`${title} ${artist}`.trim())}&limit=8`);
      const d = await r.json();
      if (seq !== playSeq) return;
      // 八三一批：服务端 {error}（如依赖没装/接口挂了）以前被当成"没搜到"——把真实原因说出来
      if (!r.ok || d?.error) { set({ status: 'error', errMsg: String(d?.error || `搜索服务出错（HTTP ${r.status}）`).slice(0, 60) }); return; }
      const hits: any[] = Array.isArray(d?.songs) ? d.songs : [];
      if (!hits.length) { set({ status: 'error', errMsg: '网易云没搜到这首' }); return; }
      // 排序（2026-07-12 治"怎么都放不了"）：第一条经常是拿不到地址的VIP翻唱——
      // 优先 歌手对得上 > 歌名全等 > 非VIP(fee≠1)，然后逐条要地址，能播哪条播哪条。
      const norm = (s: string) => String(s || '').toLowerCase().replace(/\s+/g, '');
      const score = (h: any) => (artist && norm(h.artist).includes(norm(artist)) ? 4 : 0) + (norm(h.name) === norm(title) ? 2 : 0) + (h.fee !== 1 ? 1 : 0);
      const ordered = [...hits].sort((x, y) => score(y) - score(x));
      let chosen: any = null;
      for (const h of ordered.slice(0, 5)) {
        try {
          const u = await fetch(`/api/music163/url/${h.id}`).then((x) => x.json());
          if (seq !== playSeq) return;
          if (u?.url) { chosen = h; break; }
        } catch { /* 下一条 */ }
      }
      if (seq !== playSeq) return;
      if (!chosen) { set({ status: 'error', errMsg: '这首搜到的几个版本都放不了（VIP或版权）' }); return; }
      set({ songId: chosen.id, title: chosen.name || title, artist: chosen.artist || artist, cover: chosen.cover || '' });
      a.src = `/api/music163/stream/${chosen.id}`;
      await a.play();
      if (seq !== playSeq) return;
      set({ status: 'playing' });
    } catch {
      if (seq !== playSeq) return; // 被新的一首/停止顶掉的旧请求，别用旧错误盖新状态
      set({ status: 'error', errMsg: '播放没起来（网络或版权问题）' });
    }
  },
  toggle: () => {
    const a = getAudio(set);
    const st = get().status;
    if (st === 'playing') { a.pause(); set({ status: 'paused' }); }
    else if (st === 'paused') { a.play().then(() => set({ status: 'playing' }), () => set({ status: 'error', errMsg: '续播失败' })); }
  },
  seek: (sec) => {
    const a = getAudio(set);
    const d = get().dur;
    if (!d) return;
    try { a.currentTime = Math.max(0, Math.min(d, sec)); set({ pos: a.currentTime }); } catch { /* 有的流不许seek，算了 */ }
  },
  stop: () => {
    playSeq++; // 在途的旧 play 全部作废，别让它把刚关掉的播放器又拉起来
    const a = getAudio(set);
    a.pause(); a.removeAttribute('src'); try { a.load(); } catch { /* 忽略 */ }
    set({ songId: null, title: '', artist: '', cover: '', status: 'idle', errMsg: '', pos: 0, dur: 0 });
  },
}));

// 浮动迷你条：有歌/在加载/报错时出现在底部导航上方；细线边框半透明模糊卡（统一弹层语言）。
const fmtSec = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function MusicMiniPlayer() {
  const { title, artist, cover, status, errMsg, pos, dur, toggle, seek, stop } = useMusicPlayer();
  if (status === 'idle') return null;
  const showBar = dur > 0 && (status === 'playing' || status === 'paused');
  return (
    <div className="fixed left-4 right-4 bottom-24 z-[85] pointer-events-none">
      <div className="pointer-events-auto mx-auto max-w-md px-3 py-2 rounded-2xl border modal-line modal-sheet backdrop-blur-xl shadow-lg">
        <div className="flex items-center gap-3">
          {cover
            ? <img src={cover} alt="" className={`w-9 h-9 rounded-full object-cover shrink-0 ${status === 'playing' ? 'animate-[spin_8s_linear_infinite]' : ''}`} />
            : <span className="w-9 h-9 rounded-full bg-accent/12 flex items-center justify-center shrink-0"><Music size={15} className="text-accent/60" /></span>}
          <div className="flex-1 min-w-0">
            {status === 'error' ? (
              <div className="text-[11.5px] text-rose-warm/85 truncate">{errMsg}</div>
            ) : (
              <>
                <div className="text-[12.5px] text-brown dark:text-[#f2ead9] font-serif truncate">{title}</div>
                {artist && <div className="text-[10px] text-brown-light/45 truncate">{artist}</div>}
              </>
            )}
          </div>
          {status === 'loading' && <Loader2 size={16} className="animate-spin text-accent/60 shrink-0" />}
          {(status === 'playing' || status === 'paused') && (
            <button onClick={toggle} className="p-2 rounded-full bg-accent/12 text-accent shrink-0 active:scale-95 transition-transform">
              {status === 'playing' ? <Pause size={14} /> : <Play size={14} />}
            </button>
          )}
          <button onClick={stop} className="p-1.5 text-brown-light/40 hover:text-brown shrink-0" title="关掉"><X size={14} /></button>
        </div>
        {/* 进度条（2026-07-12 第七十八批·可拖动）：时长拿得到才显示；拖到哪播到哪（服务器Range透传兜着） */}
        {showBar && (
          <div className="flex items-center gap-2 pt-1.5 pb-0.5">
            <span className="text-[9px] font-mono text-brown-light/45 shrink-0 w-8 text-right" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtSec(pos)}</span>
            <input
              type="range" min={0} max={Math.ceil(dur)} step={1} value={Math.min(pos, dur)}
              onChange={(e) => seek(Number(e.target.value))}
              className="flex-1 h-1 cursor-pointer"
              style={{ accentColor: 'var(--color-accent, #c8a470)' }}
            />
            <span className="text-[9px] font-mono text-brown-light/45 shrink-0 w-8" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtSec(dur)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
