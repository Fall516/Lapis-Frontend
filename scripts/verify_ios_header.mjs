import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

// A Home Screen app can have a smaller viewport with no CSS top inset, or a
// full-height viewport with an inset. Desktop engines cannot render UIKit blur.
const base = process.env.FALL_FRONTEND_TEST_URL || 'http://127.0.0.1:4173';
const engine = process.env.FALL_ENGINE === 'webkit' ? webkit : chromium;
const browser = await engine.launch();
const failed = [];
const check = (ok, message) => { if (!ok) failed.push(message); };
try {
  for (const [label, height, top, standalone] of [
    ['reserved', 812, 0, true],
    ...(engine === chromium ? [['full', 874, 62, true]] : []),
    ['tab', 760, 0, false],
  ]) {
    const page = await browser.newPage({viewport: {width: 402, height}, screen: {width: 402, height: 874},
      deviceScaleFactor: 3, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
    await page.addInitScript(flag => Object.defineProperty(navigator, 'standalone', {value: flag}), standalone);
    if (engine === chromium) {
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setSafeAreaInsetsOverride', {insets:{top, bottom:34}});
    }
    await page.goto(`${base}/?shell=abyssal&page=chat`, {waitUntil:'domcontentloaded', timeout:60000});
    for (const [step, shell] of [['new','abyssal_v2'], ['old','classic_v1'], ['again','abyssal_v2'], ['back','classic_v1']]) {
      if (step !== 'new') await page.evaluate(mode => window.__FALL_APP_STORE__.getState().setUiShellMode(mode), shell);
      await page.waitForFunction(mode => document.documentElement.dataset.uiShell === mode &&
        (mode === 'classic_v1' ? document.querySelector('.chat-topbar') :
          [...document.querySelectorAll('iframe')].some(f => f.contentWindow?.DP?.ready)), shell, {timeout:60000});
      await page.waitForTimeout(850);
      const info = await page.evaluate(() => {
        const frame = [...document.querySelectorAll('iframe')].find(f => f.contentWindow?.DP?.ready);
        const doc = frame?.contentDocument || document;
        const bar = doc.querySelector(frame ? '#hd' : '.chat-topbar');
        const control = bar.querySelector(frame ? '#h-av' : 'button');
        const rgb = el => getComputedStyle(el).backgroundColor;
        const probe = document.createElement('div');
        probe.style.backgroundColor = document.querySelector('meta[name=theme-color]').content;
        document.body.append(probe);
        const theme = rgb(probe);
        probe.remove();
        const nav = doc.querySelector('.nav-orb');
        const composer = doc.querySelector('.chat-composer-editor');
        return {theme, html:rgb(document.documentElement), body:rgb(document.body), header:rgb(bar),
          statusStyle: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content') ?? null,
          headerImage: getComputedStyle(bar).backgroundImage,
          controlTop: control.getBoundingClientRect().top, barY:bar.getBoundingClientRect().top,
          bottom:(frame || document.querySelector('.app-shell')).getBoundingClientRect().bottom,
          filter:getComputedStyle(bar).filter, backdrop:getComputedStyle(bar).backdropFilter || 'none',
          gap: nav && composer ? nav.getBoundingClientRect().top - composer.getBoundingClientRect().bottom : null};
      });
      const key = `${label}-${step}`;
      console.log(key, JSON.stringify(info));
      const expectedStatus = standalone && shell === 'abyssal_v2' ? 'black-translucent' : standalone && info.body === 'rgb(36, 36, 36)' ? 'black' : 'default';
      if (standalone) check(info.statusStyle === expectedStatus, `${key} iOS status style mismatch`);
      if (standalone && shell === 'abyssal_v2') {
        check(info.body === info.theme, `${key} status-area/body color mismatch`);
        check(info.header !== 'rgb(3, 5, 10)' && info.headerImage.includes('linear-gradient'), `${key} Lapis header must have a soft tinted gradient`);
      }
      if (standalone && shell === 'classic_v1') {
        check(info.header === info.theme, `${key} status-area/Classic header color mismatch`);
        check(info.html === info.theme && info.body === info.theme,
          `${key} status-area/Classic safe-area canvas color mismatch`);
      }
      if (standalone) check(info.controlTop >= top && info.controlTop <= top + 28, `${key} unsafe or duplicate spacing`);
      check(Math.abs(info.barY) < 1 && Math.abs(info.bottom-height) < 1, `${key} viewport gap`);
      check(info.filter === 'none' && info.backdrop === 'none', `${key} web blur`);
      if (info.gap != null) check(info.gap >= 4 && info.gap <= 10, `${key} composer gap`);
      if (process.env.FALL_SHOTS) await page.screenshot({path:`${process.env.FALL_SHOTS}/${key}.png`});
    }
    if (standalone) {
      await page.evaluate(() => {
        const store = window.__FALL_APP_STORE__.getState();
        store.setUiShellMode('classic_v1');
        store.setDarkMode('dark');
      });
      await page.waitForFunction(() => document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.content === 'black');
      const darkStyle = await page.evaluate(() => document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.content);
      check(darkStyle === 'black', `${label}-classic-dark iOS status style mismatch`);
      console.log(`${label}-classic-dark`, JSON.stringify({statusStyle: darkStyle}));
    }
    await page.close();
  }
  assert.deepEqual(failed, []);
} finally { await browser.close(); }
