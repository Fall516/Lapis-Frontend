import { useState, useEffect, useMemo } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import {
  Sparkles, ChevronDown, RefreshCw, Brain, MessageCircle, Music,
  MessageCircleQuestion, BookOpen, Moon, Smile, HeartHandshake, Feather, ArrowDown,
} from 'lucide-react';
import { SubPageHeader } from '../components/SubPageHeader';
import { RolePickerModal } from '../components/RolePickerModal';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore } from '../stores/appStore';
import { getCache, setCache } from '../utils/dataCache';
import { resolveSystemAiConn } from '../utils/summaryGen';
import { buildAnnualReport, generateAnnualBlessing, type AnnualData } from '../utils/annualReport';
import { StarlightConstellation, FallMark } from '../components/StarlightConstellation';

const fmt = (n: number) => n.toLocaleString('en-US');
const dateCn = (iso?: string | null) => {
  if (!iso) return '';
  const d = bjShift(Date.parse(iso));
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
};

// 一屏一个焦点的"大数字故事卡"：柔和居中、display 细体大字、克制留白。
function StatScene({ icon: Icon, en, n, unit, caption }: {
  icon: any; en: string; n: number; unit: string; caption?: string;
}) {
  return (
    <section className="snap-start min-h-[62vh] flex flex-col items-center justify-center px-8 text-center relative">
      <div className="w-14 h-14 rounded-full flex items-center justify-center bg-accent/10 dark:bg-white/[0.06] mb-6">
        <Icon size={22} className="v4-gold" strokeWidth={1.5} />
      </div>
      <div className="text-[10px] v4-faint tracking-[0.4em] pl-[0.4em] uppercase font-display mb-3">{en}</div>
      <div className="flex items-baseline gap-2">
        <span className="font-display v4-ink leading-none" style={{ fontSize: 'clamp(3.6rem, 20vw, 6rem)', fontWeight: 300, fontVariantNumeric: 'tabular-nums' }}>{fmt(n)}</span>
        <span className="font-serif italic text-[15px] v4-sub">{unit}</span>
      </div>
      {caption && <p className="font-serif text-[13px] v4-sub leading-loose mt-6 max-w-[16rem]">{caption}</p>}
    </section>
  );
}

// 次要小账目：一格一项，收在同一屏里（有值的才显示）。
function MiniTile({ icon: Icon, n, label }: { icon: any; n: number; label: string }) {
  return (
    <div className="glass-v4 rounded-2xl py-5 flex flex-col items-center justify-center gap-1.5">
      <Icon size={16} className="v4-gold mb-0.5" strokeWidth={1.6} />
      <span className="font-display text-[26px] v4-ink leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(n)}</span>
      <span className="font-serif italic text-[10px] v4-faint tracking-[0.06em]">{label}</span>
    </div>
  );
}

export function AnnualReport() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [aiId, setAiId] = useState(currentAiId);
  const [showPick, setShowPick] = useState(false);
  const cacheKey = `annual-report-cumulative-v2-${aiId}`;
  const [data, setData] = useState<AnnualData | null>(() => getCache<AnnualData>(cacheKey));
  const [loading, setLoading] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [genErr, setGenErr] = useState('');

  const role = roles.find((r) => r.id === aiId);
  const roleName = role?.name || 'TA';
  const hasChannel = useMemo(() => !!resolveSystemAiConn(), []);

  const load = async () => {
    setLoading(true);
    const next = await buildAnnualReport(aiId);
    // 已生成过的寄语保留
    const prev = getCache<AnnualData>(cacheKey);
    if (prev?.blessing && !next.blessing) next.blessing = prev.blessing;
    setData(next);
    setCache(cacheKey, next);
    setLoading(false);
  };

  // 切角色：有缓存读缓存，没有才聚合一次（手动刷新纪律，零/极少请求）。
  useEffect(() => {
    const c = getCache<AnnualData>(cacheKey);
    if (c) setData(c);
    else { setData(null); load(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiId]);

  const genBlessing = async () => {
    if (genBusy || !data) return;
    setGenBusy(true); setGenErr('');
    const r = await generateAnnualBlessing(data);
    if (r.ok && r.text) {
      const next = { ...data, blessing: r.text };
      setData(next); setCache(cacheKey, next);
    } else setGenErr(r.msg || '生成失败');
    setGenBusy(false);
  };

  const heroes = data ? ([
    { icon: Brain, en: 'MEMORIES', n: data.memories, unit: '条记忆', caption: '一起记住的点点滴滴，都还在' },
    { icon: MessageCircle, en: 'MESSAGES', n: data.chatCount, unit: '条对话', caption: data.activeDays > 0 ? `在 ${data.activeDays} 天里，我们说了这么多话` : undefined },
    { icon: Music, en: 'SONGS', n: data.songs, unit: '首歌', caption: data.topSong ? `最常和你分享《${data.topSong.title}》` : '为彼此点过的歌' },
    { icon: MessageCircleQuestion, en: 'Q & A', n: data.qa, unit: '个问答', caption: '一问一答之间，越来越懂彼此' },
  ].filter((h) => h.n > 0)) : [];

  const minis = data ? ([
    { icon: BookOpen, n: data.diaries, label: '日记' },
    { icon: Moon, n: data.dreams, label: '梦境' },
    { icon: Sparkles, n: data.mumbles, label: '碎碎念' },
    { icon: BookOpen, n: data.readings, label: '共读' },
    { icon: HeartHandshake, n: data.concerns, label: '牵挂' },
  ].filter((m) => m.n > 0)) : [];

  // 本页查询口径是相伴以来累计；统计行星不带原记录 ID，因此明确保持 aggregateOnly。
  const annualConstellation = data ? ([
    { id: 'memories', label: '记忆', value: data.memories, color: '#c8a870', aggregateOnly: true },
    { id: 'messages', label: '对话', value: data.chatCount, color: '#8faec8', aggregateOnly: true },
    { id: 'diaries', label: '日记', value: data.diaries, color: '#c98a5a', aggregateOnly: true },
    { id: 'mumbles', label: '碎碎念', value: data.mumbles, color: '#b8a4d8', aggregateOnly: true },
    { id: 'dreams', label: '梦境', value: data.dreams, color: '#8fb4c8', aggregateOnly: true },
    { id: 'moods', label: '心情', value: data.moods, color: '#d081a2', aggregateOnly: true },
    { id: 'concerns', label: '牵挂', value: data.concerns, color: '#d494a8', aggregateOnly: true },
    { id: 'readings', label: '共读', value: data.readings, color: '#8cc8b0', aggregateOnly: true },
    { id: 'qa', label: '问答', value: data.qa, color: '#d8b878', aggregateOnly: true },
    { id: 'songs', label: '点歌', value: data.songs, color: '#9a7bc0', aggregateOnly: true },
  ].filter((item) => item.value > 0)) : [];

  return (
    <div className="h-full flex flex-col v4-page-bg relative">
      {/* 顶部：SubPageHeader + 角色选择药丸（一次看一个人的年度报告） */}
      <div className="px-5 pt-3 pb-2 relative z-10">
        <SubPageHeader
          title="累计报告"
          icon={<Sparkles size={20} className="v4-gold" />}
          roleSelect={
            <button
              onClick={() => setShowPick(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full glass-v4 text-[12px] v4-sub"
              title="看别的角色的累计报告"
            >
              <RoleAvatar name={role?.name} color={role?.color} avatar={role?.avatar} size={18} />
              <span className="max-w-[5rem] truncate">{roleName}</span>
              <ChevronDown size={13} className="v4-faint" />
            </button>
          }
          right={
            <button onClick={load} className="p-2 rounded-xl v4-faint hover:text-accent transition-all" title="重新统计">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          }
        />
      </div>
      <RolePickerModal
        open={showPick} onClose={() => setShowPick(false)} title="看谁的累计报告"
        options={roles.map((r) => ({ id: r.id, name: r.name, color: r.color, avatar: r.avatar }))}
        value={aiId} onSelect={(id) => setAiId(id)}
      />

      {/* 竖向滚动的一屏屏故事卡 */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden snap-y snap-proximity">
        {loading && !data && (
          <div className="min-h-[70vh] flex items-center justify-center text-[13px] v4-faint">正在翻开相伴以来的记录…</div>
        )}

        {data && (
          <div className="pb-16">
            {/* ══ 封面：角色名 + 相伴 N 天 ══ */}
            <section className="snap-start min-h-[calc(100vh-4rem)] flex flex-col items-center justify-center px-8 text-center relative">
              <div className="absolute inset-x-0 top-0 h-2/3 pointer-events-none bg-gradient-to-b from-accent/[0.07] via-accent/[0.02] to-transparent" />
              <div className="relative z-[1] flex flex-col items-center">
                <div className="text-[10px] v4-faint tracking-[0.45em] pl-[0.45em] uppercase font-display mb-5">Together Since</div>
                <RoleAvatar name={role?.name} color={role?.color} avatar={role?.avatar} size={64} />
                <h1 className="hero-title font-display tracking-[0.04em] leading-tight mt-6" style={{ fontSize: 'clamp(1.9rem, 8vw, 2.6rem)' }}>
                  {roleName}与你的
                </h1>
                <p className="font-serif italic text-[14px] v4-sub mt-1.5">这段相伴的时间</p>

                <div className="mt-10 flex flex-col items-center">
                  <span className="text-[10px] v4-faint tracking-[0.3em] pl-[0.3em] uppercase font-display mb-2">Days Together</span>
                  <div className="flex items-baseline gap-2">
                    <span className="font-display v4-gold leading-none" style={{ fontSize: 'clamp(3.4rem, 18vw, 5.4rem)', fontWeight: 300, fontVariantNumeric: 'tabular-nums' }}>{fmt(data.daysTogether)}</span>
                    <span className="font-serif italic text-[15px] v4-sub">天</span>
                  </div>
                  {data.sinceDate && (
                    <span className="font-display text-[10px] v4-faint tracking-[0.16em] mt-3">SINCE {dateCn(data.sinceDate)}</span>
                  )}
                </div>
                <ArrowDown size={16} className="v4-faint mt-12 animate-bounce opacity-60" />
              </div>
            </section>

            <section className="snap-start min-h-[58vh] flex flex-col justify-center px-5">
              <div className="text-center mb-4">
                <div className="text-[10px] v4-faint tracking-[0.4em] pl-[0.4em] uppercase font-display">Memory constellation</div>
                <h2 className="font-serif text-[17px] v4-ink tracking-[0.06em] mt-2">相伴以来的记忆星系</h2>
              </div>
              <StarlightConstellation
                items={annualConstellation}
                center={data.memories}
                centerSub="条记忆"
                ariaLabel={`${roleName}相伴以来累计记忆Fall星图`}
                caption="每颗行星是一项相伴以来的累计统计，不冒充单条原记忆。"
                contextDetails={[data.mostMemorable?.content, data.firstMemory?.content, data.blessing].filter((text): text is string => Boolean(text))}
              />
            </section>

            {/* ══ 大数字故事卡（有值的才成屏） ══ */}
            {heroes.map((h) => (
              <StatScene key={h.en} icon={h.icon} en={h.en} n={h.n} unit={h.unit} caption={h.caption} />
            ))}

            {/* ══ 小账本：其余板块收在一屏 ══ */}
            {minis.length > 0 && (
              <section className="snap-start min-h-[52vh] flex flex-col justify-center px-6">
                <div className="text-center mb-6">
                  <div className="text-[10px] v4-faint tracking-[0.4em] pl-[0.4em] uppercase font-display">Little Ledger</div>
                  <h2 className="font-serif text-[17px] v4-ink tracking-[0.06em] mt-2">还有这些一起做过的事</h2>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {minis.map((m, i) => <MiniTile key={i} icon={m.icon} n={m.n} label={m.label} />)}
                </div>
              </section>
            )}

            {/* ══ 心情：最多的心情 ══ */}
            {data.topMood && (
              <section className="snap-start min-h-[54vh] flex flex-col items-center justify-center px-8 text-center relative">
                <div className="w-14 h-14 rounded-full flex items-center justify-center bg-accent/10 dark:bg-white/[0.06] mb-6">
                  <Smile size={22} className="v4-gold" strokeWidth={1.5} />
                </div>
                <div className="text-[10px] v4-faint tracking-[0.4em] pl-[0.4em] uppercase font-display mb-4">Mood</div>
                <h2 className="hero-title font-display leading-tight" style={{ fontSize: 'clamp(2rem, 11vw, 3.2rem)' }}>{data.topMood.mood}</h2>
                <p className="font-serif text-[13px] v4-sub leading-loose mt-5 max-w-[16rem]">
                  这段时间，最常出现的心情
                  {data.moods > 0 ? `（记下了 ${data.moods} 次）` : ''}
                </p>
              </section>
            )}

            {/* ══ 最难忘的一条记忆 ══ */}
            {data.mostMemorable && data.mostMemorable.content && (
              <section className="snap-start min-h-[56vh] flex flex-col justify-center px-8">
                <div className="text-center mb-6">
                  <div className="inline-flex items-center gap-2 text-[10px] v4-faint tracking-[0.4em] pl-[0.4em] uppercase font-display">
                    <FallMark className="w-4 h-4 v4-gold" color="currentColor" /> Most Memorable
                  </div>
                </div>
                <div className="glass-v4 rounded-3xl p-6 relative">
                  <span className="absolute -top-3 left-6 font-serif text-[42px] v4-faint opacity-50 leading-none select-none">“</span>
                  <p className="font-serif text-[15px] v4-ink leading-[2] whitespace-pre-wrap">{data.mostMemorable.content}</p>
                  <div className="flex items-center gap-2 mt-4">
                    <span className="inline-flex gap-[2px]">
                      {Array.from({ length: Math.min(5, data.mostMemorable.importance) }).map((_, j) => <FallMark key={j} className="w-4 h-4 v4-gold" color="currentColor" />)}
                    </span>
                    <span className="text-[10px] v4-faint font-display">{dateCn(data.mostMemorable.created_at)}</span>
                  </div>
                </div>
              </section>
            )}

            {/* ══ 第一天：最早一条记忆 ══ */}
            {data.firstMemory && data.firstMemory.content && (
              <section className="snap-start min-h-[50vh] flex flex-col justify-center px-8">
                <div className="text-center mb-5">
                  <div className="text-[10px] v4-faint tracking-[0.4em] pl-[0.4em] uppercase font-display">The First Day</div>
                  <h2 className="font-serif italic text-[14px] v4-sub mt-2">一切开始的地方 · {dateCn(data.firstMemory.created_at)}</h2>
                </div>
                <p className="font-serif text-[14px] v4-sub leading-[2] text-center px-2 whitespace-pre-wrap line-clamp-6">{data.firstMemory.content}</p>
              </section>
            )}

            {/* ══ 结尾寄语（可选，配了系统AI通道才显示按钮） ══ */}
            <section className="snap-start min-h-[60vh] flex flex-col items-center justify-center px-8 text-center relative">
              <div className="absolute inset-x-0 bottom-0 h-2/3 pointer-events-none bg-gradient-to-t from-accent/[0.07] via-accent/[0.02] to-transparent" />
              <div className="relative z-[1] flex flex-col items-center w-full">
                <Feather size={20} className="v4-gold mb-5" strokeWidth={1.5} />
                {data.blessing ? (
                  <>
                    <div className="text-[10px] v4-faint tracking-[0.4em] pl-[0.4em] uppercase font-display mb-5">{roleName} 的话</div>
                    <p className="font-serif text-[15px] v4-ink leading-[2.1] max-w-[18rem] whitespace-pre-wrap">{data.blessing}</p>
                  </>
                ) : hasChannel ? (
                  <>
                    <p className="font-serif text-[14px] v4-sub leading-loose max-w-[16rem] mb-6">这一路走到这里，想听{roleName}亲口说一句吗？</p>
                    <button
                      onClick={genBlessing} disabled={genBusy}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[12px] tracking-[0.12em] hover:bg-accent/10 active:scale-95 transition-all disabled:opacity-40"
                    >
                      <Feather size={12} className={genBusy ? 'animate-pulse' : ''} />
                      {genBusy ? '正在写…' : `让 ${roleName} 写一段相伴寄语`}
                    </button>
                    {genErr && <div className="text-[11px] text-rose-warm/80 mt-3">{genErr}</div>}
                  </>
                ) : (
                  <p className="font-serif italic text-[13px] v4-sub leading-loose max-w-[16rem]">往后的日子，还很长。</p>
                )}
                <div className="flex items-center gap-3 mt-12 opacity-60">
                  <span className="w-8 h-px bg-current v4-faint" />
                  <Sparkles size={12} className="v4-gold" />
                  <span className="w-8 h-px bg-current v4-faint" />
                </div>
                <p className="font-display text-[9px] v4-faint tracking-[0.3em] pl-[0.3em] mt-4 uppercase">Lapis · Together</p>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
