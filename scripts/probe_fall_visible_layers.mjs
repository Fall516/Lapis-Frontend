import { chromium } from 'playwright';
const base=process.env.FALL_DIAG_URL||'http://127.0.0.1:4173/';
const browser=await chromium.launch({headless:true});
try{for(const [name,query] of [['classic-chat','?shell=classic&page=chat'],['classic-roam','?shell=classic&page=roaming'],['lapis-roam','?shell=lapis&page=roaming']]){
 const page=await browser.newPage({viewport:{width:402,height:874},deviceScaleFactor:3,isMobile:true,hasTouch:true});
 await page.addInitScript(()=>{const mm=matchMedia.bind(window);window.matchMedia=q=>{const r=mm(q);return q==='(display-mode: standalone)'?new Proxy(r,{get(t,k){return k==='matches'?true:Reflect.get(t,k,t)}}):r};Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true})});
 const response=await page.goto(new URL(query,base).toString(),{waitUntil:'domcontentloaded',timeout:60000});await page.waitForTimeout(5500);
 const result=await page.evaluate(()=>{
  const d=el=>{if(!el)return null;const s=getComputedStyle(el),r=el.getBoundingClientRect();return {tag:el.tagName,id:el.id,c:typeof el.className==='string'?el.className.slice(0,55):'',rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)],p:s.position,z:s.zIndex,o:s.opacity,f:s.filter,bf:s.backdropFilter||s.webkitBackdropFilter,bg:s.backgroundColor,pe:s.pointerEvents}};
  const pseudos=[];for(const selector of ['html','body','#root','.app-shell','.app-page-stage','.app-frost-scope','.chat-ambient']){const e=document.querySelector(selector);if(!e)continue;for(const p of ['::before','::after']){const s=getComputedStyle(e,p);if(s.content!=='none'&&s.content!=='normal'&&(s.opacity!=='0'||s.filter!=='none'||(s.backdropFilter&&s.backdropFilter!=='none')||s.backgroundColor!=='rgba(0, 0, 0, 0)'))pseudos.push({host:selector,p,content:s.content,o:s.opacity,f:s.filter,bf:s.backdropFilter||s.webkitBackdropFilter,bg:s.backgroundColor,z:s.zIndex,position:s.position,pointer:s.pointerEvents,animation:s.animationName})}}
  const full=[...document.querySelectorAll('body *')].map(d).filter(x=>x&&x.rect[2]>=innerWidth*.9&&x.rect[3]>=innerHeight*.8&&(x.p==='fixed'||x.p==='absolute')&&(x.o!=='1'||x.f!=='none'||x.bf!=='none'||!/^rgba\(0, 0, 0, 0\)$/.test(x.bg))).slice(0,12);
  const points=[[innerWidth/2,innerHeight*.12],[innerWidth/2,innerHeight*.5],[innerWidth/2,innerHeight*.88]];
  return {page:window.__FALL_APP_STORE__?.getState()?.currentPage,html:document.documentElement.className,appShell:d(document.querySelector('.app-shell')),root:d(document.querySelector('#root')),transition:[document.documentElement.dataset.pageTransition,document.documentElement.dataset.pagePhase],compactPref:localStorage.getItem('pgy-compact-ui-preferences-v1'),pseudos,full,hits:points.map(([x,y])=>[Math.round(x),Math.round(y),document.elementsFromPoint(x,y).slice(0,3).map(d)]),orbButtons:[...document.querySelectorAll('button[aria-label]')].map(b=>b.getAttribute('aria-label')).filter(x=>/漫游|导航|收起|展开/.test(x)).slice(0,15)};
 });
 console.log(JSON.stringify({name,status:response?.status(),...result}));await page.close();
}}
finally{await browser.close()}
