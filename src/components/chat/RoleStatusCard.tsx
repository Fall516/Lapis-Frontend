import { useEffect, useRef, useState } from 'react';
import { RefreshCw, ChevronRight, Sparkles, Compass, Moon, Clock, HeartHandshake, X } from 'lucide-react';
import { supabase } from '../../utils/supabase';
import { getCache, setCache } from '../../utils/dataCache';
import { useAppStore } from '../../stores/appStore';
import { useRoamStore } from '../../stores/roamStore';
import { RoleAvatar } from '../RoleAvatar';
import { MOOD_CONFIG, type MoodTag } from '../../types';

// ── 「此刻的TA」状态卡 ─────────────────────────────────────────────
// 点聊天里的角色头像 → 弹这张卡，一眼看到 TA 现在：在线/离线、心情、在忙什么(漫游/空闲)、
// 一句最近的状态，以及此刻最突出的几种情感。所有数据都从现成的表读，缺的就不显示，绝不造假。
// 弹窗风格严格遵循项目：细线边框 + 半透明磨砂玻璃卡(modal-sheet/modal-line)，白天夜晚都好看。

// 情感字段 → 中文标签 + 颜色（与 PersonaPanel 一致，取最突出的几项做"呼吸感"小条）
const EMO_META: Record<string, { label: string; color: string }> = {
  tenderness: { label: '温柔', color: '#e8a0b0' },
  possessiveness: { label: '占有欲', color: '#d4728a' },
  longing: { label: '思念', color: '#b8a4d8' },
  security: { label: '安全感', color: '#8cc8b0' },
  desire: { label: '欲望', color: '#d4728a' },
  jealousy: { label: '嫉妒', color: '#c8a870' },
  anxiety: { label: '焦虑', color: '#f0c8a0' },
  sadness: { label: '难过', color: '#90b8d8' },
  playfulness: { label: '玩心', color: '#90b8d8' },
  stubbornness: { label: '倔强', color: '#c8a870' },
  vulnerability: { label: '脆弱感', color: '#b8a4d8' },
  affinity: { label: '亲密', color: '#e8a0b0' },
  trust: { label: '信任', color: '#8cc8b0' },
  defensiveness: { label: '防御', color: '#c8a870' },
  dependence: { label: '依赖', color: '#b8a4d8' },
  protectiveness: { label: '保护欲', color: '#d4728a' },
};

interface StatusData {
  isOnline: boolean;
  lastChatAt: string | null;
  lastChatNote: string | null;
  personaValues: Record<string, number> | null;
  mood: string | null;      // mood_entries 最近一条的 mood tag
  concernsActive: number;   // 活跃牵挂数
  recentFelt: string | null; // 最近一条感受/探索
}

function relTime(iso: string | null): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  const diff = Date.now() - t;
  if (diff < 0) return '刚刚';
  const m = Math.floor(diff / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(t).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

export function RoleStatusCard({ roleId, onClose, onViewProfile }: {
  roleId: string;
  onClose: () => void;
  onViewProfile: () => void;
}) {
  const roles = useAppStore((s) => s.roles);
  const role = roles.find((r) => r.id === roleId);
  const setPage = useAppStore((s) => s.setPage);
  const setCurrentAiId = useAppStore((s) => s.setCurrentAiId);
  const setPageRoleView = useAppStore((s) => s.setPageRoleView);
  const currentAiId = useAppStore((s) => s.currentAiId);
  // 漫游态：后台漫游列表(多角色)覆盖大多数情况；前端 A 路循环(name订阅)则看当前角色是否正在漫游。
  const activeSessions = useRoamStore((s) => s.activeSessions);
  const roamActive = useRoamStore((s) => s.roamActive);
  const roamBackend = useRoamStore((s) => s.roamBackend);
  const refreshActiveSessions = useRoamStore((s) => s.refreshActiveSessions);
  const isRoaming = activeSessions.some((x) => x.aiId === roleId)
    || (roamActive && !roamBackend && roleId === currentAiId);

  const cacheKey = `role-status-${roleId}`;
  const cached = useRef(getCache<StatusData>(cacheKey));
  const [data, setData] = useState<StatusData | null>(cached.current ?? null);
  const [loading, setLoading] = useState(!cached.current);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    try {
      const [stateRes, moodRes, concernRes, memRes] = await Promise.all([
        supabase.from('companion_state').select('is_online, last_chat_at, last_chat_note, persona_values').eq('ai_id', roleId).maybeSingle(),
        supabase.from('mood_entries').select('mood, date').eq('ai_id', roleId).order('date', { ascending: false }).limit(1),
        supabase.from('concerns').select('id', { count: 'exact', head: true }).eq('ai_id', roleId).eq('status', 'active'),
        supabase.from('companion_memory').select('content, category, created_at').eq('ai_id', roleId).eq('archived', false).in('category', ['companion_felt', 'companion_explore']).order('created_at', { ascending: false }).limit(1),
      ]);
      const st: any = stateRes.data || {};
      const next: StatusData = {
        isOnline: !!st.is_online,
        lastChatAt: st.last_chat_at ?? null,
        lastChatNote: st.last_chat_note ?? null,
        personaValues: (st.persona_values && typeof st.persona_values === 'object') ? st.persona_values : null,
        mood: (moodRes.data?.[0] as any)?.mood ?? null,
        concernsActive: concernRes.count ?? 0,
        recentFelt: (memRes.data?.[0] as any)?.content ?? null,
      };
      setData(next);
      setCache(cacheKey, next);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshActiveSessions();
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleId]);

  const doRefresh = async () => { setRefreshing(true); await load(); refreshActiveSessions(); setRefreshing(false); };

  const gotoRolePage = (pageKey: string, page: string) => {
    onClose();
    setCurrentAiId(roleId);
    setPageRoleView(pageKey, roleId);
    setPage(page);
  };
  const gotoPersona = () => gotoRolePage('persona', 'persona');
  const gotoMood = () => gotoRolePage('mood', 'mood');
  const gotoConcerns = () => gotoRolePage('concerns', 'concerns');

  const name = role?.name || 'TA';
  const online = data?.isOnline ?? false;
  const moodCfg = data?.mood ? MOOD_CONFIG[data.mood as MoodTag] : undefined;
  // 最突出的 3 种情感（有 persona_values 才显示）
  const topEmotions = data?.personaValues
    ? Object.entries(data.personaValues)
        .filter(([k, v]) => EMO_META[k] && typeof v === 'number')
        .sort((a, b) => (b[1] as number) - (a[1] as number))
        .slice(0, 3)
        .map(([k, v]) => ({ key: k, val: v as number, ...EMO_META[k] }))
    : [];
  // 一句"最近的状态"：优先在线时的暖意 / 上次聊天留言 / 最近一条感受
  const oneLiner = online
    ? '你在呢，心里是暖的'
    : (data?.lastChatNote?.trim() || data?.recentFelt?.trim() || (isRoaming ? '在外面逛着，随手想起你' : '在等你'));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center animate-fade-in pgy-overlay" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="role-status-card relative mx-8 w-full max-w-xs modal-sheet chat-context-sheet backdrop-blur-xl rounded-3xl border modal-line shadow-2xl overflow-hidden animate-fade-in"
      >
        {/* 顶部柔光：用角色色做一层极淡的氛围渐变，卡片有"人味"不是死白 */}
        <div
          className="absolute inset-x-0 top-0 h-24 pointer-events-none opacity-50"
          style={{ background: `radial-gradient(120% 100% at 50% 0%, ${role?.color || '#bf8568'}22 0%, transparent 70%)` }}
        />

        <button onClick={onClose} className="absolute top-2 right-2 z-10 min-w-9 min-h-9 inline-flex items-center justify-center rounded-full text-brown-light/70 hover:text-brown hover:bg-black/5 transition-colors" aria-label="关闭角色状态">
          <X size={18} />
        </button>
        <button onClick={doRefresh} className="absolute top-3 left-3 z-10 p-1.5 rounded-full text-brown-light/30 hover:text-accent transition-colors" title="刷新此刻状态">
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
        </button>

        {/* Hero：头像 + 在线脉冲小圆点 */}
        <div className="relative z-[1] flex flex-col items-center pt-7 px-5">
          <div className="relative">
            <RoleAvatar name={name} color={role?.color} avatar={role?.avatar} size={72} className="ring-2 ring-white/60 dark:ring-white/10 shadow-lg" />
            <span
              className={`absolute bottom-1 right-1 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#1a1714] ${online ? 'bg-sage animate-pulse-dot' : 'bg-warm-gray/40'}`}
              title={online ? '在线' : '离线'}
            />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="text-[17px] font-serif font-light text-brown tracking-wide">{name}</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px]">
            <span className={`w-[5px] h-[5px] rounded-full ${online ? 'bg-sage animate-pulse-dot' : 'bg-warm-gray/40'}`} />
            <span className={online ? 'text-sage/90' : 'text-brown-light/45'}>{online ? '在线' : '离线 · 在等你'}</span>
            {data?.lastChatAt && (
              <span className="text-brown-light/35 flex items-center gap-0.5"><Clock size={9} /> {relTime(data.lastChatAt)}聊过</span>
            )}
          </div>
        </div>

        {/* 状态胶囊行：心情 / 在忙什么 / 牵挂 */}
        <div className="relative z-[1] flex flex-wrap justify-center gap-1.5 px-5 mt-4">
          {moodCfg && (
            <button
              onClick={gotoMood}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border active:scale-[0.97] transition-transform"
              style={{ backgroundColor: `${moodCfg.color}22`, borderColor: `${moodCfg.color}55`, color: moodCfg.color }}
              title={`查看${name}的心情日历`}
            >
              <span>{moodCfg.emoji}</span>{moodCfg.label}
            </button>
          )}
          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border ${isRoaming ? 'bg-sage/12 border-sage/35 text-sage/90' : 'bg-brown-light/8 border-brown-light/15 text-brown-light/55'}`}>
            {isRoaming ? <><Compass size={11} className="animate-pulse" /> 漫游中</> : <><Moon size={11} /> 空闲</>}
          </span>
          {!!data?.concernsActive && (
            <button
              onClick={gotoConcerns}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-rose-warm/10 border border-rose-warm/25 text-rose-warm/85 active:scale-[0.97] transition-transform"
              title={`查看${name}的牵挂`}
            >
              <HeartHandshake size={11} /> {data.concernsActive} 件牵挂
            </button>
          )}
        </div>

        {/* 一句此刻的状态（衬线斜体，最有活人感的一行） */}
        <div className="relative z-[1] px-6 mt-4">
          <p className="text-center font-serif italic text-[13px] leading-relaxed text-brown/75 dark:text-[#d8cfc2]/80">
            {loading && !data ? '读取此刻的状态…' : `“${oneLiner}”`}
          </p>
        </div>

        {/* 此刻最突出的情感（细条 + 呼吸渐变） */}
        {topEmotions.length > 0 && (
          <div className="relative z-[1] px-6 mt-5 space-y-2.5">
            <div className="flex items-center gap-2 text-[9px] tracking-[0.22em] text-brown-light/40 uppercase font-mono">
              <Sparkles size={9} className="text-lavender/70" /> 此刻最浓的
            </div>
            {topEmotions.map((e) => (
              <button
                key={e.key}
                onClick={gotoPersona}
                className="flex items-center gap-2.5 w-full rounded-lg -mx-1 px-1 py-0.5 text-left active:scale-[0.99] hover:bg-black/[0.025] dark:hover:bg-white/[0.04] transition-all"
                title={`在情绪面板查看${name}的${e.label}`}
              >
                <span className="text-[11px] text-brown-light/70 w-12 shrink-0">{e.label}</span>
                <div className="flex-1 h-1.5 rounded-full bg-cream-dark/25 dark:bg-white/8 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-700 ease-out" style={{ width: `${Math.round(e.val * 100)}%`, backgroundColor: e.color }} />
                </div>
                <span className="text-[9px] font-mono text-brown-light/35 w-7 text-right">{Math.round(e.val * 100)}%</span>
              </button>
            ))}
          </div>
        )}

        {/* 底部入口：查看完整资料(走原头像点击目标) + 情绪面板 */}
        <div className="relative z-[1] flex gap-2 p-5 mt-4">
          <button
            onClick={gotoPersona}
            className="flex-1 py-2.5 rounded-xl bg-cream-dark/35 dark:bg-white/8 text-brown text-[12.5px] font-medium active:scale-[0.98] transition-transform"
          >
            情绪面板
          </button>
          <button
            onClick={() => { onClose(); onViewProfile(); }}
            className="flex-1 py-2.5 rounded-xl bg-accent/90 text-white text-[12.5px] font-medium flex items-center justify-center gap-1 active:scale-[0.98] transition-transform shadow-sm"
          >
            查看资料 <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
