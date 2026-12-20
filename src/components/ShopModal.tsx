import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Coins, Sparkles, Loader2, Dices, Plus, Trash2, ImagePlus } from 'lucide-react';
import { useArcade, type GachaPrize } from '../stores/arcadeStore';
import { useAppStore } from '../stores/appStore';
import { resolveRoleConn } from '../stores/chatStore';
import { apiRelayEconomyFields, systemGameConn } from '../utils/gameAi';
import {
  EMPTY_PITY, GACHA_COST, GACHA_IMG_IDB_PREFIX, GACHA_TEN_COST,
  PITY_SR_AT, PITY_SSR_AT, RARITY_WEIGHTS, cryptoRoll, drawOnce,
  type CustomPrizeDef, type GachaRarity,
} from '../utils/gachaPool';
import { DAILY_EARN_CAP, earnRoomToday } from '../utils/gameEarn';
import { idbDel, idbSet } from '../utils/idbStore';
import { GachaPrizeFace } from './GachaPrizeFace';
import { chooseCabinetByRole } from '../utils/cabinetRoleChoice';
import { buildBackgroundIdentityPrompt } from '../utils/autoWake';

const COST = GACHA_COST;
const rarityClass: Record<string, string> = {
  R: 'text-sky border-sky/30 bg-sky/10',
  SR: 'text-lavender border-lavender/30 bg-lavender/10',
  SSR: 'text-gold border-gold/40 bg-gold/10',
  UR: 'text-rose-300 border-rose-300/40 bg-rose-300/10',
};

// 二一二批：老写法从手机浏览器直连 conn.baseUrl——通道配在桥接(:8787)时手机够不着必失败(与归拢同病)。
// 改与全部小游戏 store 同款走 /api/relay-complete（服务器转发，purpose=game-background 后台让路）。
async function complete(conn:{baseUrl:string;apiKey:string;model:string}, system:string, user:string, max=180):Promise<string>{
  const r=await fetchRelayCompletion('/api/relay-complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseUrl:conn.baseUrl,apiKey:conn.apiKey,model:conn.model,system,purpose:'game-background',...apiRelayEconomyFields(conn),messages:[{role:'user',content:user}],maxTokens:max})}, { fetcher: fetch });
  const j:any=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(String(j?.error||'AI通道暂时不可用'));
  return String(j?.text||'').trim();
}

// 图片压到 96px 内的 dataURL（自定义奖品像素风摆件；IDB 存本体，随既有备份通道走）
async function fileToSmallDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('图片读不出来')); i.src = url; });
    const scale = Math.min(1, 96 / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('画布不可用');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/webp', 0.9);
  } finally { URL.revokeObjectURL(url); }
}

// 固定奖池 + 星雾即兴双模式：固定奖池=默认（15默认奖品+自定义入池，crypto抽签零AI，
// 十连保底SR/60抽保底SSR）；星雾即兴=旧抽奖屋原样保留（奖品由系统AI现场创作）。
export function ShopModal({ open, onClose, aiId, roleName }: { open: boolean; onClose: () => void; aiId: string; roleName: string }) {
  const profile=useArcade(s=>s.profile); const addCoins=useArcade(s=>s.addCoins); const addPrize=useArcade(s=>s.addGachaPrize);
  const commitGachaDraw=useArcade(s=>s.commitGachaDraw); const addCustomPrizeDef=useArcade(s=>s.addCustomPrizeDef); const removeCustomPrizeDef=useArcade(s=>s.removeCustomPrizeDef);
  const setCabinet=useArcade(s=>s.setCabinet);
  const role=useAppStore(s=>s.roles.find(r=>r.id===aiId));
  const setPage=useAppStore(s=>s.setPage);
  // 五六〇〇批：抽中后能走进房间收藏柜。敲门仪式仍在 RoomPage，这里只留路标+进门后要开哪一格。
  const goRoomCabinet=()=>{
    try { sessionStorage.setItem('pgy-room-open-spot','cabinet'); } catch { /* 隐私模式写不进就只跳房间 */ }
    onClose();
    setPage('room');
  };
  const [mode,setMode]=useState<'pool'|'weave'>('pool');
  const [busy,setBusy]=useState(false); const [note,setNote]=useState(''); const [latest,setLatest]=useState<GachaPrize|null>(null);
  const [tenResults,setTenResults]=useState<GachaPrize[]>([]);
  const [showAdd,setShowAdd]=useState(false);
  const [cName,setCName]=useState(''); const [cDesc,setCDesc]=useState(''); const [cRarity,setCRarity]=useState<GachaRarity>('R'); const [cEmoji,setCEmoji]=useState('🎁');
  const fileRef=useRef<HTMLInputElement|null>(null); const [cImgData,setCImgData]=useState('');
  if(!open)return null;
  const coins=profile?.coins||0; const prizes=profile?.gachaPrizes||[];
  const pity=profile?.gachaPity||EMPTY_PITY; const customs=profile?.gachaCustom||[];

  const letRoleArrange=async()=>{
    if(busy||!prizes.length)return;
    const conn=role?resolveRoleConn(role):null;
    if(!conn){setNote(`${roleName}还没有可用聊天通道，暂时不能自己布置`);return;}
    setBusy(true);setNote('');
    try{
      const newIds=(latest?[latest]:tenResults).map(p=>p.id);
      const choice=await chooseCabinetByRole({conn,roleName,persona:role?buildBackgroundIdentityPrompt(role,1800):'',prizes,currentIds:profile?.cabinetIds,newlyDrawnIds:newIds});
      setCabinet(aiId,choice.ids);
      setNote(choice.ids.length?`${roleName}重新摆了${choice.ids.length}件：${choice.note||'就这样摆着。'}`:`${roleName}决定先让展示架空着。${choice.note?` ${choice.note}`:''}`);
    }catch(e:any){setNote(e?.message||'这次没有布置成功');}
    setBusy(false);
  };

  // ── 固定奖池：crypto 抽签，概率与保底全由系统判定（零AI参与）──
  const drawPool=(count:1|10)=>{
    if(busy)return;
    const cost=count===10?GACHA_TEN_COST:COST;
    if(coins<cost){setNote(`游戏币不够（要${cost}），玩游戏再攒一点吧`);return;}
    let p={...pity}; const got:GachaPrize[]=[];
    for(let i=0;i<count;i++){
      const r=drawOnce(customs,p,cryptoRoll(),cryptoRoll());
      p=r.pity;
      const at=Date.now();
      got.push(r.picked.kind==='fixed'
        ?{id:`pool-${at}-${i}`,name:r.picked.prize.name,emoji:'🎁',desc:r.picked.prize.desc,rarity:r.rarity,at,img:`px:${r.picked.prize.id}`}
        :{id:`pool-${at}-${i}`,name:r.picked.prize.name,emoji:r.picked.prize.emoji||'🎁',desc:r.picked.prize.desc,rarity:r.rarity,at,img:r.picked.prize.hasImg?`idb:${GACHA_IMG_IDB_PREFIX}${r.picked.prize.id}`:undefined});
    }
    commitGachaDraw(aiId,cost,got,p);
    if(count===1){setLatest(got[0]);setTenResults([]);setNote(`抽到了 ${got[0].rarity}「${got[0].name}」！`);}
    else{setTenResults(got);setLatest(null);const best=['UR','SSR','SR','R'].find(t=>got.some(g=>g.rarity===t));setNote(`十连完成，最好出了 ${best}！`);}
  };

  // 让TA自己决定（固定奖池版）：只问抽不抽，概率仍归系统骰子
  const drawPoolDecide=async()=>{
    if(busy)return; if(coins<COST){setNote('游戏币不够，玩游戏再攒一点吧');return;} setBusy(true);setNote('');
    try{
      const rc=role?resolveRoleConn(role):null;
      if(!rc){setNote(`${roleName}还没配聊天通道，暂时不能自己决定`);setBusy(false);return;}
      const answer=await complete(rc,'你在游戏厅的抽奖机前。根据你自己的性格，决定这次要不要花40游戏币抽一次固定奖池。只回答「抽」或「不抽」，再用一句很短的话说原因。',`你现在有${coins}游戏币。由你自己决定。`,80);
      if(/不抽|不要|算了/.test(answer)){setNote(`${roleName}决定不抽：${answer}`);setBusy(false);return;}
      setNote(`${roleName}决定试试手气：${answer}`);
      drawPool(1);
    }catch(e:any){setNote(e?.message||'抽奖机暂时卡住了');}
    setBusy(false);
  };

  // ── 星雾即兴（旧抽奖屋原样保留）：奖品由系统AI现场创造 ──
  const drawWeave=async(decide:boolean)=>{
    if(busy)return; if(coins<COST){setNote('金币不够，玩游戏再攒一点吧');return;} setBusy(true);setNote('');
    try{
      if(decide){
        const rc=role?resolveRoleConn(role):null;
        if(!rc){setNote(`${roleName}还没配聊天通道，暂时不能自己决定`);setBusy(false);return;}
        const answer=await complete(rc,'你正在游戏厅的神秘抽奖屋。根据你自己的性格，决定这次要不要花40金币抽一次。只回答「抽」或「不抽」，再用一句很短的话说原因。',`你现在有${coins}金币。由你自己决定。`,80);
        if(/不抽|不要|算了/.test(answer)){setNote(`${roleName}决定不抽：${answer}`);setBusy(false);return;}
        setNote(`${roleName}决定试试手气：${answer}`);
      }
      const sys=systemGameConn(); if(!sys)throw new Error('先在设置里配置系统AI，奖品由系统AI现场生成');
      const roll=Math.random(); const rarity:'R'|'SR'|'SSR'=roll<.04?'SSR':roll<.24?'SR':'R';
      const raw=await complete(sys,'你是梦幻游戏厅的奖品设计师。为抽奖现场创造一个可爱、有故事感、适合收藏的虚构奖品。只输出严格JSON：{"name":"8字内","emoji":"一个emoji","desc":"26字内"}。不要代码块。',`抽奖者是${roleName}，稀有度是${rarity}。奖品不要重复常见商店货物。`);
      const x=JSON.parse(raw.replace(/```json|```/g,'')); const prize:GachaPrize={id:`draw-${Date.now()}`,name:String(x.name||'神秘星屑').slice(0,16),emoji:String(x.emoji||'🎁').slice(0,4),desc:String(x.desc||'系统AI从奖池里变出来的收藏').slice(0,50),rarity,at:Date.now()};
      addCoins(aiId,-COST);addPrize(aiId,prize);setLatest(prize);setTenResults([]);setNote(`${roleName}抽到了 ${rarity} 奖品！`);
    }catch(e:any){setNote(e?.message||'抽奖机暂时卡住了');} setBusy(false);
  };

  const addCustom=async()=>{
    const name=cName.trim().slice(0,8);
    if(!name){setNote('给奖品起个名字（8字内）');return;}
    const id=`c-${Date.now()}`;
    const def:CustomPrizeDef={id,name,desc:cDesc.trim().slice(0,26)||'亲手放进奖池的收藏',rarity:cRarity,emoji:(cEmoji||'🎁').slice(0,4),hasImg:!!cImgData,at:Date.now()};
    try{
      if(cImgData) await idbSet(`${GACHA_IMG_IDB_PREFIX}${id}`,cImgData);
      addCustomPrizeDef(aiId,def);
      setCName('');setCDesc('');setCEmoji('🎁');setCImgData('');if(fileRef.current)fileRef.current.value='';
      setNote(`「${name}」已放进${def.rarity}池，和默认奖品一起等着被抽中`);
    }catch(e:any){setNote(e?.message||'没存上，再试一次');}
  };
  const removeCustom=async(def:CustomPrizeDef)=>{
    removeCustomPrizeDef(aiId,def.id);
    if(def.hasImg){try{await idbDel(`${GACHA_IMG_IDB_PREFIX}${def.id}`);}catch{/* 图删不掉不挡定义移除 */}}
  };

  const srLeft=Math.max(0,PITY_SR_AT-pity.sinceSR); const ssrLeft=Math.max(0,PITY_SSR_AT-pity.sinceSSR);

  return createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay"><div className="absolute inset-0" onClick={onClose}/><div className="relative w-full max-w-sm m-5 rounded-[1.6rem] shadow-2xl p-4 max-h-[82vh] overflow-y-auto border border-white/10 bg-gradient-to-b from-[#24233d]/95 to-[#142c3b]/95 text-white">
    <div className="flex items-center gap-2 pb-2"><Dices size={16} className="text-gold"/><div className="flex-1"><div className="text-[13px] font-medium">{roleName} 的抽奖屋</div><div className="text-[9px] text-white/40">{mode==='pool'?'固定奖池 · 系统抽签，概率公开':'奖品由系统AI现场创造，不是固定货架'}</div></div><span className="flex items-center gap-1 text-[12px] text-gold"><Coins size={12}/>{coins}</span><button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-white/75" aria-label="关闭抽奖屋"><X size={18}/></button></div>

    <div className="flex gap-1 mb-3">
      <button onClick={()=>setMode('pool')} className={`flex-1 py-1.5 rounded-lg text-[10px] border ${mode==='pool'?'bg-gold/15 border-gold/30 text-gold':'border-white/10 text-white/50'}`}>固定奖池</button>
      <button onClick={()=>setMode('weave')} className={`flex-1 py-1.5 rounded-lg text-[10px] border ${mode==='weave'?'bg-lavender/15 border-lavender/30 text-lavender':'border-white/10 text-white/50'}`}>星雾即兴</button>
    </div>

    {/* 结果台 */}
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 py-5 text-center mb-3"><div className="absolute inset-0 opacity-30" style={{background:'radial-gradient(circle at 50% 20%,#8fdcff55,transparent 45%)'}}/>
      {tenResults.length>0
        ?<div className="relative grid grid-cols-5 gap-1.5 px-3">{tenResults.map(p=><div key={p.id} title={`${p.name}·${p.desc}`} className={`rounded-lg border py-1.5 ${rarityClass[p.rarity]}`}><GachaPrizeFace prize={p} size={26}/><div className="text-[7px] font-bold mt-0.5">{p.rarity}</div></div>)}</div>
        :latest
          ?<><div className="relative mb-2 flex justify-center"><GachaPrizeFace prize={latest} size={56}/></div><div className={`relative inline-flex px-2 py-0.5 rounded-full border text-[9px] ${rarityClass[latest.rarity]}`}>{latest.rarity}</div><div className="relative text-[14px] mt-1">{latest.name}</div><div className="relative text-[9px] text-white/50 mt-1 px-6">{latest.desc}</div></>
          :<><div className="relative text-5xl mb-2">🔮</div><div className="relative text-[10px] text-white/45">{mode==='pool'?`R ${RARITY_WEIGHTS.R}% · SR ${RARITY_WEIGHTS.SR}% · SSR ${RARITY_WEIGHTS.SSR}% · UR ${RARITY_WEIGHTS.UR}%`:'R 76% · SR 20% · SSR 4%'}</div></>}
    </div>

    {mode==='pool'?<>
      <div className="text-center text-[9px] text-white/45 mb-2">距保底SR还有 <b className="text-lavender">{srLeft}</b> 抽 · 距保底SSR还有 <b className="text-gold">{ssrLeft}</b> 抽（十连必出SR以上）</div>
      <div className="text-center text-[8.5px] text-white/30 mb-2">玩游戏赚币：开局+2 · 棋牌赢+8/平+2/输−3 · 高光时刻+3（今天还可赚 {earnRoomToday(aiId)}/{DAILY_EARN_CAP}）</div>
      <div className="grid grid-cols-3 gap-2">
        <button onClick={()=>drawPool(1)} disabled={busy||coins<COST} className="py-2.5 rounded-xl bg-gold/15 border border-gold/25 text-[10px] disabled:opacity-35">单抽 · {COST}</button>
        <button onClick={()=>drawPool(10)} disabled={busy||coins<GACHA_TEN_COST} className="py-2.5 rounded-xl bg-sky/15 border border-sky/25 text-[10px] disabled:opacity-35">十连 · {GACHA_TEN_COST}</button>
        <button onClick={drawPoolDecide} disabled={busy||coins<COST} className="py-2.5 rounded-xl bg-lavender/20 border border-lavender/25 text-[10px] disabled:opacity-35">让TA自己决定</button>
      </div>
      <button onClick={()=>setShowAdd(!showAdd)} className="mt-2 w-full py-1.5 rounded-lg border border-white/10 text-[9.5px] text-white/50 inline-flex items-center justify-center gap-1"><Plus size={10}/>自定义奖品入池{customs.length>0?`（已有${customs.length}件）`:''}</button>
      {showAdd&&<div className="mt-2 rounded-xl border border-white/10 bg-white/5 p-2.5 space-y-1.5">
        <div className="flex gap-1.5">
          <input value={cName} onChange={e=>setCName(e.target.value)} maxLength={8} placeholder="名字(8字)" className="flex-1 min-w-0 bg-white/10 rounded-lg px-2 py-1.5 text-[10px] placeholder:text-white/30 outline-none"/>
          <input value={cEmoji} onChange={e=>setCEmoji(e.target.value)} maxLength={4} placeholder="emoji" className="w-14 bg-white/10 rounded-lg px-2 py-1.5 text-[10px] placeholder:text-white/30 outline-none text-center"/>
          <select value={cRarity} onChange={e=>setCRarity(e.target.value as GachaRarity)} className="bg-white/10 rounded-lg px-1.5 py-1.5 text-[10px] outline-none">{(['R','SR','SSR','UR'] as GachaRarity[]).map(r=><option key={r} value={r} className="text-black">{r}</option>)}</select>
        </div>
        <input value={cDesc} onChange={e=>setCDesc(e.target.value)} maxLength={26} placeholder="一句话介绍(26字内)" className="w-full bg-white/10 rounded-lg px-2 py-1.5 text-[10px] placeholder:text-white/30 outline-none"/>
        <div className="flex items-center gap-1.5">
          <button onClick={()=>fileRef.current?.click()} className="flex-1 py-1.5 rounded-lg border border-white/10 text-[9.5px] text-white/55 inline-flex items-center justify-center gap-1"><ImagePlus size={10}/>{cImgData?'已选图（点击可换）':'配一张图（可选，存本机）'}</button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={async(e)=>{const f=e.target.files?.[0];if(!f)return;try{setCImgData(await fileToSmallDataUrl(f));}catch{setNote('图片读不出来，换一张试试');}}}/>
          <button onClick={addCustom} className="px-3 py-1.5 rounded-lg bg-gold/20 border border-gold/30 text-[10px] text-gold">入池</button>
        </div>
        {customs.length>0&&<div className="pt-1 space-y-1">{customs.map(d=><div key={d.id} className="flex items-center gap-2 text-[9.5px] text-white/60"><span className={`px-1 rounded border text-[8px] ${rarityClass[d.rarity]}`}>{d.rarity}</span><span className="flex-1 truncate">{d.emoji} {d.name}</span><button onClick={()=>void removeCustom(d)} className="p-1 text-white/35" aria-label={`移除${d.name}`}><Trash2 size={10}/></button></div>)}</div>}
        <div className="text-[8px] text-white/30">自定义奖品和同稀有度的默认奖品同池等概率；图片只存在本机（随备份导出）。</div>
      </div>}
    </>:<div className="grid grid-cols-2 gap-2"><button onClick={()=>drawWeave(true)} disabled={busy||coins<COST} className="py-2.5 rounded-xl bg-lavender/20 border border-lavender/25 text-[10px] disabled:opacity-35">让TA自己决定</button><button onClick={()=>drawWeave(false)} disabled={busy||coins<COST} className="py-2.5 rounded-xl bg-gold/15 border border-gold/25 text-[10px] disabled:opacity-35">替TA抽一次 · {COST}</button></div>}

    {busy&&<div className="flex justify-center py-3"><Loader2 size={15} className="animate-spin text-sky"/></div>}{note&&<div className="text-center text-[9.5px] text-sky mt-2">{note}</div>}
    {(latest||tenResults.length>0)&&<button type="button" onClick={()=>void letRoleArrange()} disabled={busy}
      className="mt-2 w-full py-1.5 rounded-lg border border-lavender/25 bg-lavender/10 text-[9.5px] text-lavender disabled:opacity-40">让{roleName}决定要不要摆上，并可撤旧换新</button>}
    {(latest||tenResults.length>0||prizes.length>0)&&<button type="button" onClick={goRoomCabinet} className="mt-2 w-full py-1.5 rounded-lg border border-white/10 text-[9.5px] text-white/55">去{roleName}的房间收藏柜看看</button>}
    {prizes.length>0&&<div className="mt-4"><div className="text-[9px] text-white/40 mb-2 flex items-center gap-1"><Sparkles size={9}/>已经抽到的收藏</div><div className="grid grid-cols-4 gap-1.5">{prizes.slice(0,16).map(p=><div key={p.id} title={p.desc} className={`rounded-xl border py-2 text-center ${rarityClass[p.rarity]}`}><div className="flex justify-center"><GachaPrizeFace prize={p} size={30}/></div><div className="text-[7px] font-bold mt-0.5">{p.rarity}</div><div className="text-[7.5px] truncate px-1">{p.name}</div></div>)}</div></div>}
  </div></div>,document.body);
}
