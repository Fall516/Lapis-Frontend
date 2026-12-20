import { chromium } from 'playwright';
import os from 'node:os';
import path from 'node:path';
const url = process.env.FALL_DIAG_URL || 'http://127.0.0.1:4173/?shell=classic&page=chat';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.addInitScript(() => {
    localStorage.setItem('pgy-compact-ui-preferences-v1', JSON.stringify({ compactBottomNav: true }));
    const nativeMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const result = nativeMatchMedia(query);
      if (query === '(display-mode: standalone)') return new Proxy(result, { get(target,key) { return key === 'matches' ? true : Reflect.get(target,key,target); } });
      return result;
    };
    Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
  });
  const response = await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  if (!response?.ok()) throw new Error(`App returned ${response?.status()}`);
  const trigger=page.locator('.compact-nav-trigger');
  await trigger.waitFor({state:'visible',timeout:20000});
  await page.waitForTimeout(3500);
  const initial=await trigger.evaluate(el=>{const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},ariaExpanded:el.getAttribute('aria-expanded'),htmlOpen:document.documentElement.classList.contains('compact-nav-open'),overlay:!!document.querySelector('.compact-nav-screen-overlay'),hitClass:hit?.className||hit?.tagName,hitIsTrigger:hit===el||el.contains(hit)}});
  if (!initial.hitIsTrigger) throw new Error(`Floating button is covered at rest: ${JSON.stringify(initial)}`);
  await page.touchscreen.tap(initial.rect.x+initial.rect.width/2,initial.rect.y+initial.rect.height/2);
  await page.waitForFunction(()=>document.querySelector('.compact-nav-trigger')?.getAttribute('aria-expanded')==='true',{timeout:5000});
  const opened=await page.evaluate(()=>({ariaExpanded:document.querySelector('.compact-nav-trigger')?.getAttribute('aria-expanded'),htmlOpen:document.documentElement.classList.contains('compact-nav-open'),overlay:!!document.querySelector('.compact-nav-screen-overlay'),petals:document.querySelectorAll('.compact-nav-petal').length}));
  const shotPath = process.env.FALL_DIAG_SHOT || path.join(os.tmpdir(), 'fall-classic-compact-open.png');
  await page.screenshot({path:shotPath,fullPage:false});
  await page.touchscreen.tap(initial.rect.x+initial.rect.width/2,initial.rect.y+initial.rect.height/2);
  await page.waitForFunction(()=>document.querySelector('.compact-nav-trigger')?.getAttribute('aria-expanded')==='false',{timeout:5000});
  await page.waitForTimeout(350);
  const closed=await page.evaluate(()=>({ariaExpanded:document.querySelector('.compact-nav-trigger')?.getAttribute('aria-expanded'),htmlOpen:document.documentElement.classList.contains('compact-nav-open'),overlay:!!document.querySelector('.compact-nav-screen-overlay')}));
  console.log(JSON.stringify({status:response.status(),initial,opened,closed},null,2));
  if (closed.htmlOpen || closed.overlay) throw new Error('Expanded overlay remained after closing the floating navigation');
  console.log('Compact floating-navigation click and overlay dismissal checks passed.');
  await page.close();
} finally { await browser.close(); }
