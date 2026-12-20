import { chromium } from 'playwright';

const url = process.env.FALL_STANDALONE_TEST_URL || 'http://127.0.0.1:5173/?shell=classic&page=chat';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  await page.addInitScript(() => {
    const nativeMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const result = nativeMatchMedia(query);
      if (query === '(display-mode: standalone)') {
        return new Proxy(result, { get(target, key) { return key === 'matches' ? true : Reflect.get(target, key, target); } });
      }
      return result;
    };
    Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
  });

  const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  if (!response?.ok()) throw new Error(`App entry failed: ${response?.status()}`);
  await page.waitForSelector('.app-shell', { timeout: 30000 });
  await page.waitForTimeout(2500);

  const state = await page.evaluate(() => {
    const root = document.documentElement;
    const shell = document.querySelector('.app-shell');
    const rect = shell.getBoundingClientRect();
    const settled = {
      standaloneSignal: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches,
      standaloneClass: root.classList.contains('pgy-standalone'),
      viewportHeight: innerHeight,
      appBottom: Math.round(rect.bottom),
      appHeight: Math.round(rect.height),
      rootFilter: getComputedStyle(document.querySelector('#root')).filter,
      navExpanded: root.classList.contains('compact-nav-open'),
      launchCoverPresent: Boolean(document.querySelector('#launch-cover')),
    };
    root.classList.add('compact-nav-open');
    const expandedNav = {
      rootFilter: getComputedStyle(document.querySelector('#root')).filter,
      rootTransform: getComputedStyle(document.querySelector('#root')).transform,
      composerFilter: document.querySelector('.chat-composer-overlay')
        ? getComputedStyle(document.querySelector('.chat-composer-overlay')).filter
        : 'none',
    };
    root.classList.remove('compact-nav-open');
    return { ...settled, expandedNav };
  });
  const sizing = await page.evaluate(() => {
    const rules = [];
    const collect = list => {
      for (const rule of Array.from(list || [])) {
        if (rule.selectorText && rule.style) rules.push(rule);
        if (rule.cssRules) collect(rule.cssRules);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try { collect(sheet.cssRules); } catch { /* cross-origin styles are not part of app layout */ }
    }
    const hasHeightRule = selector => rules.some(rule =>
      rule.selectorText.includes(selector) && rule.style.getPropertyValue('height').trim() === '100lvh');
    const fullHeightRules = {
      root: hasHeightRule('html.pgy-standalone:not(.kb-shrunk-world) #root'),
      appShell: hasHeightRule('html.pgy-standalone:not(.kb-shrunk-world) .app-shell'),
    };
    document.documentElement.style.setProperty('--kb-shrunk-shell-height', '500px');
    document.documentElement.classList.add('kb-shrunk-world');
    const keyboardHeights = ['html', 'body', '#root', '.app-shell'].map(selector => {
      const element = document.querySelector(selector);
      return { selector, height: element ? Math.round(element.getBoundingClientRect().height) : null };
    });
    document.documentElement.classList.remove('kb-shrunk-world');
    document.documentElement.style.removeProperty('--kb-shrunk-shell-height');
    return { fullHeightRules, keyboardHeights };
  });
  console.log(JSON.stringify({ ...state, sizing }, null, 2));
  if (!state.standaloneSignal) throw new Error('Test did not emulate iOS standalone mode');
  if (!sizing.fullHeightRules.root || !sizing.fullHeightRules.appShell) throw new Error('Standalone root and app shell must use the large viewport height');
  if (sizing.keyboardHeights.some(item => item.height !== 500)) throw new Error('Keyboard-shrunk mode does not follow its measured height');
  if (!state.standaloneClass) throw new Error('Standalone app mode was not marked before CSS layout');
  if (Math.abs(state.appBottom - state.viewportHeight) > 1) throw new Error('Standalone app shell leaves a bottom gap');
  if (state.rootFilter !== 'none' || state.navExpanded || state.launchCoverPresent) throw new Error('A full-screen blur or launch cover remains after startup');
  if (state.expandedNav.rootFilter !== 'none' || state.expandedNav.rootTransform !== 'none' || state.expandedNav.composerFilter !== 'none') {
    throw new Error('Opening compact navigation blurs or scales the full app surface');
  }
  console.log('Standalone viewport and settled-overlay regression checks passed.');
} finally {
  await browser.close();
}
