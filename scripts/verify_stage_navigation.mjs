import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.FALL_FRONTEND_TEST_URL || 'http://127.0.0.1:4189';
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
try {
  const p=await browser.newPage({viewport:{width:402,height:874},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(20000);
  const failures=[],samples=[];
  let commits=0;
  p.on('pageerror',e=>failures.push(e.message.slice(0,150)));
  p.on('crash',()=>failures.push('renderer crashed'));
  p.on('framenavigated',f=>{if(f===p.mainFrame()) commits++});
  p.on('console',m=>{if(/too many active webgl|shader.*(error|fail)/i.test(m.text())) failures.push(m.text().slice(0,180))});
  await p.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    window.glSet=new Set();
    HTMLCanvasElement.prototype.getContext=function(...args){
      const ctx=original.apply(this,args);
      if(ctx && /webgl/.test(args[0])) window.glSet.add(ctx);
      return ctx;
    };
  });
  await p.goto(base+'/?shell=lapis&page=chat',{waitUntil:'domcontentloaded',timeout:45000});
  const main=p.locator('iframe').first();
  await main.contentFrame().locator('#h-quota').waitFor();
  const f=await (await main.elementHandle()).contentFrame();
  const sample=async label=>{
    const state=await p.evaluate(()=>{
      const frames=[...document.querySelectorAll('iframe')];
      return {frames:frames.length,active:frames.filter(x=>x.checkVisibility({opacityProperty:true})&&getComputedStyle(x).pointerEvents==='auto'&&x.contentDocument?.body?.innerText.trim().length>10).length,
        gl:frames.reduce((sum,x)=>sum+[...(x.contentWindow.glSet||[])].filter(g=>!g.isContextLost()).length,0)};
    });
    samples.push({label,...state});
    console.log(label,JSON.stringify(state));
    assert.equal(state.active,1);
    assert(state.frames<=2);
    assert.equal(commits,1);
  };
  const back=async(label)=>{
    await p.locator('.ah-cnav-trig').tap();
    await p.locator('.ah-cnav-petal[aria-label="聊天"]').tap();
    await p.waitForFunction(()=>document.querySelectorAll('iframe').length===1 && getComputedStyle(document.querySelector('iframe')).pointerEvents==='auto');
    await f.waitForFunction(()=>S.phTab==='chat'&&document.querySelector('#h-quota').getBoundingClientRect().width>0);
    await p.waitForTimeout(450);
    await sample(label+' → chat');
  };
  await p.waitForTimeout(1500);
  await sample('chat');
  for(let i=0;i<3;i++){
    await f.evaluate(()=>window.phSubSwitch('set'));
    await p.locator('.ah-cnav-trig').waitFor();
    await p.waitForTimeout(650);
    await sample('settings');
    await back('settings');
    for(const tab of ['roam','space','chat']){
      await f.evaluate(t=>window.phSubSwitch(t),tab);
      await f.waitForFunction(t=>S.phTab===t,tab);
      await p.waitForTimeout(950);
      assert.deepEqual(await f.evaluate(()=>window.DP.glBad||[]),[]);
      await sample(tab);
      if(process.env.FALL_REVIEW_PATH&&i===1) await p.screenshot({path:process.env.FALL_REVIEW_PATH+'/'+tab+'-stress.png'});
    }
    await f.evaluate(()=>window.PGY_HOST_BRIDGE.openRoute('diary',{openStandaloneStage:true}));
    await p.locator('.ah-cnav-trig').waitFor();
    await p.waitForTimeout(650);
    await sample('diary');
    await back('diary');
  }
  const returns=samples.filter(s=>s.label.endsWith('→ chat'));
  assert(returns.every(s=>s.gl<=returns[1].gl+1),'WebGL context count grew on return');
  console.log({commits,failures});
  assert.deepEqual(failures,[]);
} finally {await browser.close()}
