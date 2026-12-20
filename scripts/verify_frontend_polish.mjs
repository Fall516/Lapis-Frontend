import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.env.FALL_FRONTEND_TEST_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });
const results = [];

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

try {
  const classicSettings = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  const settingsResponse = await classicSettings.goto(new URL('/?shell=classic&page=settings', baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert(settingsResponse?.ok(), `Classic settings failed to load: ${settingsResponse?.status()}`);
  await classicSettings.waitForSelector('[data-settings-shell-switch="abyssal_v2"]', { timeout: 30000 });
  await classicSettings.waitForTimeout(500);
  const switchPosition = await classicSettings.locator('[data-settings-shell-switch="abyssal_v2"]').evaluate((node) => {
    const parent = node.parentElement;
    const footer = parent?.querySelector('.font-mono')?.closest('.text-center');
    const previous = node.previousElementSibling;
    return {
      followsMaintenance: !!previous && previous.textContent?.includes('维护与诊断'),
      beforeBuildFooter: !!footer && node.compareDocumentPosition(footer) === Node.DOCUMENT_POSITION_FOLLOWING,
      parentClass: parent?.className,
    };
  });
  results.push({ check: 'classic shell switch follows maintenance card', ...switchPosition });
  assert(switchPosition.followsMaintenance, 'Classic settings shell switch must follow the maintenance and diagnostics card');
  await classicSettings.close();

  const diary = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  const diaryResponse = await diary.goto(new URL('/abyssal/stages/diary_stage.html', baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert(diaryResponse?.ok(), `Diary stage failed to load: ${diaryResponse?.status()}`);
  await diary.waitForFunction(() => typeof window.DP?.read === 'function' && Boolean(window.BOOK?.W), { timeout: 30000 });
  await diary.evaluate(() => window.DP.read(''));
  await diary.waitForTimeout(700);
  const headerRects = await diary.evaluate(() => {
    const rect = (selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return { back: rect('#rBack'), masthead: rect('#f1aMasthead .f1a-mast-kicker'), hasDuplicateTitle: !!document.querySelector('#f1aMasthead .f1a-mast-title') };
  });
  results.push({ check: 'diary back control and masthead do not overlap', ...headerRects });
  assert(!headerRects.hasDuplicateTitle, 'Diary reading view should omit the extra script heading');
  assert(!overlaps(headerRects.back, headerRects.masthead), `Diary back control overlaps the decorative English masthead: ${JSON.stringify(headerRects)}`);
  await diary.close();

  const compact = await browser.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await compact.addInitScript(() => {
    localStorage.setItem('pgy-compact-ui-preferences-v1', JSON.stringify({ compactBottomNav: true }));
  });
  const chatResponse = await compact.goto(new URL('/?shell=classic&page=chat', baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert(chatResponse?.ok(), `Classic chat failed to load: ${chatResponse?.status()}`);
  const trigger = compact.locator('.compact-nav-trigger');
  await trigger.waitFor({ state: 'visible', timeout: 30000 });
  await compact.waitForTimeout(700);
  const target = await trigger.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const nav = el.closest('nav');
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      buttonPointerEvents: getComputedStyle(el).pointerEvents,
      navPointerEvents: nav ? getComputedStyle(nav).pointerEvents : null,
      hitClass: typeof hit?.className === 'string' ? hit.className : hit?.tagName,
      hitIsTrigger: hit === el || el.contains(hit),
    };
  });
  results.push({ check: 'compact floating button receives touches', ...target });
  assert.equal(target.buttonPointerEvents, 'auto', 'Floating button must explicitly receive pointer events');
  assert.equal(target.navPointerEvents, 'auto', 'Floating button container must explicitly receive pointer events');
  assert(target.hitIsTrigger, `Floating button is covered at rest: ${JSON.stringify(target)}`);

  for (let cycle = 0; cycle < 3; cycle += 1) {
    const rect = await trigger.boundingBox();
    assert(rect, 'Floating button has no hit target');
    await compact.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await compact.waitForFunction(() => document.querySelector('.compact-nav-trigger')?.getAttribute('aria-expanded') === 'true', { timeout: 5000 });
    const opened = await compact.evaluate(() => ({ petals: document.querySelectorAll('.compact-nav-petal').length, overlay: Boolean(document.querySelector('.compact-nav-screen-overlay')) }));
    assert(opened.petals === 7, `Expected seven floating-navigation petals, received ${opened.petals}`);
    assert(opened.overlay, 'Expanded floating navigation must install its outside-tap close layer');
    await compact.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await compact.waitForFunction(() => document.querySelector('.compact-nav-trigger')?.getAttribute('aria-expanded') === 'false', { timeout: 5000 });
    await compact.waitForFunction(() => !document.documentElement.classList.contains('compact-nav-open') && !document.querySelector('.compact-nav-screen-overlay'), { timeout: 5000 });
  }
  results.push({ check: 'compact floating navigation opens and closes repeatedly', cycles: 3, passed: true });
  await compact.close();

  console.log(JSON.stringify({ results, verdict: 'PASS' }, null, 2));
} finally {
  await browser.close();
}
