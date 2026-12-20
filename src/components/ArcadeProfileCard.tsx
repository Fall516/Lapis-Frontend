import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { useEffect, useRef, useState } from 'react';
import { Coins, Zap, Trophy as TrophyIcon, Gamepad2, ShoppingBag, Sparkles, Loader2, Image as ImageIcon, X } from 'lucide-react';
import { useArcade } from '../stores/arcadeStore';
import { useAppStore } from '../stores/appStore';
import { TROPHIES, ENERGY_MAX, ITEM_BY_ID } from '../utils/arcade';
import { RoleAvatar } from './RoleAvatar';
import { ShopModal } from './ShopModal';
import { GachaPrizeFace } from './GachaPrizeFace';
import { apiRelayEconomyFields, systemGameConn } from '../utils/gameAi';
import { idbGet, idbSet } from '../utils/idbStore';
import { readImageScaled } from '../utils/image';

// 「角色的游戏人生」卡片：某个角色跨游戏共享的 金币 / 精力 / 奖杯 / 玩过几局。
// 呼应「游戏是给角色玩的、角色是主角」——把 TA 的游戏存档摆出来看。
// bare=true 时不带自己的卡壳(page-card)，方便和"概览"合并进同一张卡（游戏页任务7）。
// 五六三〇批：抽到的藏品也陈列在这张卡上，可点进房间收藏柜（复用 5600 路标，仍敲门）。
// 五六五〇批：房间空柜回抽奖屋。钥匙先抄到模块变量再扔 sessionStorage，扛 StrictMode 双挂载。
let pendingGachaOpenAi = '';

export function ArcadeProfileCard({ aiId, bare }: { aiId: string; bare?: boolean }) {
  const focus = useArcade((s) => s.focus);
  const profile = useArcade((s) => s.profile);
  const focusId = useArcade((s) => s.focusId);
  const role = useAppStore((s) => s.roles.find((r) => r.id === aiId));
  const setPage = useAppStore((s) => s.setPage);
  const [shopOpen, setShopOpen] = useState(false);
  const [awarding, setAwarding] = useState(false);
  const [awardNote, setAwardNote] = useState('');
  const [trophyBgs, setTrophyBgs] = useState<{day:string;night:string}>({day:'',night:''});
  const dayBgRef = useRef<HTMLInputElement>(null); const nightBgRef = useRef<HTMLInputElement>(null);
  // 换背景改成长按陈列柜弹菜单（2026-07-12 用户点名：原按钮太大影响观感）
  const [bgMenu, setBgMenu] = useState(false);
  const lpTimer = useRef<number | null>(null);
  const lpStart = () => { lpTimer.current = window.setTimeout(() => { lpTimer.current = null; setBgMenu(true); }, 550); };
  const lpEnd = () => { if (lpTimer.current) { clearTimeout(lpTimer.current); lpTimer.current = null; } };
  const darkMode = useAppStore((s) => s.darkMode === 'dark');
  const addCustomTrophy = useArcade((s) => s.addCustomTrophy);

  useEffect(() => { if (aiId) focus(aiId); }, [aiId, focus]);
  useEffect(() => { void idbGet<{day:string;night:string}>('arcade-trophy-bgs-v1').then(v=>{if(v)setTrophyBgs(v);}); }, []);
  // 五六五〇批：房间空柜指路过来时打开抽奖屋。钥匙用完即扔；模块变量扛 StrictMode 二次挂载。
  useEffect(() => {
    if (!aiId) return;
    try {
      const want = sessionStorage.getItem('pgy-open-gacha-shop') || pendingGachaOpenAi;
      if (want !== aiId) return;
      pendingGachaOpenAi = want;
      sessionStorage.removeItem('pgy-open-gacha-shop');
      setShopOpen(true);
    } catch { /* 读不到就当普通进游戏页 */ }
  }, [aiId]);
  const uploadBg = async (mode:'day'|'night', f?:File) => { if(!f)return; const url=await readImageScaled(f,1400); const next={...trophyBgs,[mode]:url}; setTrophyBgs(next); await idbSet('arcade-trophy-bgs-v1',next); };

  if (!aiId || !profile || focusId !== aiId) return null;
  const prizes = profile.gachaPrizes || [];
  // 五六三〇批：游戏人生卡上已抽到的藏品，复用 5600 的房间收藏柜路标。仍要敲门。
  const goRoomCabinet = () => {
    try { sessionStorage.setItem('pgy-room-open-spot', 'cabinet'); } catch { /* 隐私模式写不进就只跳房间 */ }
    pendingGachaOpenAi = '';
    setShopOpen(false);
    setPage('room');
  };
  const totalPlays = Object.values(profile.plays).reduce((a, b) => a + b, 0);
  const energyPct = Math.round((profile.energy / ENERGY_MAX) * 100);
  const earned = new Set(profile.trophies);
  const ownedItems = profile.items.map((id) => ITEM_BY_ID[id]).filter(Boolean);
  const earnedFixed = TROPHIES.filter((t) => earned.has(t.id));
  const dynamic = profile.customTrophies || [];
  const activeTrophyBg = darkMode ? trophyBgs.night : trophyBgs.day;
  const askAiAward = async () => {
    const conn = systemGameConn();
    if (!conn) { setAwardNote('先在设置里配置系统AI，才能让它现场评奖'); return; }
    if (!totalPlays) { setAwardNote('先陪TA玩一局，再来领奖'); return; }
    setAwarding(true); setAwardNote('');
    const rarity = totalPlays >= 20 && Math.random() < .18 ? 'SSR' : totalPlays >= 5 && Math.random() < .38 ? 'SR' : 'R';
    try {
      const games = Object.entries(profile.plays).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>`${k}×${v}`).join('、');
      // 二一二批：浏览器直连通道改走 /api/relay-complete（桥接(:8787)手机够不着，与归拢/抽奖屋同病同修）
      const r = await fetchRelayCompletion('/api/relay-complete', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({baseUrl:conn.baseUrl,apiKey:conn.apiKey,model:conn.model,system:'你是游戏厅颁奖官。根据角色真实游戏记录创造一个独一无二、可爱、有故事感的奖杯。只输出严格JSON：{"name":"6字内","emoji":"一个emoji","desc":"22字内","game":"对应游戏"}，不要代码块。',purpose:'game-background',...apiRelayEconomyFields(conn),messages:[{role:'user',content:`角色：${role?.name||'TA'}；记录：${games}；奖杯稀有度：${rarity}。不要使用已有奖杯名称。`}],maxTokens:180}) }, { fetcher: fetch });
      const j:any=await r.json(); const raw=String(j?.text||'').replace(/```json|```/g,'').trim(); const x=JSON.parse(raw);
      addCustomTrophy(aiId,{id:`ai-${Date.now()}`,name:String(x.name||'奇妙一局').slice(0,12),emoji:String(x.emoji||'🏆').slice(0,4),desc:String(x.desc||'系统AI为这段游戏经历颁发').slice(0,40),game:String(x.game||'游戏人生').slice(0,12),rarity,at:Date.now()});
      setAwardNote(`系统AI颁发了 ${rarity} 奖杯`);
    } catch { setAwardNote('这次颁奖官走神了，稍后再试'); }
    setAwarding(false);
  };

  return (
    <div className={bare ? 'space-y-3' : 'page-card space-y-3'} style={bare ? undefined : { borderRadius: '1.25rem' }}>
      {/* 头 */}
      <div className="flex items-center gap-2.5">
        <RoleAvatar name={role?.name || 'TA'} color={role?.color} avatar={role?.avatar} size={34} />
        <div className="flex-1 min-w-0">
          <div className="text-[13px] text-brown font-medium truncate flex items-center gap-1.5">
            <Gamepad2 size={13} className="text-gold" /> {role?.name || 'TA'} 的游戏人生
          </div>
          <div className="text-[10px] text-brown-light/40">共玩了 {totalPlays} 局 · 收藏 {earnedFixed.length + dynamic.length} 座奖杯</div>
        </div>
        <button onClick={() => setShopOpen(true)} title="星雾抽奖屋"
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/12 text-gold text-[11px] font-medium shrink-0 active:scale-95 transition-transform">
          <Sparkles size={12} /> 抽奖屋
        </button>
      </div>

      {/* 金币 + 精力 */}
      <div className="grid grid-cols-2 gap-2">
        <div className="flex items-center gap-2 bg-gold/8 rounded-xl px-2.5 py-2">
          <Coins size={15} className="text-gold shrink-0" />
          <div className="min-w-0">
            <div className="text-[9px] text-brown-light/45">金币（各游戏通用）</div>
            <div className="text-[14px] text-brown font-semibold leading-tight">{profile.coins}</div>
          </div>
        </div>
        <div className="bg-mint/8 rounded-xl px-2.5 py-2">
          <div className="flex items-center justify-between text-[9px] text-brown-light/45 mb-1">
            <span className="flex items-center gap-1"><Zap size={11} className="text-mint" /> 精力</span>
            <span className="text-brown">{profile.energy}/{ENERGY_MAX}</span>
          </div>
          <div className="h-1.5 rounded-full bg-cream-dark/30 dark:bg-black/30 overflow-hidden">
            <div className="h-full bg-mint transition-all" style={{ width: `${Math.max(0, Math.min(100, energyPct))}%` }} />
          </div>
        </div>
      </div>

      {/* 奖杯陈列：只展示真正获得的，不再铺一整片发白的固定锁格。
          背景：长按陈列柜=弹菜单换背景（白天/夜间分开传，跟随日夜模式显示）；蒙层压到很淡且不再模糊背景图。 */}
      <div
        onPointerDown={lpStart} onPointerUp={lpEnd} onPointerLeave={lpEnd} onPointerCancel={lpEnd} onContextMenu={(e)=>{e.preventDefault();setBgMenu(true);}}
        className={`relative overflow-hidden rounded-2xl p-3 border shadow-sm space-y-2.5 select-none ${darkMode?'bg-[#171823] border-white/10':'bg-[#edf5ff] border-sky/15'}`}
      >
        {activeTrophyBg && <img src={activeTrophyBg} alt="" className="absolute inset-0 w-full h-full object-cover"/>}
        {/* 有背景图时只压一层极淡的色（保证文字可读），不再 backdrop-blur 把图糊掉 */}
        {activeTrophyBg && <div className={`absolute inset-0 ${darkMode?'bg-[#111326]/30':'bg-white/15'}`}/>}
        <div className={`relative flex items-center gap-1.5 text-[10px] ${darkMode?'text-white/85':'text-[#52627b]'}`} style={activeTrophyBg?{textShadow: darkMode?'0 1px 3px rgba(0,0,0,.6)':'0 1px 3px rgba(255,255,255,.8)'}:undefined}><TrophyIcon size={12} className="text-gold"/>TA 的奖杯陈列<span className="ml-auto opacity-55">系统AI会按经历现场命名</span></div>
        <input ref={dayBgRef} type="file" accept="image/*" className="hidden" onChange={e=>{void uploadBg('day',e.target.files?.[0]);e.target.value='';}}/><input ref={nightBgRef} type="file" accept="image/*" className="hidden" onChange={e=>{void uploadBg('night',e.target.files?.[0]);e.target.value='';}}/>
        <div className="relative flex gap-2 overflow-x-auto pb-1 min-h-[70px]">
          {[...dynamic, ...earnedFixed.map(t=>({...t,rarity:'R' as const,at:0}))].length ? [...dynamic, ...earnedFixed.map(t=>({...t,rarity:'R' as const,at:0}))].map((t:any)=><div key={t.id} title={t.desc} className={`w-[76px] shrink-0 rounded-xl border px-2 py-2 text-center ${darkMode?'bg-[#12131f]/70 border-white/15':'bg-white/80 border-white/70'}`}><div className="text-2xl drop-shadow">{t.emoji}</div><div className={`text-[7px] font-bold ${t.rarity==='SSR'?'text-[#d6a626]':t.rarity==='SR'?'text-[#a67bd5]':'text-[#429bb5]'}`}>{t.rarity}</div><div className={`text-[8.5px] truncate ${darkMode?'text-white/85':'text-[#4f6077]'}`}>{t.name}</div></div>) : <div className={`w-full flex items-center justify-center text-[10px] ${darkMode?'text-white/40':'text-[#60738d]/55'}`}>第一座奖杯正在等它创造故事</div>}
        </div>
        {/* 长按弹出的换背景菜单：统一的细线边框半透明模糊卡 */}
        {bgMenu && (
          <div className="absolute inset-0 z-10 flex items-center justify-center" onClick={()=>setBgMenu(false)}>
            <div onClick={(e)=>e.stopPropagation()} className="rounded-2xl border modal-line modal-sheet backdrop-blur-xl shadow-lg px-2 py-2 min-w-[11rem] space-y-0.5">
              <button onClick={()=>{setBgMenu(false);dayBgRef.current?.click();}} className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11.5px] text-brown dark:text-[#f2ead9] hover:bg-accent/8 active:scale-[.98] transition"><ImageIcon size={12} className="opacity-60"/>上传白天背景{trophyBgs.day&&<span className="ml-auto text-[9px] opacity-45">已设</span>}</button>
              <button onClick={()=>{setBgMenu(false);nightBgRef.current?.click();}} className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11.5px] text-brown dark:text-[#f2ead9] hover:bg-accent/8 active:scale-[.98] transition"><ImageIcon size={12} className="opacity-60"/>上传夜间背景{trophyBgs.night&&<span className="ml-auto text-[9px] opacity-45">已设</span>}</button>
              {(trophyBgs.day||trophyBgs.night)&&<button onClick={async()=>{setBgMenu(false);const next={day:'',night:''};setTrophyBgs(next);await idbSet('arcade-trophy-bgs-v1',next);}} className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11.5px] text-rose-warm/85 hover:bg-rose-warm/8 active:scale-[.98] transition"><X size={12} className="opacity-60"/>清除背景</button>}
            </div>
          </div>
        )}
        <button onClick={askAiAward} disabled={awarding} className={`relative w-full py-2 rounded-xl border text-[10px] active:scale-[.98] transition disabled:opacity-40 ${darkMode?'bg-white/10 border-white/10 text-white/80':'bg-white/60 border-sky/15 text-[#526b8d]'}`}>{awarding?<Loader2 size={12} className="animate-spin mx-auto"/>:<><Sparkles size={10} className="inline mr-1"/>让系统AI根据游戏记录颁一座奖杯</>}</button>
        {awardNote && <div className="relative text-center text-[9px] text-[#bfe8ff]">{awardNote}</div>}
      </div>

      {/* 五六三〇批：抽奖藏品陈列。有才显示；点进房间收藏柜（仍敲门）。 */}
      {prizes.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] text-brown-light/45 flex items-center gap-1"><Sparkles size={11} className="text-gold" /> 抽到的藏品</div>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {prizes.slice(0, 6).map((p) => (
              <button type="button" key={p.id} onClick={goRoomCabinet} title={p.name} className="w-10 h-10 shrink-0 rounded-lg bg-gold/8 border border-gold/15 flex items-center justify-center active:scale-95 transition-transform">
                <GachaPrizeFace prize={p} size={28} />
              </button>
            ))}
          </div>
          <button type="button" onClick={goRoomCabinet} className="w-full py-1.5 rounded-lg border border-gold/20 text-[10px] text-brown-light/60 active:scale-[.98] transition">
            去{role?.name || 'TA'}的房间收藏柜看看
          </button>
        </div>
      )}

      {/* 已购道具/小屋 */}
      {ownedItems.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] text-brown-light/45 flex items-center gap-1"><ShoppingBag size={11} className="text-gold" /> TA 的小屋</div>
          <div className="flex flex-wrap gap-1.5">
            {ownedItems.map((it) => (
              <span key={it.id} title={it.desc} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-gold/8 border border-gold/20 text-[10.5px] text-brown-light/70">
                <span className="text-[13px] leading-none">{it.emoji}</span>{it.name}
              </span>
            ))}
          </div>
        </div>
      )}

      <ShopModal open={shopOpen} onClose={() => { pendingGachaOpenAi = ''; setShopOpen(false); }} aiId={aiId} roleName={role?.name || 'TA'} />
    </div>
  );
}
