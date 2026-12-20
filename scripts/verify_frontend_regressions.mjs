import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.env.FALL_FRONTEND_TEST_URL || 'http://127.0.0.1:5173';
const browserChannel = process.env.FALL_BROWSER_CHANNEL?.trim();
const browser = await chromium.launch({ headless: true, ...(browserChannel ? { channel: browserChannel } : {}) });
const results = [];

try {
  const classic = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  const response = await classic.goto(`${baseUrl}/?shell=classic&page=chat`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert(response?.ok(), `Classic chat failed to load: ${response?.status()}`);
  await classic.waitForSelector('.chat-drawer-layer > .absolute.inset-0', { state: 'attached', timeout: 30000 });
  await classic.waitForTimeout(1200);

  const closedBackdrop = await classic.locator('.chat-drawer-layer > .absolute.inset-0').evaluateAll(nodes => nodes.map((node) => {
    const style = getComputedStyle(node);
    return { visibility: style.visibility, opacity: style.opacity, filter: style.backdropFilter, webkitFilter: style.webkitBackdropFilter, pointerEvents: style.pointerEvents };
  }));
  results.push({ check: 'classic closed drawer scrims', state: closedBackdrop });
  assert.equal(closedBackdrop.length, 2, 'Expected both chat drawer scrims');
  assert(closedBackdrop.every(({ visibility, opacity, pointerEvents }) => visibility === 'hidden' && Number(opacity) === 0 && pointerEvents === 'none'),
    'Closed drawer scrims must be visually transparent and not intercept input');

  await classic.getByRole('button', { name: '选择聊天对象' }).click();
  await classic.waitForFunction(() => !document.querySelector('.chat-drawer-layer')?.classList.contains('pointer-events-none'));
  await classic.locator('.chat-drawer-layer').first().locator(':scope > .absolute.inset-0').click({ position: { x: 350, y: 400 } });
  await classic.waitForFunction(() => document.querySelector('.chat-drawer-layer')?.classList.contains('pointer-events-none'));
  await classic.waitForTimeout(260);
  const closedAfterTap = await classic.locator('.chat-drawer-layer > .absolute.inset-0').evaluateAll(nodes => nodes.every(node => {
    const style = getComputedStyle(node);
    return Number(style.opacity) === 0 && style.pointerEvents === 'none';
  }));
  assert(closedAfterTap, 'Closing the drawer must restore a transparent, non-interactive backdrop');
  results.push({ check: 'drawer close restores clear surface', passed: true });

  const classicTopbar = await classic.evaluate(() => {
    const bar = document.querySelector('.chat-topbar');
    const bg = bar?.querySelector('[data-theme-bg-layer="chat-bar-top"]');
    const text = bar?.querySelector('.relative.z-\\[1\\]');
    const barStyle = bar ? getComputedStyle(bar) : null;
    const bgStyle = bg ? getComputedStyle(bg) : null;
    const textStyle = text ? getComputedStyle(text) : null;
    return {
      barFilter: barStyle?.filter || 'none',
      barBackdrop: barStyle?.backdropFilter || 'none',
      hasBackground: Boolean(bg),
      bgZ: bgStyle?.zIndex || 'auto',
      textZ: textStyle?.zIndex || 'auto',
    };
  });
  results.push({ check: 'classic topbar background stays below clear controls', state: classicTopbar });
  assert.equal(classicTopbar.barFilter, 'none', 'Classic topbar must not filter its own text');
  assert.equal(classicTopbar.barBackdrop, 'none', 'Classic topbar must not retain a full-surface backdrop filter');
  if (classicTopbar.hasBackground) assert.equal(classicTopbar.bgZ, '-1', 'Classic topbar background layer must stay behind controls');
  assert.equal(classicTopbar.textZ, '1', 'Classic topbar controls must stay above the background layer');
  await classic.close();

  const lapis = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  const lapisResponse = await lapis.goto(`${baseUrl}/?shell=abyssal&page=roaming`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert(lapisResponse?.ok(), `Lapis entry failed to load: ${lapisResponse?.status()}`);
  await lapis.waitForFunction(() => {
    const frame = [...document.querySelectorAll('iframe')].find(node => node.src.startsWith('blob:'));
    return typeof window.__FALL_SET_PAGE__ === 'function' && !!frame?.contentWindow?.DP?.ready;
  }, null, { timeout: 90000 });
  const parentState = await lapis.evaluate(() => ({ page: window.__FALL_APP_STORE__?.getState?.()?.currentPage, shell: window.__FALL_APP_STORE__?.getState?.()?.uiShellMode }));
  const frame = lapis.frames().find(candidate => candidate.url().startsWith('blob:'));
  assert(frame, 'Lapis main stage iframe was not created');
  await frame.waitForFunction(() => window.S?.phTab === 'roam', null, { timeout: 15000 });
  const frameState = await frame.evaluate(() => ({
    tab: window.S?.phTab ?? null,
    mode: window.S?.mode ?? null,
    hasRoamView: document.body.innerText.includes('Wandering'),
    waterLevel: Number.isFinite(window.SUB?.engine?.state?.roamWaterLevel) ? window.SUB.engine.state.roamWaterLevel : null,
  }));
  results.push({ check: 'Lapis initial roaming route', parentState, frameState });
  assert.equal(parentState.page, 'roaming', 'Lapis store did not accept the roaming route');
  assert.equal(frameState.tab, 'roam', 'Lapis stage did not switch to its roaming view');
  assert(frameState.hasRoamView, 'Lapis roaming content is missing');
  const earDynamics = await frame.evaluate(async () => {
    if (!window.PET || !window.DP?.tickle) return { supported: false };
    window.PET.ear[0] = 0.12;
    window.PET.ear[1] = -0.12;
    window.PET.earV[0] = 5;
    window.PET.earV[1] = -5;
    window.PET.earV[2] = 8;
    window.PET.earV[3] = -8;
    window.DP.tickle();
    let maxFlap = 0;
    let maxPerk = 0;
    for (let i = 0; i < 90; i++) {
      await new Promise(requestAnimationFrame);
      maxFlap = Math.max(maxFlap, Math.abs(window.PET.ear[0]), Math.abs(window.PET.ear[1]));
      maxPerk = Math.max(maxPerk, Math.abs(window.PET.ear[2]), Math.abs(window.PET.ear[3]));
    }
    return { supported: true, maxFlap, maxPerk, shaderErrors: window.DP.glBad || [] };
  });
  results.push({ check: 'Lapis octopus ear motion remains bounded during repeated animation', earDynamics });
  assert(earDynamics.supported, 'Lapis octopus dynamics are unavailable');
  assert(earDynamics.maxFlap <= 0.1401, 'Octopus ear flap angle exceeded the safe range');
  assert(earDynamics.maxPerk <= 0.1801, 'Octopus ear perk angle exceeded the safe range');
  assert.equal(earDynamics.shaderErrors.length, 0, 'Lapis WebGL shader errors occurred');
  await frame.evaluate(() => window.PGY_HOST_BRIDGE.openRoute('doi', { openStandaloneStage: true }));
  await lapis.waitForFunction(() => document.querySelector('[data-stage-portal-veil]')?.getAttribute('aria-hidden') === 'false', null, { timeout: 30000 });
  const portalState = await lapis.evaluate(() => {
    const veil = document.querySelector('[data-stage-portal-veil]');
    const content = veil?.querySelector('div.relative');
    const orb = document.querySelector('[data-pgy-persistent-twinstar]');
    const trigger = orb?.querySelector('.ah-cnav-trig');
    const vr = veil?.getBoundingClientRect();
    const cr = content?.getBoundingClientRect();
    const or = trigger?.getBoundingClientRect();
    const hit = or ? document.elementFromPoint(or.left + or.width / 2, or.top + or.height / 2) : null;
    return {
      visible: veil?.getAttribute('aria-hidden') === 'false',
      portalParentIsBody: veil?.parentElement === document.body,
      veilZ: Number.parseInt(veil ? getComputedStyle(veil).zIndex : '0', 10),
      veilOpacity: veil ? getComputedStyle(veil).opacity : '0',
      veilPointerEvents: veil ? getComputedStyle(veil).pointerEvents : 'none',
      orbZ: Number.parseInt(orb ? getComputedStyle(orb).zIndex : '0', 10),
      fullViewport: !!vr && vr.x === 0 && vr.y === 0 && Math.round(vr.width) === innerWidth && Math.round(vr.height) === innerHeight,
      centered: !!cr && Math.abs(cr.x + cr.width / 2 - innerWidth / 2) <= 1 && Math.abs(cr.y + cr.height / 2 - innerHeight / 2 + 14) <= 1,
      coversOrb: !trigger || (!!hit && !!veil?.contains(hit)),
    };
  });
  results.push({ check: 'Lapis standalone transition sits above center and covers the floating orb', portalState });
  assert(portalState.visible, 'Standalone transition veil did not appear');
  assert(portalState.portalParentIsBody, 'Standalone transition veil must render in the top-level body stacking context');
  assert(portalState.fullViewport, 'Standalone transition veil must cover the full viewport');
  assert(portalState.centered, 'Standalone transition title must sit slightly above center');
  assert(portalState.veilZ > portalState.orbZ, 'Standalone transition veil must layer above the floating orb');
  assert.equal(portalState.veilOpacity, '1', 'Standalone transition veil must be fully opaque while loading');
  assert.equal(portalState.veilPointerEvents, 'auto', 'Standalone transition veil must block input while loading');
  if (portalState.orbZ > 0) assert(portalState.coversOrb, 'The floating orb must not remain interactive above the transition veil');
  await lapis.waitForFunction(() => {
    const veil = document.querySelector('[data-stage-portal-veil]');
    return veil?.getAttribute('aria-hidden') === 'true' && getComputedStyle(veil).opacity === '0';
  }, null, { timeout: 30000 });
  await lapis.waitForTimeout(250);
  const hiddenVeil = await lapis.locator('[data-stage-portal-veil]').evaluate(node => ({ opacity: getComputedStyle(node).opacity, pointerEvents: getComputedStyle(node).pointerEvents }));
  assert.equal(hiddenVeil.opacity, '0', 'Transition veil must clear after the stage is ready');
  assert.equal(hiddenVeil.pointerEvents, 'none', 'Transition veil must stop blocking input after the stage is ready');
  results.push({ check: 'standalone transition veil clears after stage load', passed: true });
  assert(frameState.waterLevel === null || frameState.waterLevel >= 0.6, `Idle Lapis roaming landmarks remain in the dark silhouette stage: ${frameState.waterLevel}`);
  await lapis.close();

  console.log(JSON.stringify({ results, verdict: 'PASS' }, null, 2));
} finally {
  await browser.close();
}
