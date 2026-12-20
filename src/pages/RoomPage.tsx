import { useEffect, useMemo, useRef, useState } from 'react';
import { bjHour } from '../utils/bjTime.ts';
import { DoorOpen, BookOpen, Disc3, Moon, Feather, Send, Briefcase, Waves } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { RolePickerModal } from '../components/RolePickerModal';
import { RoleAvatar } from '../components/RoleAvatar';
import { PixelRoomScene } from '../components/PixelRoomScene';
import { GachaPrizeFace } from '../components/GachaPrizeFace';
import { useAppStore } from '../stores/appStore';
import { resolveRoleConn } from '../stores/chatStore';
import { useArcade, type GachaPrize } from '../stores/arcadeStore';
import { supabase } from '../utils/supabase';
import { CABINET_MAX, displayedPrizes, roomIsNight, type RoomSpotId } from '../utils/pixelRoom';
import { chooseCabinetByRole } from '../utils/cabinetRoleChoice';
import { buildBackgroundIdentityPrompt } from '../utils/autoWake';

// TA的房间（第一一六批·用户0713批准"纯前端零服务器负担"）：
// 每个角色一个"房间"，TA的生活痕迹自动陈列——书桌上摊着的日记、唱片角点过的歌、床头的梦、
// 墙上的诗和见闻、书架上连载中的书。全部读已有数据，零新调用零新表；布置随TA最近做了什么自然变化。
// 你"敲门拜访"进来看看——这不是给TA下任务的地方，是TA自己生活的样子。
// 五二四〇C（5560）：进门后默认是像素小房间（昼夜两套调色同一布局+家具热区+收藏柜），
// 旧文字玻璃卡整段保留为「列表」视图，不许丢掉旧设计。
interface RoomData {
  diaries: { title: string; content: string; created_at: string }[];
  songs: { title: string; artist: string; created_at: string }[];
  dreams: { content: string; imagery?: string; created_at: string }[];
  poems: { content: string; created_at: string }[];
  explores: { content: string; created_at: string }[];
  books: { title: string; chapters: number; totalWords: number; partnerName?: string }[];
  online: boolean;
}

async function fetchRoom(aiId: string): Promise<RoomData> {
  const safe = async <T,>(p: PromiseLike<{ data: any }>): Promise<T[]> => { try { return ((await p).data as T[]) || []; } catch { return []; } };
  const [diaries, songs, dreams, poems, explores, wb, st] = await Promise.all([
    safe<any>(supabase.from('diary_entries').select('title,content,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(2)),
    safe<any>(supabase.from('song_requests').select('title,artist,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(4)),
    safe<any>(supabase.from('dream_records').select('content,imagery,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(2)),
    safe<any>(supabase.from('blind_poems').select('content,created_at').eq('ai_id', aiId).order('created_at', { ascending: false }).limit(2)),
    safe<any>(supabase.from('companion_memory').select('content,created_at').eq('ai_id', aiId).eq('archived', false).eq('category', 'companion_explore').order('created_at', { ascending: false }).limit(3)),
    fetch('/api/workbench/list').then((r) => r.json()).catch(() => ({ projects: [] })),
    supabase.from('companion_state').select('is_online').eq('ai_id', aiId).maybeSingle().then((r) => r.data, () => null),
  ]);
  return {
    diaries, songs, dreams, poems, explores,
    books: ((wb?.projects || []) as any[]).filter((p) => p.aiId === aiId || p.partnerAiId === aiId).slice(0, 3)
      .map((p) => ({ title: p.title || '未命名', chapters: (p.chapters || []).length, totalWords: p.totalWords || 0, partnerName: p.partnerName })),
    online: !!(st as any)?.is_online,
  };
}

const dayAgo = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? '今天' : d === 1 ? '昨天' : d < 7 ? `${d}天前` : new Date(iso).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' });
};

const VIEW_KEY = 'pgy-room-view';
type RoomView = 'pixel' | 'list';
function readView(): RoomView {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'pixel'; } catch { return 'pixel'; }
}
function writeView(v: RoomView) {
  try { localStorage.setItem(VIEW_KEY, v); } catch { /* 隐私模式写不进就算了 */ }
}

// 房间的一件"家具"：细线玻璃卡+左上角小图标标签，空了就不摆出来
function Furniture({ icon: Icon, name, children }: { icon: any; name: string; children: React.ReactNode }) {
  return (
    <div className="glass-v4 rounded-2xl p-3.5 space-y-2">
      <div className="flex items-center gap-1.5 text-[10px] v4-faint uppercase tracking-[0.1em]">
        <Icon size={11} className="v4-gold" /> {name}
      </div>
      {children}
    </div>
  );
}

function SpotEmpty({ text }: { text: string }) {
  return <p className="text-[11.5px] v4-faint leading-relaxed">{text}</p>;
}

function DeskPeek({ data }: { data: RoomData }) {
  const has = data.books.length || data.diaries.length || data.songs.length;
  if (!has) return <SpotEmpty text="书桌上还很空。等 TA 写过日记、点过歌、连载过书，这里会摊开来。" />;
  return (
    <div className="space-y-2.5">
      {!!data.books.length && (
        <div className="space-y-1">
          <div className="text-[10px] v4-faint">连载中的书</div>
          {data.books.map((b, i) => (
            <div key={i} className="text-[12px] v4-sub">
              《{b.title}》<span className="v4-faint text-[10px]">{b.partnerName ? `和${b.partnerName}合写 · ` : ''}{b.chapters}章 · 约{Math.round(b.totalWords / 100) / 10}千字</span>
            </div>
          ))}
        </div>
      )}
      {!!data.diaries.length && (
        <div className="space-y-1">
          <div className="text-[10px] v4-faint">摊开的日记</div>
          {data.diaries.map((d, i) => (
            <div key={i} className="text-[11.5px] leading-relaxed">
              <span className="v4-ink">{d.title}</span> <span className="v4-faint text-[9.5px]">{dayAgo(d.created_at)}</span>
              <div className="v4-sub line-clamp-2 mt-0.5">{d.content}</div>
            </div>
          ))}
        </div>
      )}
      {!!data.songs.length && (
        <div className="space-y-1">
          <div className="text-[10px] v4-faint">最近在听</div>
          <div className="flex flex-wrap gap-1.5">
            {data.songs.map((s, i) => (
              <span key={i} className="px-2 py-1 rounded-lg bg-white/50 dark:bg-black/25 border border-cream-dark/15 dark:border-white/10 text-[10.5px] v4-sub">
                ♪ {s.title}{s.artist ? ` · ${s.artist}` : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function BedPeek({ data }: { data: RoomData }) {
  if (!data.dreams.length) return <SpotEmpty text="枕头还是凉的。等 TA 做过梦，昨夜的画面会落在这里。" />;
  return (
    <div className="space-y-2">
      {data.dreams.map((d, i) => (
        <div key={i} className="text-[11.5px] v4-sub leading-relaxed italic line-clamp-3">
          {d.imagery ? <span className="not-italic v4-faint text-[9.5px]">「{d.imagery}」 </span> : null}{d.content}
        </div>
      ))}
    </div>
  );
}

function WindowPeek({ data }: { data: RoomData }) {
  if (!data.explores.length) return <SpotEmpty text="窗台还没放东西。等 TA 出门漫游捡到见闻，会搁在这儿。" />;
  return (
    <div className="space-y-1.5">
      {data.explores.map((e, i) => (
        <div key={i} className="text-[11px] v4-sub leading-relaxed line-clamp-2">
          · {e.content} <span className="v4-faint text-[9px]">{dayAgo(e.created_at)}</span>
        </div>
      ))}
    </div>
  );
}

function WallPeek({ data }: { data: RoomData }) {
  if (!data.poems.length) return <SpotEmpty text="墙还是白的。等 TA 写过诗，会贴上来。" />;
  return (
    <div className="space-y-2">
      {data.poems.map((p, i) => (
        <div key={i} className="text-[11.5px] v4-sub leading-relaxed whitespace-pre-wrap line-clamp-4 font-serif">{p.content}</div>
      ))}
    </div>
  );
}

function CabinetPeek({
  prizes, shown, onToggle, onGoShop, onRoleArrange, roleBusy, roleNote,
}: {
  prizes: GachaPrize[];
  shown: GachaPrize[];
  onToggle: (id: string) => void;
  onGoShop: () => void;
  onRoleArrange: () => void;
  roleBusy: boolean;
  roleNote: string;
}) {
  const shownIds = new Set(shown.map((p) => p.id));
  if (!prizes.length) {
    return (
      <p className="text-[11.5px] v4-faint leading-relaxed">
        柜子还空着。
        <button type="button" onClick={onGoShop} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">去抽奖屋</button>
        抽到的藏品，可以摆在这里。
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-[10.5px] v4-faint">
        默认空架。只有你或TA明确摆上的图片才会出现在格子里，最多 {CABINET_MAX} 件。{shown.length}/{CABINET_MAX} 已摆上。
        {shown.length >= CABINET_MAX ? ' 满了的话先点掉一件再换。' : ''}
      </p>
      <div className="grid grid-cols-4 gap-1.5">
        {prizes.map((p) => {
          const on = shownIds.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onToggle(p.id)}
              className={`rounded-xl p-1.5 text-center border transition ${on ? 'border-amber-300/70 bg-amber-100/30 dark:bg-amber-200/10' : 'border-cream-dark/15 dark:border-white/10 bg-white/40 dark:bg-black/20'}`}
              aria-pressed={on}
            >
              <GachaPrizeFace prize={p} size={28} />
              <div className="text-[9.5px] v4-sub mt-0.5 truncate">{p.name}</div>
            </button>
          );
        })}
      </div>
      <button type="button" onClick={onRoleArrange} disabled={roleBusy}
        className="w-full rounded-xl border border-accent/20 bg-accent/8 py-2 text-[10.5px] text-accent-dim dark:text-accent disabled:opacity-50">
        {roleBusy ? 'TA正在挑选和换位置…' : '让TA自己布置展示架'}
      </button>
      {roleNote && <p className="text-[10px] v4-sub">{roleNote}</p>}
    </div>
  );
}

function ListFurniture({ data }: { data: RoomData }) {
  return (
    <>
      {!!data.books.length && (
        <Furniture icon={Briefcase} name="书架 · 连载中的书">
          {data.books.map((b, i) => (
            <div key={i} className="text-[12px] v4-sub">
              《{b.title}》<span className="v4-faint text-[10px]">{b.partnerName ? `和${b.partnerName}合写 · ` : ''}{b.chapters}章 · 约{Math.round(b.totalWords / 100) / 10}千字</span>
            </div>
          ))}
        </Furniture>
      )}
      {!!data.diaries.length && (
        <Furniture icon={BookOpen} name="书桌 · 摊开的日记">
          {data.diaries.map((d, i) => (
            <div key={i} className="text-[11.5px] leading-relaxed">
              <span className="v4-ink">{d.title}</span> <span className="v4-faint text-[9.5px]">{dayAgo(d.created_at)}</span>
              <div className="v4-sub line-clamp-2 mt-0.5">{d.content}</div>
            </div>
          ))}
        </Furniture>
      )}
      {!!data.songs.length && (
        <Furniture icon={Disc3} name="唱片角 · 最近在听">
          <div className="flex flex-wrap gap-1.5">
            {data.songs.map((s, i) => (
              <span key={i} className="px-2 py-1 rounded-lg bg-white/50 dark:bg-black/25 border border-cream-dark/15 dark:border-white/10 text-[10.5px] v4-sub">
                ♪ {s.title}{s.artist ? ` · ${s.artist}` : ''}
              </span>
            ))}
          </div>
        </Furniture>
      )}
      {!!data.dreams.length && (
        <Furniture icon={Moon} name="床头 · 昨夜的梦">
          {data.dreams.map((d, i) => (
            <div key={i} className="text-[11.5px] v4-sub leading-relaxed italic line-clamp-3">
              {d.imagery ? <span className="not-italic v4-faint text-[9.5px]">「{d.imagery}」 </span> : null}{d.content}
            </div>
          ))}
        </Furniture>
      )}
      {!!data.poems.length && (
        <Furniture icon={Feather} name="墙上 · 贴着的诗">
          {data.poems.map((p, i) => (
            <div key={i} className="text-[11.5px] v4-sub leading-relaxed whitespace-pre-wrap line-clamp-4 font-serif">{p.content}</div>
          ))}
        </Furniture>
      )}
      {!!data.explores.length && (
        <Furniture icon={Send} name="窗边 · 出门捡回来的">
          {data.explores.map((e, i) => (
            <div key={i} className="text-[11px] v4-sub leading-relaxed line-clamp-2">
              · {e.content} <span className="v4-faint text-[9px]">{dayAgo(e.created_at)}</span>
            </div>
          ))}
        </Furniture>
      )}
    </>
  );
}

export function RoomPage() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [aiId, setAiId] = useState(currentAiId);
  const [pick, setPick] = useState(false);
  const [entered, setEntered] = useState(false);
  const [knocking, setKnocking] = useState(false);
  const [data, setData] = useState<RoomData | null>(null);
  const [view, setView] = useState<RoomView>(readView);
  const [spot, setSpot] = useState<RoomSpotId | null>(null);
  const [cabinetBusy, setCabinetBusy] = useState(false);
  const [cabinetNote, setCabinetNote] = useState('');
  const aiIdRef = useRef(aiId);
  aiIdRef.current = aiId;
  const knockSeq = useRef(0);
  const role = roles.find((r) => r.id === aiId);
  const profile = useArcade((s) => s.profile);
  const focus = useArcade((s) => s.focus);
  const toggleCabinet = useArcade((s) => s.toggleCabinet);
  const setCabinet = useArcade((s) => s.setCabinet);

  useEffect(() => {
    // 六四二〇批：房间聚合了日记、梦境等私密痕迹。换角色时立即关门，并让旧角色的慢请求失效。
    knockSeq.current += 1;
    setEntered(false); setData(null); setSpot(null); setKnocking(false);
  }, [aiId]);
  useEffect(() => { if (entered && aiId) focus(aiId); }, [entered, aiId, focus]);

  const knock = async () => {
    const roleId = aiId;
    const seq = ++knockSeq.current;
    setKnocking(true);
    try {
      const d = await fetchRoom(roleId);
      if (seq !== knockSeq.current || aiIdRef.current !== roleId) return;
      // 敲门的仪式感：至少停一拍再开门
      setTimeout(() => {
        if (seq !== knockSeq.current || aiIdRef.current !== roleId) return;
        setData(d);
        setEntered(true);
        setKnocking(false);
        // 五六〇〇批：抽奖屋指路过来时，进门后再打开收藏柜。不跳过敲门，也不改掉用户记住的像素/列表偏好。
        try {
          if (sessionStorage.getItem('pgy-room-open-spot') === 'cabinet') {
            sessionStorage.removeItem('pgy-room-open-spot');
            setView('pixel');
            setSpot('cabinet');
          }
        } catch { /* 读不到就当普通进门 */ }
      }, 700);
    } catch {
      if (seq === knockSeq.current && aiIdRef.current === roleId) setKnocking(false);
    }
  };

  const setViewPersist = (v: RoomView) => { setView(v); writeView(v); };
  // 五六五〇批：空柜回抽奖屋。带着这个房间的角色，游戏页用同一把钥匙开门。
  const goGachaShop = () => {
    try { sessionStorage.setItem('pgy-open-gacha-shop', aiId); } catch { /* 隐私模式写不进就只跳游戏页 */ }
    const st = useAppStore.getState();
    st.setPageRoleView('games', aiId);
    st.setPage('games');
  };

  const letRoleArrangeCabinet = async () => {
    if (!role || !prizes.length || cabinetBusy) return;
    const conn = resolveRoleConn(role);
    if (!conn) { setCabinetNote(`${role.name || 'TA'}还没有可用聊天通道。`); return; }
    setCabinetBusy(true); setCabinetNote('');
    try {
      const choice = await chooseCabinetByRole({ conn, roleName: role.name || 'TA', persona: buildBackgroundIdentityPrompt(role, 1800), prizes, currentIds: profile?.cabinetIds });
      setCabinet(aiId, choice.ids);
      setCabinetNote(choice.ids.length ? `${role.name || 'TA'}摆了${choice.ids.length}件：${choice.note || '就这样放着。'}` : `${role.name || 'TA'}决定先让展示架空着。${choice.note ? ` ${choice.note}` : ''}`);
    } catch (e: any) { setCabinetNote(String(e?.message || '这次没有布置成功')); }
    finally { setCabinetBusy(false); }
  };

  // 房间的光线跟着真实时间走：清晨/白天/黄昏/夜里，各一层不同的罩色（深浅主题之上再叠）
  const light = useMemo(() => {
    const h = bjHour(); // 二九三〇批：房间光线按北京钟

    if (h >= 5 && h < 9) return { cls: 'from-amber-100/25', label: '清晨的光斜斜地照进来', night: roomIsNight(h) };
    if (h >= 9 && h < 17) return { cls: 'from-sky-100/20', label: '白天，窗帘半开', night: false };
    if (h >= 17 && h < 20) return { cls: 'from-orange-200/25', label: '黄昏，屋里泛着暖色', night: roomIsNight(h) };
    return { cls: 'from-indigo-300/15', label: '夜里，只留了一盏小灯', night: true };
  }, [entered]);

  const empty = data && !data.diaries.length && !data.songs.length && !data.dreams.length && !data.poems.length && !data.explores.length && !data.books.length;
  const prizes = profile?.gachaPrizes || [];
  const shown = displayedPrizes(prizes, profile?.cabinetIds);
  const spotMeta = spot === 'window' ? { title: '窗边 · 出门捡回来的' }
    : spot === 'desk' ? { title: '书桌 · 摊开的日记' }
    : spot === 'bed' ? { title: '床头 · 昨夜的梦' }
    : spot === 'wall' ? { title: '墙上 · 贴着的诗' }
    : spot === 'cabinet' ? { title: '收藏柜 · 抽奖藏品' }
    : null;

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden px-5 pt-3 pb-5 space-y-4 geo-pattern">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头，选角色钮原样收进右上控件区 */}
      <EditorialHeader
        kicker="TA's Room"
        title="TA的房间"
        subtitle="TA自己攒下的生活痕迹，敲门再进"
        controls={
          <button onClick={() => setPick(true)} className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] text-brown-light/55 active:scale-95">
            <RoleAvatar name={role?.name || ''} color={role?.color} avatar={role?.avatar} size={18} />
            {role?.name || '选角色'}
          </button>
        }
      />
      <RolePickerModal open={pick} onClose={() => setPick(false)} title="去谁的房间" options={roles.map((r) => ({ id: r.id, name: r.name }))} value={aiId} onSelect={setAiId} />

      {!entered ? (
        /* 门口：敲门才进——这是TA的空间，进门有仪式感 */
        <div className="flex flex-col items-center justify-center pt-[16vh] gap-4">
          <div className={`w-36 h-52 rounded-t-[2.5rem] rounded-b-lg border-2 border-[#6e6052]/30 dark:border-white/20 bg-gradient-to-b from-white/40 to-white/10 dark:from-white/[0.06] dark:to-transparent flex flex-col items-center justify-center gap-3 transition-transform ${knocking ? 'animate-pulse scale-[0.99]' : ''}`}>
            <RoleAvatar name={role?.name || ''} color={role?.color} avatar={role?.avatar} size={52} />
            <div className="text-[12px] v4-sub font-serif">{role?.name} 的房间</div>
            <div className="w-2 h-2 rounded-full bg-[#bf8568]/60 self-end mr-4" /> {/* 门把手 */}
          </div>
          <button onClick={knock} disabled={knocking} className="px-5 py-2.5 rounded-2xl bg-accent/12 text-accent text-[13px] flex items-center gap-2 active:scale-95 transition disabled:opacity-60">
            <DoorOpen size={15} /> {knocking ? '咚咚咚…' : '敲门拜访'}
          </button>
        </div>
      ) : (
        /* 三四七〇批：space-glass=壁纸态下给房间内容板补车道模糊（自身光线渐变色保留）；无壁纸零变化 */
        <div className={`space-glass space-y-3 rounded-3xl bg-gradient-to-b ${light.cls} to-transparent p-1 animate-fade-in`}>
          {/* 一一四一批：进门后原来只有一行 10.5px 小字直接接家具卡、缺主视觉锚——
              补一个「门厅」时刻：头像+房间名+在线小灯，光线与在场感当副题；文案一字未动，只重新分行 */}
          <div className="flex items-center gap-3 px-2 pt-1.5">
            <RoleAvatar name={role?.name || ''} color={role?.color} avatar={role?.avatar} size={40} />
            <div className="flex-1 min-w-0">
              <div className="font-serif text-[15px] v4-ink leading-tight truncate">{role?.name} 的房间</div>
              <p className="text-[10px] v4-faint mt-0.5">{light.label}。{data?.online ? 'TA 好像刚在线待过。' : '屋里静悄悄的，TA 不在。'}</p>
            </div>
            <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${data?.online ? 'bg-[#88ac90]' : 'bg-brown-light/25'}`} title={data?.online ? '刚在线待过' : 'TA 不在'} />
          </div>
          <div className="flex items-center justify-between gap-2 px-2">
            <p className="text-[10.5px] v4-faint">
              你可以随便看看——这些都是 TA 自己攒下的生活。
            </p>
            <div className="shrink-0 flex text-[10.5px] rounded-full border border-cream-dark/15 dark:border-white/10 overflow-hidden">
              <button type="button" onClick={() => setViewPersist('pixel')} className={`px-2.5 py-1 ${view === 'pixel' ? 'bg-accent/15 text-accent' : 'v4-faint'}`}>像素房</button>
              <button type="button" onClick={() => setViewPersist('list')} className={`px-2.5 py-1 ${view === 'list' ? 'bg-accent/15 text-accent' : 'v4-faint'}`}>列表</button>
            </div>
          </div>

          {view === 'list' && empty && (
            <EmptyState en="Bare Walls" zh="房间还很空。等 TA 漫游过、写过日记、点过歌，这里会慢慢住出样子来" icon={<Waves size={20} strokeWidth={1.4} />} />
          )}

          {view === 'list' && data && <ListFurniture data={data} />}

          {view === 'pixel' && data && (
            <div className="space-y-2 px-1">
              <PixelRoomScene
                night={light.night}
                selected={spot}
                onSelect={(id) => setSpot((cur) => cur === id ? null : id)}
                cabinetPrizes={shown}
              />
              <p className="text-[10px] v4-faint px-1">点窗、书桌、床、收藏柜或墙上的画，看看 TA 放了什么。</p>
              {spot && spotMeta && (
                <Furniture icon={spot === 'window' ? Send : spot === 'desk' ? BookOpen : spot === 'bed' ? Moon : spot === 'wall' ? Feather : Briefcase} name={spotMeta.title}>
                  {spot === 'desk' && <DeskPeek data={data} />}
                  {spot === 'bed' && <BedPeek data={data} />}
                  {spot === 'window' && <WindowPeek data={data} />}
                  {spot === 'wall' && <WallPeek data={data} />}
                  {spot === 'cabinet' && (
                    <CabinetPeek prizes={prizes} shown={shown} onToggle={(id) => toggleCabinet(aiId, id)} onGoShop={goGachaShop}
                      onRoleArrange={() => void letRoleArrangeCabinet()} roleBusy={cabinetBusy} roleNote={cabinetNote} />
                  )}
                </Furniture>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
