import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
const base = process.env.FALL_DIAG_URL || 'http://127.0.0.1:4173/';
const outDir = process.env.FALL_DIAG_OUT || path.join(os.tmpdir(), 'fall-visible-layer-diagnostics');
await fs.mkdir(outDir, { recursive: true });
const cases = [
  { name: 'classic-chat', query: '?shell=classic&page=chat' },
  { name: 'lapis-chat', query: '?shell=lapis&page=chat' },
  { name: 'classic-roaming', query: '?shell=classic&page=roaming' },
  { name: 'lapis-roaming', query: '?shell=lapis&page=roaming' },
];
const browser = await chromium.launch({ headless: true });
try {
  const summary = [];
  for (const testCase of cases) {
    const page = await browser.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await page.addInitScript(() => {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = (query) => {
        const result = mm(query);
        if (query === '(display-mode: standalone)') return new Proxy(result, { get(target, key) { return key === 'matches' ? true : Reflect.get(target, key, target); } });
        return result;
      };
      Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
    });
    const url = new URL(testCase.query, base).toString();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(7000);
    const shotPath = path.join(outDir, `fall-${testCase.name}.png`);
    await page.screenshot({ path: shotPath, fullPage: false, animations: 'allow' });
    const doc = await page.evaluate(() => {
      const w = innerWidth, h = innerHeight;
      const desc = (el) => {
        if (!el) return null;
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        return { tag:el.tagName, id:el.id, class:typeof el.className==='string'?el.className.slice(0,70):'', label:(el.getAttribute('aria-label')||'').slice(0,50), rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)], pos:s.position,z:s.zIndex,opacity:s.opacity,filter:s.filter,backdrop:s.backdropFilter||s.webkitBackdropFilter,bg:s.backgroundColor,pointer:s.pointerEvents };
      };
      const big = [...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>w*.9&&r.height>h*.8&&s.display!=='none'&&s.visibility!=='hidden';}).map(desc).filter(x=>x.position==='fixed'||x.position==='absolute'||Number(x.opacity)<.99||x.filter!=='none'||x.backdrop!=='none').slice(0,12);
      const stage=document.querySelector('.app-page-stage');
      const stageAfter=stage?(()=>{const s=getComputedStyle(stage,'::after');return {content:s.content,opacity:s.opacity,animation:s.animationName,position:s.position,z:s.zIndex,pointer:s.pointerEvents}})():null;
      const pts=[[w/2,Math.max(1,h*.1)],[w/2,h*.5],[w/2,h*.86]];
      return {viewport:[w,h],htmlClass:document.documentElement.className, htmlTransition:[document.documentElement.dataset.pageTransition||'',document.documentElement.dataset.pagePhase||''], body:desc(document.body),root:desc(document.querySelector('#root')),appShell:desc(document.querySelector('.app-shell')),stageAfter,big,
        hits:pts.map(([x,y])=>({xy:[Math.round(x),Math.round(y)],stack:document.elementsFromPoint(x,y).slice(0,4).map(desc)})),
        compactLayer:desc(document.querySelector('.compact-nav-layer')),compactTrigger:desc(document.querySelector('.compact-nav-trigger')),
        bootCover:desc(document.querySelector('#launch-cover')), iframes:[...document.querySelectorAll('iframe')].map(desc), visibleText:(document.body.innerText||'').replace(/\s+/g,' ').slice(0,230)};
    });
    const frameSummaries=[];
    for (const frame of page.frames()) {
      if (frame===page.mainFrame()) continue;
      try { const data=await frame.evaluate(()=>({url:location.href.slice(0,100),title:document.title,body:document.body?.innerText?.replace(/\s+/g,' ').slice(0,120), htmlClass:document.documentElement.className, boot:!!document.querySelector('#launch-cover'), stage:!!document.querySelector('.app-page-stage')})); frameSummaries.push(data); } catch {}
    }
    summary.push({case:testCase.name,status:response?.status(),url, screenshot:shotPath,doc,frames:frameSummaries});
    await page.close();
  }
  console.log(JSON.stringify(summary,null,2));
} finally { await browser.close(); }
