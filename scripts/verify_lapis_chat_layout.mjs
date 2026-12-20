import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.FALL_FRONTEND_TEST_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };
try {
  for (const scenario of [
    { name: 'reserved-standalone', height: 812, top: 0, standalone: true },
    { name: 'full-standalone', height: 874, top: 62, standalone: true },
    { name: 'browser-tab', height: 760, top: 0, standalone: false },
  ]) {
    const page = await browser.newPage({
      viewport: { width: 402, height: scenario.height },
      screen: { width: 402, height: 874 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    });
    await page.addInitScript(value => Object.defineProperty(navigator, 'standalone', { configurable: true, value }), scenario.standalone);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: scenario.top, bottom: 34 } });
    await page.goto(`${base}/?shell=abyssal&page=chat`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(frame => frame.contentWindow?.DP?.ready), null, { timeout: 60000 });
    await page.waitForTimeout(250);

    const result = await page.evaluate(() => {
      const frame = [...document.querySelectorAll('iframe')].find(item => item.contentWindow?.DP?.ready);
      const doc = frame.contentDocument;
      const box = selector => {
        const element = doc.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height, centerY: (rect.top + rect.bottom) / 2, display: style.display };
      };
      const union = selectors => {
        const boxes = selectors.map(box).filter(Boolean);
        if (!boxes.length) return null;
        const top = Math.min(...boxes.map(item => item.top));
        const bottom = Math.max(...boxes.map(item => item.bottom));
        return { top, bottom, centerY: (top + bottom) / 2, height: bottom - top };
      };
      const phone = box('#phone');
      const header = box('#hd');
      const profile = union(['#h-av', '#h-name']);
      const controls = union(['#h-quota', '#h-think', '#h-search', '#h-set']);
      const root = document.querySelector('.app-shell') || document.querySelector('#root') || document.body;
      const rootRect = root.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();
      return {
        viewport: { innerHeight, visualHeight: visualViewport?.height ?? null, scrollHeight: document.documentElement.scrollHeight },
        root: { top: rootRect.top, bottom: rootRect.bottom, height: rootRect.height, background: getComputedStyle(root).backgroundColor },
        frame: { top: frameRect.top, bottom: frameRect.bottom, height: frameRect.height, innerHeight: frame.contentWindow.innerHeight, background: getComputedStyle(frame.contentDocument.body).backgroundColor },
        phone, header, profile, controls,
        centers: { profile: profile?.centerY, controls: controls?.centerY, delta: profile && controls ? profile.centerY - controls.centerY : null },
        bottomGap: innerHeight - frameRect.bottom,
      };
    });
    console.log(`${scenario.name} ${JSON.stringify(result)}`);
    check(result.centers.delta !== null && Math.abs(result.centers.delta) <= 0.5,
      `${scenario.name}: left profile and right controls are not vertically aligned`);
    check(Math.abs(result.bottomGap) <= 2,
      `${scenario.name}: iframe leaves ${result.bottomGap}px at viewport bottom`);
    check(Math.abs(result.phone.bottom - scenario.height) <= 2,
      `${scenario.name}: scene surface leaves ${scenario.height - result.phone.bottom}px at viewport bottom`);
    if (process.env.FALL_SHOTS) await page.screenshot({ path: `${process.env.FALL_SHOTS}/${scenario.name}.png` });
    await page.close();
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
