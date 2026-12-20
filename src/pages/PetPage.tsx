// ── 宠物小屋 v2（2026-07-11 第四十九批·按用户"不能是空壳子"的要求整个升级）──
// 宠物=一个真正的存在：
//  · 它是一个特殊"角色"（id 'pet:home'，isPet 标记）→ 聊天/记忆检索/蒸馏/缓存四层**全部走角色同一套管线**，
//    通道也在角色页配（订阅/API 都行），不另造半套。
//  · 出门探险=真的玩游戏：系统AI当主持人现编 3 幕冒险，它自己的通道做选择——选什么得什么（后端 pet.ts playAdventure）。
//  · 互动：喂食(三种食物)/摸摸/玩耍/洗澡/戳一戳/哄睡；12 个动作状态，聊天时它按自己说的话切换表情（PetSprite.classifyPetMood）。
// 数据：pet_state ai_id='__home__'；日记/纪念品/冒险故事在 companion_memory ai_id='pet:home'；行程在服务器 data/pet-trip.json。零DDL。
import { useState, useEffect, useRef, useCallback } from 'react';
import { bjHour, bjDayKey } from '../utils/bjTime.ts';
import { Expl } from '../components/Expl';
import { Heart, Cookie, Sparkles, Footprints, Camera, X, Loader2, MessageCircle, Droplets, Hand, Moon, Swords, ChevronDown, ChevronUp, Settings2, RotateCcw, MapPinned, Wand2 } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { SectionLabel } from '../components/SectionLabel';
import { supabase } from '../utils/supabase';
import { useAppStore } from '../stores/appStore';
import { resolveRoamConn } from '../stores/roamStore';
import { idbSet, idbGet } from '../utils/idbStore';
import { PetSprite, ANIM_DEF, ANIM_EMOJI, DEFAULT_PET_SHEETS, SPRITE_IDB_KEY, usePetSheets, usePetMood, primePetSheetsCache, type PetAnim } from '../components/PetSprite';
import { checkImageService, genImage } from '../utils/imageGen';
import { readImageScaled } from '../utils/image';
import { invalidateRolePromptCache } from '../stores/chatStore';
import { uploadAvatarPublic } from '../utils/avatarHost';
import { memInsert } from '../utils/memoryService';
import { PET_AI_ID, resolvePetGmConnection, setPetAutoEnabled } from '../utils/petConnections';

const HOME_ROW = '__home__';
export { PET_AI_ID } from '../utils/petConnections';

interface PetRow { name: string; type: string; level: number; exp: number; mood: number; hunger: number; updated_at?: string }
interface PetNeeds { cleanliness: number; energy: number; affinity: number; safety: number; updatedAt: number; lastVisit: number }
interface MapNode { id: string; name: string; emoji: string; x: number; y: number; done: boolean }
interface PetMap { id: string; title: string; image: string; nodes: MapNode[] }
interface PetLife { courage: number; curiosity: number; clingy: number; playful: number; neat: number; stories: string[] }
interface PetGrowthSnapshot { level: number; exp: number; total: number }
interface TripInfo { returnAt: number; place: string; outSince: number; self: boolean }
interface MemRow { id?: number; category: string; content: string; created_at: string }

// 宠物注册成特殊角色：聊天/记忆/缓存全套管线自动继承。persona 只写环境事实（它是谁、住哪、经历什么），不指挥性格。
// 表情协议行=显示位置/格式说明（符合"心理活动入口只做格式说明"原则），驱动桌宠动画、不影响它怎么表达。
const EXPR_PROTOCOL_LINE = `\n\n每次回话的末尾，用一个小标记标出你此刻的样子，格式如 [表情:开心]（可选：开心/难过/生气/害羞/好奇/困了/撒娇/饿了/玩耍/跳舞/惊讶/点头/摇头/发呆/打哈欠/伸懒腰/挥手/收到礼物/洗澡/走路/兴奋/害怕/困惑/安心/紧张/得意/孤单/期待/吃醋/嫌弃/无聊）。这个标记不会显示给对方，只用来让你的小身体做出对应的动作。`;
function ensurePetRole(petName: string): void {
  const app = useAppStore.getState();
  const persona = `你是「${petName}」，住在这个家里的小家伙（幽灵形态）。你会被喂食、摸摸、一起玩，也常自己出门探险——出门时会有一场小冒险，回来带日记和战利品（这些都真实发生过，在你的记忆里）。跟你说话的是这个家的主人。${EXPR_PROTOCOL_LINE}`;
  const exist = app.roles.find((r) => r.id === PET_AI_ID);
  if (!exist) {
    useAppStore.setState((s) => ({ roles: [...s.roles, { id: PET_AI_ID, name: petName, transportMode: 'B' as const, isPet: true, persona, color: '#9E9BA8' }] }));
    invalidateRolePromptCache(PET_AI_ID);
  } else {
    if (exist.name !== petName) app.updateRole(PET_AI_ID, { name: petName });
    // 老宠物角色补表情协议（只追加不覆盖用户自己改过的人设）。
    // ⚠️必须让提示词缓存失效——rolePromptCache 有 1 小时 TTL，不失效的话协议行要一小时后才真进它的系统提示
    // （2026-07-11 用户实测"叫它做动作没反应"的原因之一）。
    if (exist.persona && !/\[表情[:：]/.test(exist.persona)) {
      app.updateRole(PET_AI_ID, { persona: exist.persona + EXPR_PROTOCOL_LINE });
      invalidateRolePromptCache(PET_AI_ID, { preserveStableLayer: true });
    } else if (exist.persona && !exist.persona.includes('兴奋/害怕/困惑')) {
      // 老版协议只有早期动作：原位升级协议，保留用户写的其他人设内容。
      const upgraded = exist.persona.replace(/\n\n每次回话的末尾，用一个小标记标出你此刻的样子[\s\S]*?这个标记不会显示给对方，只用来让你的小身体做出对应的动作。/, EXPR_PROTOCOL_LINE.trimStart());
      if (upgraded !== exist.persona) { app.updateRole(PET_AI_ID, { persona: upgraded }); invalidateRolePromptCache(PET_AI_ID, { preserveStableLayer: true }); }
    }
  }
}

const FOODS = [
  { id: 'cookie', e: '🍪', n: '小饼干', hunger: 18, mood: 3 },
  { id: 'apple', e: '🍎', n: '苹果', hunger: 12, mood: 6 },
  { id: 'pudding', e: '🍮', n: '布丁', hunger: 25, mood: 8 },
];
const POKE_LINES = ['它抖了抖，瞪了你一眼又忍不住笑了', '它"啾"地弹了一下', '它假装生气，鼓起了脸', '它顺势往你手心里蹭了蹭', '它咯咯笑着飘远又飘回来'];
const DEFAULT_NEEDS: PetNeeds = { cleanliness: 82, energy: 78, affinity: 20, safety: 72, updatedAt: Date.now(), lastVisit: Date.now() };
const DEFAULT_LIFE: PetLife = { courage: 20, curiosity: 28, clingy: 18, playful: 24, neat: 20, stories: [] };
const MAP_SPOTS = [
  ['月光池', '🌙'], ['云朵车站', '☁️'], ['星屑花园', '✦'], ['萤火森林', '🌲'], ['蓝莓集市', '🫐'],
  ['旧钟塔', '🕰️'], ['玻璃海岸', '🐚'], ['风铃小径', '🎐'], ['雾汽湖', '🫧'], ['睡莲码头', '🪷'],
  ['糖果坡', '🍬'], ['雨声书店', '📘'], ['漂浮岛', '🏝️'], ['小鹿邮局', '📮'], ['星光温室', '🪴'],
] as const;
const MAP_POS = [[14,72],[26,34],[43,60],[59,25],[74,51],[86,19]];

function fmtCountdown(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}小时${m % 60}分` : `${m}分钟`;
}

export function PetPage() {
  const [pet, setPet] = useState<PetRow | null>(null);
  const [trip, setTrip] = useState<TripInfo | null>(null);
  const [autoOn, setAutoOn] = useState(false);
  const [trips, setTrips] = useState<MemRow[]>([]);
  const [souvenirs, setSouvenirs] = useState<MemRow[]>([]);
  const [adventures, setAdventures] = useState<MemRow[]>([]);
  const [openAdv, setOpenAdv] = useState<number | null>(null);
  const [anim, setAnim] = useState<PetAnim>('idle');
  const [tucked, setTucked] = useState(false); // 哄睡中
  const [showLook, setShowLook] = useState(false);
  const [showFood, setShowFood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [pokeLine, setPokeLine] = useState('');
  const [needs, setNeeds] = useState<PetNeeds>(DEFAULT_NEEDS);
  const [needsReady, setNeedsReady] = useState(false);
  const [petMap, setPetMap] = useState<PetMap | null>(null);
  const [mapBusy, setMapBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [life, setLife] = useState<PetLife>(DEFAULT_LIFE);
  const [recalling, setRecalling] = useState(false);
  const [now, setNow] = useState(Date.now());
  const animTimer = useRef<number | null>(null);
  const pokeStreak = useRef(0);
  const pokeResetTimer = useRef<number | null>(null);
  const greeted = useRef(false);
  const skipNextAutoConnectionSync = useRef(false);
  const previousTrip = useRef<TripInfo | null>(null);
  const sheetsFromIdb = usePetSheets();
  // 首帧直接使用项目内置贴图，避免 IDB/网络尚未返回时舞台只剩空白。
  // usePetSheets 后续仍会把用户自定义动作合并进来。
  const [sheets, setSheets] = useState<Record<string, string>>(() => ({ ...DEFAULT_PET_SHEETS } as Record<string, string>));
  useEffect(() => { setSheets(sheetsFromIdb); }, [sheetsFromIdb]);
  const chatMood = usePetMood(); // 聊天里它最近的情绪（关键词分类广播过来的）
  const companionAll = useAppStore((s) => s.petCompanionAll);
  // 收藏室（2026-07-11 用户新需求）：战利品可点开看详情，配了生图服务能"画下来"（点了才画省钱），图存 IndexedDB
  const [svImgs, setSvImgs] = useState<Record<string, string>>({});
  const [svOpen, setSvOpen] = useState<MemRow | null>(null);
  const [svGenBusy, setSvGenBusy] = useState(false);
  const [svGenErr, setSvGenErr] = useState('');
  // 小屋背景（2026-07-11 用户点名"叫小屋总得有个屋"）：只垫在小屋主舞台后面；聊天迷你宠保持透明不带背景
  const [houseBg, setHouseBg] = useState('');
  const houseBgRef = useRef<HTMLInputElement>(null);
  const barkKey = useAppStore((s) => s.barkKey);
  const roles = useAppStore((s) => s.roles);
  const petRole = roles.find((r) => r.id === PET_AI_ID);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadAnimRef = useRef<PetAnim>('idle');

  const load = useCallback(async () => {
    const savedGrowth = await idbGet<PetGrowthSnapshot>('pet-growth-v1');
    const { data } = await supabase.from('pet_state').select('*').eq('ai_id', HOME_ROW).maybeSingle();
    let row: PetRow | null = data as PetRow | null;
    if (!row) {
      const { data: legacy } = await supabase.from('pet_state').select('*').eq('ai_id', 'companion').maybeSingle();
      const base = legacy
        ? { name: legacy.name || '小幽灵', type: legacy.type || 'ghost', level: legacy.level || 1, exp: legacy.exp || 0, mood: legacy.mood ?? 80, hunger: legacy.hunger ?? 60 }
        : { name: '小幽灵', type: 'ghost', level: 1, exp: 0, mood: 80, hunger: 60 };
      if (savedGrowth && savedGrowth.total > ((base.level - 1) * 100 + base.exp)) { base.level = savedGrowth.level; base.exp = savedGrowth.exp; }
      await supabase.from('pet_state').insert({ ai_id: HOME_ROW, ...base, updated_at: new Date().toISOString() });
      row = base as PetRow;
    }
    const remoteTotal = (Math.max(1, row.level || 1) - 1) * 100 + Math.max(0, row.exp || 0);
    if (savedGrowth && savedGrowth.total > remoteTotal) {
      row = { ...row, level: savedGrowth.level, exp: savedGrowth.exp };
      // 云端出现旧快照时立即修回最高成长值；失败也不影响本地显示。
      void supabase.from('pet_state').update({ level: row.level, exp: row.exp }).eq('ai_id', HOME_ROW);
    } else {
      void idbSet('pet-growth-v1', { level: Math.max(1, row.level || 1), exp: Math.max(0, row.exp || 0), total: remoteTotal });
    }
    setPet(row);
    ensurePetRole(row.name || '小幽灵'); // 注册/同步宠物角色（聊天与记忆走角色管线的关键）
    try {
      const r = await fetch('/api/pet/status');
      const j = await r.json();
      setTrip(j.trip || null);
      setAutoOn(!!j.autoEnabled);
    } catch { /* 服务器暂时够不着不拦本地互动 */ }
    const { data: mems } = await supabase.from('companion_memory')
      .select('id, category, content, created_at')
      .eq('ai_id', PET_AI_ID).in('category', ['pet_trip', 'pet_souvenir', 'pet_adventure'])
      .order('created_at', { ascending: false }).limit(80);
    const all = (mems || []) as MemRow[];
    setTrips(all.filter((m) => m.category === 'pet_trip').slice(0, 20));
    setSouvenirs(all.filter((m) => m.category === 'pet_souvenir').slice(0, 30));
    setAdventures(all.filter((m) => m.category === 'pet_adventure').slice(0, 10));
  }, []);

  useEffect(() => {
    void load();
    void idbGet<Record<string, string>>('pet-souvenir-imgs').then((m) => { if (m) setSvImgs(m); });
    void idbGet<string>('pet-house-bg').then((b) => { if (b) setHouseBg(b); });
    void idbGet<PetMap>('pet-adventure-map-v1').then((m) => { if (m) setPetMap(m); });
    void idbGet<PetLife>('pet-life-v1').then((v) => { if (v) setLife(v); });
    void idbGet<PetNeeds>('pet-needs-v1').then((saved) => {
      const base = saved || DEFAULT_NEEDS;
      const elapsedH = Math.max(0, (Date.now() - base.updatedAt) / 3600000);
      const hour = bjHour(); // 二九三〇批：宠物作息按北京钟
      const sleepingHours = hour >= 23 || hour < 7;
      setNeeds({
        ...base,
        cleanliness: Math.max(0, base.cleanliness - elapsedH * 0.7),
        energy: Math.max(0, Math.min(100, base.energy + elapsedH * (sleepingHours ? 7 : -1.8))),
        safety: Math.max(0, base.safety - elapsedH * 0.35),
      });
      setNeedsReady(true);
    });
    const t = setInterval(() => { setNow(Date.now()); }, 30000);
    const poll = setInterval(() => { void load(); }, 45000);
    return () => { clearInterval(t); clearInterval(poll); if (animTimer.current) clearTimeout(animTimer.current); if (pokeResetTimer.current) clearTimeout(pokeResetTimer.current); };
  }, [load]);

  const saveNeeds = async (patch: Partial<PetNeeds>) => {
    const next = { ...needs, ...patch, updatedAt: Date.now(), lastVisit: Date.now() };
    setNeeds(next);
    await idbSet('pet-needs-v1', next);
  };
  const growLife = async (patch: Partial<Omit<PetLife, 'stories'>>, story?: string) => {
    const next: PetLife = { ...life, ...patch, stories: story ? [story, ...life.stories].slice(0, 30) : life.stories };
    setLife(next); await idbSet('pet-life-v1', next);
  };
  const generateMap = async () => {
    if (mapBusy) return;
    setMapBusy(true); setNote('正在让 AI 画一张新的探险地图…');
    const shuffled = [...MAP_SPOTS].sort(() => Math.random() - 0.5).slice(0, 6);
    const nodes: MapNode[] = shuffled.map((s, i) => ({ id: `${Date.now()}-${i}`, name: s[0], emoji: s[1], x: MAP_POS[i][0], y: MAP_POS[i][1], done: false }));
    let image = '';
    if (checkImageService().ok) {
      try {
        const r = await genImage(`可爱治愈的蓝白像素游戏探险地图，俯视角，柔软云朵与弯曲小路连接六个区域：${nodes.map(n => n.name).join('、')}。淡蓝、薰衣草紫、奶白配色，星光和小鬼火点缀，适合作为手机游戏地图背景。不要人物，不要文字，不要标签，不要UI按钮，画面清晰。`);
        if (r.ok && r.url) image = r.url;
      } catch { /* 用渐变地图保底 */ }
    }
    const next: PetMap = { id: String(Date.now()), title: `第 ${Math.max(1, Math.floor(Date.now() / 86400000) % 99)} 张 · 星雾地图`, image, nodes };
    setPetMap(next); await idbSet('pet-adventure-map-v1', next); setMapBusy(false); setNote(image ? '新地图画好啦，选一个发光节点出发吧' : '地图节点准备好了；配好生图服务后可生成完整地图背景');
  };

  useEffect(() => {
    if (previousTrip.current && !trip) {
      const active = localStorage.getItem('pet-active-map-node');
      if (active && petMap) {
        const next = { ...petMap, nodes: petMap.nodes.map((n) => n.id === active ? { ...n, done: true } : n) };
        setPetMap(next); void idbSet('pet-adventure-map-v1', next); localStorage.removeItem('pet-active-map-node');
        void growLife({ courage: Math.min(100, life.courage + 3), curiosity: Math.min(100, life.curiosity + 2) }, `完成了${previousTrip.current.place}的探险，带着自己的故事回到了家。`);
      }
    }
    previousTrip.current = trip;
  // 只响应行程从有到无。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip]);

  // 把某件收藏"画下来"：解析物名/来处 → 生图服务 → 存 IDB（按记忆行 id 存，重画覆盖）
  const drawSouvenir = async (s: MemRow) => {
    if (!s.id || svGenBusy) return;
    if (!checkImageService().ok) { setSvGenErr('先到 设置→生图服务 配好通道和模型'); return; }
    setSvGenBusy(true); setSvGenErr('');
    const parts = s.content.split('｜');
    const name = (parts[0] || '').replace(/^\S+\s*/, '') || '一件小收藏';
    const from = (parts[2] || '').trim();
    try {
      const r = await genImage(`一张温暖治愈的收藏品特写插画：${name}${from ? `，${from}` : ''}。摆在木质收藏架上，柔和的光线，细节精致，画面中不要出现任何文字。`);
      if (!r.ok || !r.url) throw new Error(r.msg || '生成失败');
      const next = { ...svImgs, [String(s.id)]: r.url };
      setSvImgs(next);
      await idbSet('pet-souvenir-imgs', next);
    } catch (e: any) { setSvGenErr(`没画成：${e?.message || e}`); }
    setSvGenBusy(false);
  };

  const hoursSince = pet?.updated_at ? (now - new Date(pet.updated_at).getTime()) / 3600000 : 0;
  const effMood = pet ? Math.max(0, Math.round(pet.mood - hoursSince * 1.2)) : 0;
  const effHunger = pet ? Math.max(0, Math.round(pet.hunger - hoursSince * 2)) : 0;

  const hourNow = bjHour(now); // 二九三〇批：北京钟
  const baseAnim: PetAnim = trip ? 'walk'
    : tucked || ((hourNow >= 23 || hourNow < 7) && anim === 'idle') ? 'sleep'
    : effHunger < 25 ? 'hungry'
    : needs.energy < 18 ? 'yawn'
    : needs.safety < 22 ? 'nervous'
    : effMood < 22 ? 'lonely'
    : needs.cleanliness < 18 ? 'disgusted'
    : chatMood !== 'idle' ? chatMood // 聊天时它自己选的状态（关键词分类），回小屋还挂着那个表情
    : 'idle';
  const showAnim = anim === 'idle' ? baseAnim : anim;

  const playOnce = (a: PetAnim) => {
    setAnim(a);
    if (animTimer.current) clearTimeout(animTimer.current);
    const def = ANIM_DEF[a];
    animTimer.current = window.setTimeout(() => setAnim('idle'), Math.max(800, (def.frames / def.fps) * 1000 + 200));
  };

  // 久别重逢：第一次进入小屋会根据离开时长主动迎接，随后自然回到当前状态。
  useEffect(() => {
    if (!needsReady || greeted.current) return;
    greeted.current = true;
    const awayH = Math.max(0, (Date.now() - needs.lastVisit) / 3600000);
    if (awayH >= 24) { setPokeLine('你终于回来啦……它愣了一下，立刻扑了过来'); playOnce('lonely'); setTimeout(() => playOnce('excited'), 1800); }
    else if (awayH >= 6) { setPokeLine('它一眼认出了你，飘过来用力挥手'); playOnce('wave'); }
    else if (awayH >= 1) { setPokeLine('它从角落探出脑袋，开心地迎了上来'); playOnce('happy'); }
    void saveNeeds({ safety: Math.min(100, needs.safety + 5) });
    if (awayH >= 1) setTimeout(() => setPokeLine(''), 5000);
  // 首次恢复本地状态时执行一次，避免数值变化重复迎接。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsReady]);

  // 没有操作时也会有低频小动作，避免桌宠像一张静止贴纸。
  useEffect(() => {
    if (trip || tucked || busy) return;
    const ambient: PetAnim[] = effHunger < 35 ? ['hungry', 'anticipation', 'sad']
      : needs.energy < 35 ? ['yawn', 'stretch', 'daydream']
      : effMood < 35 ? ['lonely', 'bored', 'sad']
      : needs.safety < 40 ? ['nervous', 'scared', 'curious']
      : needs.cleanliness < 35 ? ['disgusted', 'shake', 'upset']
      : effMood > 78 ? ['excited', 'proud', 'dance', 'chase', 'happy']
      : ['curious', 'daydream', 'wave', 'play', 'relieved', 'anticipation', 'nod'];
    const t = window.setInterval(() => {
      if (anim !== 'idle' || document.visibilityState !== 'visible') return;
      playOnce(ambient[Math.floor(Math.random() * ambient.length)]);
    }, 18000 + Math.floor(Math.random() * 9000));
    return () => window.clearInterval(t);
  }, [trip, tucked, busy, anim, effHunger, effMood, needs.energy, needs.safety, needs.cleanliness]);

  const writeStats = async (patch: Partial<PetRow>, expGain: number) => {
    if (!pet) return;
    const updates: any = { ...patch, updated_at: new Date().toISOString() };
    let exp = pet.exp + expGain; let level = pet.level;
    if (exp >= 100) { exp -= 100; level += 1; playOnce('levelup'); } // 升级播"星光爆发"（贴图没传时兜底🌟）
    updates.exp = exp; updates.level = level;
    await supabase.from('pet_state').update(updates).eq('ai_id', HOME_ROW);
    setPet({ ...pet, ...updates });
    const total = (Math.max(1, level) - 1) * 100 + Math.max(0, exp);
    const old = await idbGet<PetGrowthSnapshot>('pet-growth-v1');
    if (!old || total >= old.total) await idbSet('pet-growth-v1', { level, exp, total });
  };

  // 二七九批·B5收尾(274批遗留)：照顾互动落进它的记忆(pet:home)——以前喂/摸/玩/洗只改数值和本地成长档案，
  // 它聊天时根本"不知道你今天照顾过它"(记忆一套的断链)。零LLM；source_id=动作+当天幂等，一天每类最多一条不刷屏。
  const careMemory = (act: string, detail: string) => {
    const day = bjDayKey();
    void memInsert(PET_AI_ID, [{
      ai_id: PET_AI_ID, category: 'fact', content: `[照顾] ${detail}`,
      importance: 3, archived: false, source_id: `pet:care:${act}:${day}`,
    }]).catch(() => { /* 记忆写失败不影响互动 */ });
  };
  const feed = async (food: typeof FOODS[number]) => {
    if (!pet || busy || trip) return;
    setBusy(true); setShowFood(false);
    playOnce('eat');
    await writeStats({ hunger: Math.min(100, effHunger + food.hunger), mood: Math.min(100, effMood + food.mood) }, 5);
    await saveNeeds({ affinity: Math.min(100, needs.affinity + 1), safety: Math.min(100, needs.safety + 2) });
    await growLife({ clingy: Math.min(100, life.clingy + 1) }, `记住了主人给它吃${food.n}时的味道。`);
    careMemory('feed', `主人今天喂了它${food.n}，它吃得很满足`);
    setBusy(false);
  };
  const pat = async () => { if (!pet || busy || trip) return; setBusy(true); playOnce(needs.safety < 35 ? 'relieved' : needs.affinity > 60 ? 'love' : 'happy'); await writeStats({ mood: Math.min(100, effMood + 15), hunger: effHunger }, 3); await saveNeeds({ affinity: Math.min(100, needs.affinity + 3), safety: Math.min(100, needs.safety + 8) }); await growLife({ clingy: Math.min(100, life.clingy + 2) }); careMemory('pat', '主人今天揉了揉它、拍了拍它'); setBusy(false); };
  const playAct = async () => { if (!pet || busy || trip) return; setBusy(true); playOnce(needs.energy < 22 ? 'shake' : needs.energy > 70 ? 'chase' : 'play'); setPokeLine(needs.energy < 22 ? '它困得摇摇晃晃，今天想早点休息' : '它追着鬼火绕了你好几圈'); await writeStats({ mood: Math.min(100, effMood + (needs.energy < 22 ? 2 : 12)), hunger: Math.max(0, effHunger - 5) }, 8); await saveNeeds({ energy: Math.max(0, needs.energy - 12), affinity: Math.min(100, needs.affinity + 2) }); await growLife({ playful: Math.min(100, life.playful + 2), courage: Math.min(100, life.courage + 1) }); careMemory('play', '主人今天陪它玩了一会儿'); setBusy(false); setTimeout(() => setPokeLine(''), 3500); };
  const bath = async () => { if (!pet || busy || trip) return; setBusy(true); playOnce('bath'); setPokeLine('洗得亮晶晶，泡泡糊了一脸'); await writeStats({ mood: Math.min(100, effMood + 8), hunger: effHunger }, 4); await saveNeeds({ cleanliness: 100, safety: Math.min(100, needs.safety + 3) }); await growLife({ neat: Math.min(100, life.neat + 2) }); careMemory('bath', '主人今天给它洗了个澡，洗得亮晶晶'); setBusy(false); setTimeout(() => { setPokeLine('它抖了抖身上的水珠，舒服地松了口气'); playOnce('relieved'); }, 1800); setTimeout(() => setPokeLine(''), 5000); };
  const poke = () => {
    if (trip) return;
    pokeStreak.current += 1;
    if (pokeResetTimer.current) clearTimeout(pokeResetTimer.current);
    pokeResetTimer.current = window.setTimeout(() => { pokeStreak.current = 0; }, 4500);
    const n = pokeStreak.current;
    const reaction: PetAnim = n >= 6 ? 'disgusted' : n >= 4 ? 'upset' : n >= 2 ? 'confused' : Math.random() < 0.35 ? 'surprised' : 'happy';
    playOnce(reaction);
    setPokeLine(n >= 6 ? '它抱着自己飘远了一点：不许再戳啦！' : n >= 4 ? '它鼓起脸，鬼火都跟着抖了起来' : n >= 2 ? '它歪着脑袋：你到底在按什么呀？' : POKE_LINES[Math.floor(Math.random() * POKE_LINES.length)]);
    void saveNeeds({ safety: Math.max(0, needs.safety - (n >= 4 ? 4 : 1)), affinity: Math.max(0, needs.affinity - (n >= 6 ? 1 : 0)) });
    setTimeout(() => setPokeLine(''), 3500);
  };
  const tuck = async () => {
    if (trip) return;
    if (tucked) { setTucked(false); playOnce('yawn'); setTimeout(() => playOnce('stretch'), 1300); await writeStats({ mood: Math.min(100, effMood + 5), hunger: effHunger }, 2); await saveNeeds({ energy: Math.min(100, needs.energy + 18), safety: Math.min(100, needs.safety + 3) }); }
    else { setTucked(true); setAnim('idle'); setPokeLine('它慢慢闭上眼睛，鬼火也安静了下来'); await saveNeeds({ safety: Math.min(100, needs.safety + 5) }); setTimeout(() => setPokeLine(''), 4000); }
  };

  const goChat = () => {
    if (!petRole) return;
    useAppStore.getState().setCurrentAiId(PET_AI_ID); // 走正规切换（会同步数据缓存命名空间）
    useAppStore.setState({ currentPage: 'chat' });
  };

  const petConn = resolveRoamConn(PET_AI_ID); // 它的角色通道（订阅/API 都认，和聊天同一条）
  const gmConn = resolvePetGmConnection();    // 系统AI=探险游戏主持人
  const petIconUrl = [petRole?.avatarUrl, petRole?.avatar].find((v) => typeof v === 'string' && /^https?:\/\//.test(v)) || '';

  // 角色页换线后浏览器配置已经变了，但服务器过去仍握着开启自主出门那一刻的旧连接。
  // 小屋重新可见时按连接指纹同步一次；只刷新既有配置，不启动行程、不调用模型。
  const autoConnectionFingerprint = [
    autoOn ? '1' : '0', petConn?.baseUrl || '', petConn?.apiKey || '', petConn?.model || '',
    gmConn?.baseUrl || '', gmConn?.apiKey || '', gmConn?.model || '',
    petRole?.name || '', barkKey || '', petIconUrl,
  ].join('\u0000');
  useEffect(() => {
    if (!autoOn) return;
    // 用户刚在本页开启时，那次POST已经携带完整当前连接；不要紧接着再重复写一遍。
    if (skipNextAutoConnectionSync.current) {
      skipNextAutoConnectionSync.current = false;
      return;
    }
    let disposed = false;
    void setPetAutoEnabled(true).then((result) => {
      if (disposed) return;
      setAutoOn(result.enabled);
      if (!result.enabled && result.reason) setNote(result.reason);
    }).catch(() => { /* 保持画面，下一次进小屋或用户操作时再同步 */ });
    return () => { disposed = true; };
  // 指纹已经完整覆盖需要同步的值；对象本身每次解析都会新建，不能直接放依赖导致重复POST。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoConnectionFingerprint]);

  // 老用户可能在聊天页上传过头像但还没有公网副本：进入小屋时自动补传一次。
  useEffect(() => {
    if (!petRole?.avatar?.startsWith('data:image/') || petRole.avatarUrl) return;
    void uploadAvatarPublic(PET_AI_ID, petRole.avatar).then((url) => { if (url) useAppStore.getState().updateRole(PET_AI_ID, { avatarUrl: url }); });
  }, [petRole?.avatar, petRole?.avatarUrl]);

  const startTrip = async (kind: 'short' | 'half' | 'long', node?: MapNode) => {
    if (busy || trip) return;
    setBusy(true); setNote('');
    const durationH = kind === 'short' ? 1 + Math.random() : kind === 'half' ? 3 + Math.random() * 2 : 6 + Math.random() * 2;
    try {
      const body = { durationH, place: node?.name, petName: pet?.name || '小幽灵', barkKey, conn: petConn, gmConn, iconUrl: petIconUrl };
      const r = await fetch('/api/pet/trip/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (j.ok) { setTrip({ returnAt: j.returnAt, place: j.place, outSince: Date.now(), self: false }); if (node) localStorage.setItem('pet-active-map-node', node.id); setMapOpen(false); playOnce('leave'); void growLife({ curiosity: Math.min(100, life.curiosity + 1) }, `鼓起勇气从地图出发，前往${j.place}。`); setNote(`出发去${j.place}了～${petConn && gmConn ? '这趟会有一场冒险等着它' : ''}`); }
      else setNote(j.error || '没出成门');
    } catch { setNote('服务器够不着，稍后再试'); }
    setBusy(false);
  };

  const recall = async () => {
    if (!trip || recalling) return;
    setRecalling(true); setNote('正在沿着鬼火留下的光，把它接回家…');
    try {
      const r = await fetch('/api/pet/trip/recall', { method: 'POST' }); const j = await r.json();
      if (!j.ok) throw new Error(j.error || '召回失败');
      setTrip(null); playOnce('return'); setPokeLine(`它从${j.place || trip.place}赶回来了，还紧紧抱着这次的纪念品`); setNote('已经平安回家，本次短途经历也已正常结算'); void load();
    } catch (e: any) { setNote(e?.message || '暂时联系不上它，再试一次'); }
    setRecalling(false);
  };

  const toggleAuto = async () => {
    const next = !autoOn;
    if (next && !petConn) {
      setNote('先给小幽灵配好一条可用通道，再开启自主出门');
      return;
    }
    setAutoOn(next);
    try {
      const result = await setPetAutoEnabled(next);
      skipNextAutoConnectionSync.current = result.enabled;
      setAutoOn(result.enabled);
      setNote(result.enabled ? '自主出门已开启：每天最多一次，出发和回家会各发一条通知' : '自主出门已关闭；以后只在你手动点出发时旅行');
    } catch { setAutoOn(!next); setNote('自主出门设置没有保存成功，稍后再试'); }
  };

  const handleSheetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const next = { ...sheets, [uploadAnimRef.current]: String(reader.result) };
      setSheets(next);
      primePetSheetsCache(next); // 同步刷新模块缓存，别的页面（聊天迷你宠）立刻用新形象且不闪
      await idbSet(SPRITE_IDB_KEY, next);
    };
    reader.readAsDataURL(file);
  };

  const rarityColor = (c: string) => c.includes('epic') ? 'text-gold' : c.includes('rare') ? 'text-lavender' : 'text-brown-light/60';
  const isNight = hourNow >= 20 || hourNow < 7;
  const weatherKinds = ['晴朗', '多云', '小雨', '星雾'] as const;
  const weather = weatherKinds[Math.abs(bjDayKey(now).split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % weatherKinds.length];
  const personality = ([['勇敢', life.courage], ['好奇', life.curiosity], ['黏人', life.clingy], ['贪玩', life.playful], ['爱干净', life.neat]] as Array<[string, number]>).sort((a,b) => b[1] - a[1])[0][0];
  const growthStage = (pet?.level || 1) >= 15 ? '星辉期' : (pet?.level || 1) >= 8 ? '萤光期' : (pet?.level || 1) >= 3 ? '灵动期' : '幼灵期';
  const statusLine = trip ? `去${trip.place}探险了，${fmtCountdown(trip.returnAt - now)}后回家`
    : tucked || showAnim === 'sleep' ? '嘘……它睡得正香，呼吸轻轻的'
    : effHunger < 25 ? '肚子瘪瘪的，正在偷偷看零食'
    : needs.energy < 22 ? '眼皮快撑不住了，想休息一下'
    : needs.cleanliness < 22 ? '身上灰扑扑的，很想洗个泡泡澡'
    : needs.safety < 25 ? '有一点不安，想让你陪在旁边'
    : effMood < 25 ? '今天有一点孤单，想和你待一会儿'
    : needs.affinity > 75 ? '一看到你就开心地飘了过来'
    : '在小屋里追着鬼火慢慢晃悠';

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4 pb-24">
      {/* 九九〇批：老式平头（text-lg + mono小标）换全站统一编辑感页头，通道/外观钮原样收进右上控件区 */}
      {/* 一一四〇批：刊头补金焦点（等级）与成长期副题——原来右上只有两粒小 pill，刊头偏空 */}
      <EditorialHeader
        kicker="Pet House"
        title="宠物小屋"
        subtitle={`${personality}的小幽灵 · ${growthStage}`}
        focusValue={pet?.level || 1}
        focusLabel="level"
        controls={<>
          <button onClick={() => { useAppStore.getState().setRolesEditTarget?.(PET_AI_ID); useAppStore.setState({ currentPage: 'roles' } as any); }} className="flex items-center gap-1 px-2 py-1 rounded-full text-[10px] text-brown-light/50 bg-cream-dark/15 dark:bg-white/10 active:scale-95 transition-all" title="给它配通道/改人设（角色页）">
            <Settings2 size={10} /> 通道
          </button>
          <button onClick={() => setShowLook(true)} className="flex items-center gap-1 px-2 py-1 rounded-full text-[10px] text-brown-light/50 bg-cream-dark/15 dark:bg-white/10 active:scale-95 transition-all">
            <Camera size={10} /> 外观
          </button>
        </>}
      />

      {/* 主舞台：宠物和环境是视觉中心，状态改为舞台内气泡。 */}
      <div className="page-card text-center py-5 min-h-[330px] relative overflow-hidden" style={{ borderRadius: '2rem 1rem 2rem 1rem' }}>
        <img src={houseBg || '/pet-house-blue-base.png'} alt="" className="absolute inset-0 w-full h-full object-cover" aria-hidden="true" />
        <div className={`absolute inset-0 ${isNight ? 'bg-[#181b52]/35' : 'bg-sky/5'} transition-colors duration-1000`} aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#eef5ff]/80 via-transparent to-transparent dark:from-[#15162f]/70" aria-hidden="true" />
        {isNight && <><span className="absolute top-5 right-7 text-xl opacity-70">☾</span><span className="absolute top-12 left-8 text-[9px] opacity-70 animate-pulse">✦</span><span className="absolute top-24 right-12 text-[7px] opacity-60 animate-pulse">✧</span></>}
        {weather === '小雨' && <div className="absolute inset-0 opacity-35 pointer-events-none" style={{ backgroundImage: 'repeating-linear-gradient(105deg,transparent 0 18px,rgba(180,220,255,.8) 19px,transparent 21px)', animation: 'petRain 1.2s linear infinite' }} />}
        {weather === '多云' && <div className="absolute -top-4 -left-8 text-6xl opacity-25 animate-float">☁️</div>}
        {weather === '星雾' && <div className="absolute inset-0 bg-lavender/10 backdrop-blur-[1px]" />}
        <div className="relative flex flex-col items-center">
        <div className="min-h-[38px] max-w-[88%] px-3.5 py-2 mb-1 rounded-2xl rounded-bl-sm bg-white/60 dark:bg-[#202025]/65 backdrop-blur-sm border border-white/35 dark:border-accent/10 text-[10.5px] leading-relaxed text-brown-light/70 shadow-sm">
          {pokeLine || statusLine}
        </div>
        <button onClick={poke} className="inline-flex justify-center active:scale-95 transition-transform relative" title="戳一戳" style={{ filter: `drop-shadow(0 0 ${(pet?.level || 1) >= 8 ? 10 : 4}px rgba(170,220,255,.7))` }}>
          {(pet?.level || 1) >= 15 && <span className="absolute left-1/2 -translate-x-1/2 top-3 text-gold animate-pulse">✦</span>}
          <PetSprite anim={showAnim} sheets={sheets} size={184} />
        </button>
        <div className="text-base font-medium text-brown">{pet?.name || '…'}</div>
        <div className="text-[10px] text-brown-light/45 mt-0.5">
          Lv.{pet?.level || 1} · {growthStage} · {personality}的小幽灵
        </div>
        </div>
        <div className="absolute left-3 bottom-3 text-[9px] text-white/85 bg-[#6073a8]/45 backdrop-blur px-2 py-1 rounded-full">{isNight ? '夜晚' : '白天'} · {weather}</div>
        <style>{`@keyframes petRain{from{background-position:0 0}to{background-position:-25px 55px}}`}</style>
      </div>

      {/* 一一四〇批：「和它说话」是本页主动作，从灰卡升为实心主按钮；随行开关降为幽灵钮 */}
      <div className="flex gap-2">
        <button onClick={goChat} className="flex-1 py-2.5 rounded-xl flex justify-center items-center gap-1.5 text-[11.5px] bg-brown text-cream tracking-[0.04em] active:scale-[0.98] transition"><MessageCircle size={12}/>和它说话</button>
        <button onClick={() => useAppStore.getState().togglePetCompanionAll()} className="flex-1 py-2.5 rounded-xl text-[10px] border border-cream-dark/30 dark:border-accent/12 bg-white/40 dark:bg-white/[0.05] text-brown-light/55 active:scale-[0.98] transition">{companionAll ? '聊天随行中 ✓' : '开启聊天随行'}</button>
      </div>
      {petRole && <div className={`text-[9px] text-center ${petConn ? 'text-brown-light/45' : 'text-rose-warm/75'}`}>
        {petConn ? `当前通道：${petConn.model}（聊天与探险共用）` : '还没配通道，聊天和完整 AI 冒险暂不可用'}
      </div>}

      {/* 六维成长状态：原有云端数值 + 本地无迁移扩展数值。 */}
      {/* 一一四〇批：六粒独立小白卡收进一张编辑卡（去卡叠卡噪音），数字上 display 字阶 */}
      <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-3.5 grid grid-cols-3 gap-x-3 gap-y-3.5">
        {[
          { label: '心情', v: effMood, color: 'bg-rose-warm', icon: '♡' },
          { label: '饱腹', v: effHunger, color: 'bg-peach', icon: '◌' },
          { label: '清洁', v: needs.cleanliness, color: 'bg-sky', icon: '◈' },
          { label: '精力', v: needs.energy, color: 'bg-gold', icon: 'ϟ' },
          { label: '亲密', v: needs.affinity, color: 'bg-lavender', icon: '✦' },
          { label: '安心', v: needs.safety, color: 'bg-mint', icon: '⌂' },
        ].map((s) => (
          <div key={s.label}>
            <div className="flex items-baseline justify-between mb-1.5">
              <span className="text-[10px] text-brown-light/55"><span className="mr-1 opacity-60">{s.icon}</span>{s.label}</span>
              <span className="font-display text-[11px] text-brown-light/45" style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(s.v)}</span>
            </div>
            <div className="h-1.5 bg-cream-dark/30 dark:bg-white/10 rounded-full overflow-hidden">
              <div className={`h-full ${s.color} rounded-full transition-all`} style={{ width: `${s.v}%` }} />
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[
          { icon: Cookie, label: '喂食', on: () => setShowFood(true) },
          { icon: Heart, label: '摸摸', on: pat },
          { icon: Sparkles, label: '玩耍', on: playAct },
          { icon: Droplets, label: '洗澡', on: bath },
          { icon: Hand, label: '戳一戳', on: poke },
          { icon: Moon, label: tucked ? '叫醒' : '哄睡', on: tuck },
        ].map((b) => (
          <button key={b.label} onClick={b.on} disabled={busy || !!trip}
            className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-[11.5px] border border-cream-dark/30 dark:border-accent/15 bg-white/45 dark:bg-white/[0.06] text-brown/75 dark:text-[#f2ead9]/75 active:scale-[0.97] transition-all disabled:opacity-35">
            <b.icon size={13} className="text-accent/70" /> {b.label}
          </button>
        ))}
      </div>
      {showFood && (
        <div className="page-card flex items-center gap-2 py-2.5 animate-fade-in" style={{ borderRadius: '1rem' }}>
          <span className="text-[10px] text-brown-light/40 shrink-0 pl-1">给它吃点：</span>
          {FOODS.map((f) => (
            <button key={f.id} onClick={() => feed(f)} className="flex-1 py-1.5 rounded-xl text-[11px] bg-cream-dark/12 dark:bg-white/10 text-brown active:scale-95 transition-all">
              {f.e} {f.n}
            </button>
          ))}
          <button onClick={() => setShowFood(false)} className="p-2 -m-1 text-brown-light/35 active:scale-95 transition-all shrink-0"><X size={12} /></button>
        </div>
      )}

      {/* 出门探险（=玩一场系统AI主持的冒险游戏） */}
      <div className="page-card space-y-2.5" style={{ borderRadius: '1rem 2rem 1rem 2rem' }}>
        <div className="flex items-center gap-2">
          <Footprints size={14} className="text-accent/60" />
          <span className="font-serif text-[12.5px] text-brown dark:text-[#f2ead9]/90 flex-1">出门探险</span>
          <button onClick={() => setMapOpen(!mapOpen)} className="px-2 py-0.5 rounded-full text-[9px] text-accent-dim bg-accent/10"><MapPinned size={9} className="inline mr-1"/>探险地图</button>
          <button onClick={toggleAuto} className={`px-2 py-0.5 rounded-full text-[9px] transition-all ${autoOn ? 'bg-accent/15 text-accent-dim border border-accent/30' : 'text-brown-light/40 bg-cream-dark/15 dark:bg-white/10'}`}>
            {autoOn ? '自主出门通知：开 ✓' : '自主出门：关'}
          </button>
        </div>
        <Expl text="开启后每天最多自己出门一次，出发和回家会各发一条通知；关闭后只有你手动点出发才会旅行。" />
        {/* 九九一批：通道齐备时的机制说明收进 Expl；缺通道的两句是行动提示，保持可见 */}
        {petConn && gmConn
          ? <Expl summary="出门是怎么玩的" text="这趟出门=真的玩游戏：系统AI给它现编一场3幕冒险，它自己做选择——选什么、得什么战利品，每次都不一样" />
          : (
            <div className="text-[10px] text-brown-light/45 leading-relaxed flex items-center gap-1">
              <Swords size={10} className="shrink-0" />
              {!petConn ? '配好它的通道后，出门会变成一场真冒险（系统AI主持，它自己玩）'
                : '再到 设置→系统AI 指一条通道，出门就会变成一场真冒险（系统AI当游戏主持人）'}
            </div>
          )}
        {trip ? (
          <div className="flex items-center gap-2 text-[11px] text-brown-light/60 leading-relaxed">
            <span className="flex-1">{trip.self ? '留了字条自己出门了——' : ''}正在{trip.place}，{fmtCountdown(trip.returnAt - now)}后回来。</span>
            <button onClick={recall} disabled={recalling} className="shrink-0 px-3 py-1.5 rounded-xl bg-rose-warm/10 text-rose-warm border border-rose-warm/20 disabled:opacity-40">{recalling ? <Loader2 size={11} className="animate-spin"/> : <><RotateCcw size={10} className="inline mr-1"/>召回</>}</button>
          </div>
        ) : (
          <div className="flex gap-2">
            {[{ k: 'short' as const, label: '短途 · 1~2时' }, { k: 'half' as const, label: '半天 · 3~5时' }, { k: 'long' as const, label: '远行 · 6~8时' }].map((o) => (
              <button key={o.k} onClick={() => startTrip(o.k)} disabled={busy}
                className="flex-1 py-2 rounded-xl text-[11px] bg-cream-dark/12 dark:bg-white/10 text-brown border border-cream-dark/20 dark:border-accent/10 active:scale-[0.97] transition-all disabled:opacity-40">
                {busy ? <Loader2 size={12} className="animate-spin mx-auto" /> : o.label}
              </button>
            ))}
          </div>
        )}
        {note && <div className="text-[10px] text-accent-dim">{note}</div>}
      </div>

      {mapOpen && <div className="page-card p-3 space-y-2.5 animate-fade-in">
        <div className="flex items-center gap-2"><MapPinned size={13} className="text-sky"/><span className="text-[11px] text-brown flex-1">{petMap?.title || '还没有探险地图'}</span><button onClick={generateMap} disabled={mapBusy || !!trip} className="px-2.5 py-1 rounded-xl bg-sky/10 text-[9px] text-accent-dim disabled:opacity-35">{mapBusy ? <Loader2 size={10} className="animate-spin"/> : <><Wand2 size={9} className="inline mr-1"/>{petMap ? '换一张' : 'AI生成'}</>}</button></div>
        {petMap ? <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-gradient-to-br from-[#dceeff] via-[#dddfff] to-[#c6e6f4] border border-sky/20">
          {petMap.image && <img src={petMap.image} alt="AI探险地图" className="absolute inset-0 w-full h-full object-cover opacity-90"/>}
          <div className="absolute inset-0 bg-white/10"/>
          {petMap.nodes.map((n, i) => <button key={n.id} onClick={() => !n.done && !trip && startTrip(i < 2 ? 'short' : i < 4 ? 'half' : 'long', n)} disabled={n.done || !!trip} className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center transition-transform active:scale-95 ${n.done ? 'opacity-55' : 'drop-shadow-md'}`} style={{left:`${n.x}%`,top:`${n.y}%`}}><span className={`w-9 h-9 rounded-full border-2 flex items-center justify-center text-lg ${n.done ? 'bg-mint/70 border-white/70' : 'bg-white/85 border-sky/60 animate-pulse-soft'}`}>{n.done ? '✓' : n.emoji}</span><span className="mt-0.5 px-1.5 py-0.5 rounded-full bg-[#4e5d8a]/65 text-white text-[9px] whitespace-nowrap">{n.name}</span></button>)}
        </div> : <button onClick={generateMap} className="w-full py-8 rounded-2xl border border-dashed border-sky/30 text-[10px] text-brown-light/45"><Wand2 size={18} className="mx-auto mb-2 text-sky"/>让 AI 为它画第一张随机地图</button>}
        {petMap && petMap.nodes.every(n => n.done) && <button onClick={generateMap} className="w-full py-2 rounded-xl bg-gold/10 text-gold text-[10px]">这张地图探索完了 · 生成下一张</button>}
        {/* 一一四一批：本页 7~8.5px 的信息/交互标签统一提到 ≥9px（六四三批字号下限），纯字阶零文案改动 */}
        <div className="text-[9.5px] text-brown-light/35">点击发光节点出发；走过的节点会留下完成标记。地图背景由你的生图通道生成。</div>
      </div>}

      <div className="page-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-2"><Sparkles size={12} className="text-lavender"/><span className="font-serif text-[12.5px] text-brown dark:text-[#f2ead9]/90">它正在长成自己的样子</span><span className="ml-auto text-[9px] text-lavender">{personality} · {growthStage}</span></div>
        <div className="grid grid-cols-5 gap-1 text-center">{[['勇敢',life.courage],['好奇',life.curiosity],['黏人',life.clingy],['贪玩',life.playful],['整洁',life.neat]].map(([k,v]) => <div key={String(k)}><div className="h-8 rounded-lg bg-cream-dark/10 flex items-end overflow-hidden"><div className="w-full bg-lavender/35 transition-all" style={{height:`${Number(v)}%`}}/></div><div className="text-[9px] text-brown-light/40 mt-1">{k}</div></div>)}</div>
        <div className="text-[9.5px] leading-relaxed text-brown-light/55 bg-lavender/5 rounded-xl px-3 py-2">{life.stories[0] || '它的故事才刚刚开始。每一次照顾、玩耍和探险，都会慢慢改变它的个性。'}</div>
      </div>

      {/* 冒险故事（整场对局回看） */}
      {adventures.length > 0 && (
        <div className="space-y-2">
          {/* 一一四〇批：裸分节眉换全站 SectionLabel（渐变发丝线+计数） */}
          <SectionLabel count={adventures.length}>冒险故事</SectionLabel>
          {adventures.map((a, i) => {
            const open = openAdv === (a.id ?? i);
            const title = (a.content.match(/【第1幕】([^\n]{0,40})/) || [])[1] || a.content.slice(0, 40);
            return (
              <div key={a.id || i} className="page-card py-2.5 px-3.5" style={{ borderRadius: '0.9rem' }}>
                <button onClick={() => setOpenAdv(open ? null : (a.id ?? i))} className="w-full flex items-center gap-2 text-left">
                  <span className="text-[11px] text-brown flex-1 truncate">{title}…</span>
                  <span className="text-[9px] text-brown-light/35 font-mono shrink-0">{new Date(a.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' })}</span>
                  {open ? <ChevronUp size={12} className="text-brown-light/35 shrink-0" /> : <ChevronDown size={12} className="text-brown-light/35 shrink-0" />}
                </button>
                {open && <div className="text-[11px] text-brown-light/75 leading-relaxed whitespace-pre-wrap mt-2 pt-2 border-t border-accent/10">{a.content}</div>}
              </div>
            );
          })}
        </div>
      )}

      {/* 旅行日记 */}
      {trips.length > 0 && (
        <div className="space-y-2">
          <SectionLabel count={trips.length}>旅行日记</SectionLabel>
          {trips.slice(0, 6).map((t, i) => (
            <div key={t.id || i} className="page-card py-2.5 px-3.5" style={{ borderRadius: '0.9rem' }}>
              <div className="text-[11.5px] text-brown leading-relaxed whitespace-pre-wrap">{t.content}</div>
              <div className="text-[9px] text-brown-light/35 font-mono mt-1">{new Date(t.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
            </div>
          ))}
        </div>
      )}

      {/* 收藏室（2026-07-11 升级）：冒险带回的战利品/纪念品都住这里；点开看详情，配了生图能"画下来"。
          这些东西也都在它自己的记忆里（imp2 收藏+imp3 冒险故事）——聊天问它带回过什么，它答得上来。 */}
      {souvenirs.length > 0 && (
        <div className="space-y-2">
          <SectionLabel count={souvenirs.length} right={<span className="text-[9px] text-brown-light/30">点一件看看</span>}>收藏室</SectionLabel>
          <div className="page-card grid grid-cols-3 gap-2 p-3" style={{ borderRadius: '1rem' }}>
            {souvenirs.map((s, i) => {
              const parts = s.content.split('｜');
              const img = s.id ? svImgs[String(s.id)] : '';
              const active = svOpen && s.id === svOpen.id;
              return (
                <button key={s.id || i} onClick={() => { setSvOpen(active ? null : s); setSvGenErr(''); }}
                  className={`text-center py-2 rounded-xl transition-all active:scale-95 ${active ? 'bg-accent/12 border border-accent/30' : 'bg-cream-dark/8 dark:bg-white/[0.07] border border-transparent'}`}>
                  {img
                    ? <img src={img} alt="" className="w-full aspect-square object-cover rounded-lg mb-1" loading="lazy" decoding="async" />
                    : <div className="text-xl">{(parts[0] || '🎁').split(' ')[0]}</div>}
                  <div className="text-[9px] text-brown-light/60 mt-0.5 px-1 truncate">{(parts[0] || '').split(' ').slice(1).join(' ')}</div>
                  <div className={`text-[9px] font-mono mt-0.5 ${rarityColor(s.content)}`}>{parts[1] || ''}</div>
                </button>
              );
            })}
          </div>
          {/* 选中详情：大图/来处/画下来 */}
          {svOpen && (() => {
            const parts = svOpen.content.split('｜');
            const img = svOpen.id ? svImgs[String(svOpen.id)] : '';
            const canDraw = checkImageService().ok;
            return (
              <div className="page-card p-3.5 space-y-2 animate-fade-in" style={{ borderRadius: '1rem' }}>
                {img && <img src={img} alt="" className="w-full max-h-56 object-cover rounded-xl" />}
                <div className="flex items-center gap-2">
                  {!img && <span className="text-2xl shrink-0">{(parts[0] || '🎁').split(' ')[0]}</span>}
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] text-brown">{(parts[0] || '').split(' ').slice(1).join(' ')}</div>
                    <div className="text-[9px] text-brown-light/45">{parts[2] || ''} · <span className={rarityColor(svOpen.content)}>{parts[1] || ''}</span> · {new Date(svOpen.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}</div>
                  </div>
                  <button onClick={() => drawSouvenir(svOpen)} disabled={svGenBusy || !canDraw}
                    title={canDraw ? '用生图服务画一张它的样子' : '先到 设置→生图服务 配好通道'}
                    className="px-3 py-1.5 rounded-xl text-[11px] bg-accent/12 text-accent-dim border border-accent/25 shrink-0 disabled:opacity-40">
                    {svGenBusy ? <Loader2 size={12} className="animate-spin" /> : img ? '重画一张' : '画下来'}
                  </button>
                </div>
                {svGenErr && <div className="text-[9px] text-rose-warm/80">{svGenErr}</div>}
                {!canDraw && !svGenErr && <div className="text-[9px] text-brown-light/35">配好「设置→生图服务」后，可以把它画成一张真的图摆在这里（点了才画，不会自动烧钱）</div>}
              </div>
            );
          })()}
        </div>
      )}

      {/* 外观弹窗：12 个动作的像素帧图上传 */}
      {showLook && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 pgy-overlay" onClick={() => setShowLook(false)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-md modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-brown">桌宠外观 · 像素动画（{Object.keys(ANIM_DEF).length} 个动作）</span>
              <button onClick={() => setShowLook(false)} className="p-2 -m-1 text-brown-light/40 active:scale-95 transition-all"><X size={14} /></button>
            </div>
            {/* 小屋背景：只垫在小屋主舞台后面（聊天迷你宠不带背景，保持透明浮贴） */}
            <div className="flex items-center gap-2.5 pb-2 border-b border-accent/10">
              <div className="w-14 h-10 rounded-lg overflow-hidden bg-cream-dark/12 dark:bg-white/10 flex items-center justify-center shrink-0">
                {houseBg ? <img src={houseBg} alt="" className="w-full h-full object-cover" /> : <span className="text-sm">🏠</span>}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[11px] text-brown">小屋背景</div>
                <div className="text-[9px] text-brown-light/35">垫在小屋主舞台后面；聊天里的迷你宠不带背景</div>
              </div>
              <button onClick={() => houseBgRef.current?.click()} className="px-2 py-1 rounded-lg text-[10px] bg-accent/10 text-accent-dim border border-accent/25 shrink-0">传图</button>
              {houseBg && <button onClick={async () => { setHouseBg(''); await idbSet('pet-house-bg', ''); }} className="p-2 -m-1 text-rose-warm/60 active:scale-95 transition-all shrink-0"><X size={12} /></button>}
              <input ref={houseBgRef} type="file" accept="image/*" className="hidden" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (!f) return;
                const url = await readImageScaled(f, 1200);
                setHouseBg(url); await idbSet('pet-house-bg', url);
              }} />
            </div>
            <Expl text="每个动作传一条横排帧条 PNG（透明底、方形帧）。提示词模板在《桌宠动作规格》文档里，让 GPT 一个一个生成。没传的动作用 emoji 顶着。" />
            <div className="space-y-1.5 max-h-[45vh] overflow-y-auto">
              {(Object.keys(ANIM_DEF) as PetAnim[]).map((a) => (
                <div key={a} className="flex items-center gap-2.5">
                  <div className="w-14 h-10 rounded-lg overflow-hidden bg-cream-dark/12 dark:bg-white/10 flex items-center justify-center shrink-0">
                    {sheets[a] ? <PetSprite anim={a} sheets={sheets} size={40} /> : <span className="text-lg">{ANIM_EMOJI[a]}</span>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] text-brown">{ANIM_DEF[a].label}</div>
                    <div className="text-[9px] text-brown-light/35 font-mono">建议 {ANIM_DEF[a].frames} 帧 · {ANIM_DEF[a].fps}fps{ANIM_DEF[a].loop ? ' · 循环' : ''}</div>
                  </div>
                  <button onClick={() => { uploadAnimRef.current = a; fileRef.current?.click(); }} className="px-2 py-1 rounded-lg text-[10px] bg-accent/10 text-accent-dim border border-accent/25 shrink-0">传图</button>
                  {sheets[a] && (
                    <button onClick={async () => { const next = { ...sheets }; delete next[a]; setSheets(next); primePetSheetsCache(next); await idbSet(SPRITE_IDB_KEY, next); }} className="p-2 -m-1 text-rose-warm/60 active:scale-95 transition-all shrink-0"><X size={12} /></button>
                  )}
                </div>
              ))}
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/webp,image/gif" className="hidden" onChange={handleSheetUpload} />
          </div>
        </div>
      )}
    </div>
  );
}
