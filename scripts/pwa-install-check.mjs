import pkg from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const base = process.env.BASE_URL || 'http://localhost:3000';
const SHOTS = '/home/z/my-project/download/pwa-install';
const UA_HUAWEI =
  'Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/5.1.2.31 Mobile HuaweiBrowser/5.1.2.31 Mobile';
const UA_CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

const results = [];
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}: ${name}${extra ? ' — ' + extra : ''}`);
  return cond;
};

const browser = await chromium.launch();

// ============ CONTEXT A: Huawei HarmonyOS NEXT (HuaweiBrowser, no BIP) ============
{
  const ctx = await browser.newContext({
    userAgent: UA_HUAWEI,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 300)));

  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  // no beforeinstallprompt on Huawei → manual banner must appear after ~3.5s
  await page.waitForTimeout(6500);

  const banner = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button')).map((b) => b.textContent.trim());
    return {
      hasHowTo: btns.includes('How to install'),
      hasNotNow: btns.includes('Not now'),
      hasTitle: document.body.textContent.includes('App-ka Install Goofa!'),
    };
  });
  ok('A1: Huawei UA shows manual banner (no BIP needed)', banner.hasHowTo && banner.hasNotNow && banner.hasTitle, JSON.stringify(banner));
  await page.screenshot({ path: `${SHOTS}/01-huawei-banner.png` });

  if (banner.hasHowTo) {
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === 'How to install');
      b.click();
    });
    await page.waitForTimeout(1200);
    const dlg = await page.evaluate(() => {
      const t = document.body.textContent;
      return {
        title: t.includes('Install on Huawei / HarmonyOS'),
        steps: t.includes('Add to home page') && t.includes('menu button'),
        tip: t.includes('Google Chrome'),
      };
    });
    ok('A2: Huawei instructions dialog opens with steps', dlg.title && dlg.steps, JSON.stringify(dlg));
    ok('A3: Chrome tip shown for Huawei', dlg.tip);
    await page.screenshot({ path: `${SHOTS}/02-huawei-steps.png` });

    // close dialog, dismiss banner → snooze must persist across reload
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === 'Got it');
      b && b.click();
    });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === 'Not now');
      b && b.click();
    });
    await page.waitForTimeout(800);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(6000);
    const afterReload = await page.evaluate(() =>
      Array.from(document.querySelectorAll('button')).some((b) => b.textContent.trim() === 'Not now')
    );
    ok('A4: "Not now" snooze persists across reload', !afterReload);
    const stored = await page.evaluate(() => localStorage.getItem('pwa-install-state'));
    ok('A5: snooze timestamp stored', !!stored && stored.includes('dismissedAt'), stored || 'missing');
  }
  ok('A6: no console/page errors (Huawei flow)', errors.length === 0, errors.join(' | ').slice(0, 200));
  await ctx.close();
}

// ============ CONTEXT B: Chrome Android + synthetic BIP → dismissed → fallback ============
{
  const ctx = await browser.newContext({
    userAgent: UA_CHROME_ANDROID,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await ctx.addInitScript(() => {
    let tries = 0;
    const fire = () => {
      tries += 1;
      const e = new Event('beforeinstallprompt');
      e.prompt = async () => { window.__bipPrompted = true; };
      e.userChoice = Promise.resolve({ outcome: 'dismissed' });
      window.dispatchEvent(e);
      if (tries < 15) setTimeout(fire, 800);
    };
    setTimeout(fire, 600);
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 300)));

  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(6000);

  const hasInstall = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button')).some((b) => b.textContent.trim() === 'Install')
  );
  ok('B1: BIP captured → Install button shown', hasInstall);
  await page.screenshot({ path: `${SHOTS}/03-bip-install-banner.png` });

  if (hasInstall) {
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === 'Install');
      b.click();
    });
    await page.waitForTimeout(2000);
    const fallback = await page.evaluate(() => {
      const t = document.body.textContent;
      return {
        prompted: window.__bipPrompted === true,
        dialog: t.includes('Install on Android'),
        steps: t.includes('Install app') || t.includes('Add to Home screen'),
      };
    });
    ok('B2: prompt() was invoked via button', fallback.prompted);
    ok('B3: dismissed outcome → fallback instructions dialog (THE HUAWEI BUG FIX)', fallback.dialog && fallback.steps, JSON.stringify(fallback));
    await page.screenshot({ path: `${SHOTS}/04-bip-dismiss-fallback.png` });
  }
  ok('B4: no page errors (BIP flow)', errors.length === 0, errors.join(' | ').slice(0, 200));
  await ctx.close();
}

// ============ CONTEXT C: already-installed flag → banner suppressed ============
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => {
    localStorage.setItem('pwa-install-state', JSON.stringify({ installed: true }));
  });
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(6000);
  const bannerGone = await page.evaluate(() =>
    !Array.from(document.querySelectorAll('button')).some(
      (b) => b.textContent.trim() === 'Not now' || b.textContent.trim() === 'How to install'
    )
  );
  ok('C1: installed flag suppresses banner', bannerGone);
  await ctx.close();
}

// ============ CONTEXT D: PWA plumbing (manifest fields + SW v4) ============
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const resp = await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(4000);

  const manifest = await page.evaluate(async () => {
    const r = await fetch('/manifest.json');
    return r.json();
  });
  ok('D1: manifest served with id', manifest.id === '/');
  ok('D2: display_override REMOVED (HarmonyOS minimal-ui blank-window bug)', manifest.display_override === undefined, JSON.stringify(manifest.display_override));
  ok('D3: 192+512 icons with maskable variant', manifest.icons.length === 3);

  const link = await page.evaluate(() => {
    const l = document.querySelector('link[rel="manifest"]');
    return l ? l.getAttribute('href') : null;
  });
  ok('D4: manifest linked in <head>', link === '/manifest.json', String(link));

  const appleMeta = await page.evaluate(() => {
    const modern = document.querySelector('meta[name="mobile-web-app-capable"]');
    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    const theme = document.querySelector('meta[name="theme-color"]');
    return {
      modern: modern ? modern.getAttribute('content') : null,
      appleTitle: appleTitle ? appleTitle.getAttribute('content') : null,
      theme: theme ? theme.getAttribute('content') : null,
    };
  });
  ok('D5: web-app-capable meta (mobile-web-app-capable=yes)', appleMeta.modern === 'yes', JSON.stringify(appleMeta));
  ok('D6: theme-color meta (emerald)', appleMeta.theme === '#059669', String(appleMeta.theme));

  const swInfo = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, caches: await caches.keys() };
  });
  ok('D7: SW registered', !!swInfo.scope);
  ok('D8: SW cache bumped to dhibayyuu-v4', (swInfo.caches || []).some((c) => c.includes('v4')), JSON.stringify(swInfo.caches));
  await ctx.close();
}

await browser.close();
console.log('\n===== PWA INSTALL VERIFY RESULTS =====');
results.forEach((r) => console.log('  ' + r));
const fails = results.filter((r) => r.startsWith('FAIL')).length;
console.log(`===== ${results.length - fails}/${results.length} PASSED =====`);
process.exit(fails ? 1 : 0);
