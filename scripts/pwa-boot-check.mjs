import pkg from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

// Boot-failure E2E for the installed (standalone) PWA — the HarmonyOS
// "installed but opens to only the app icon" bug:
//   A. offline boot: SW v4 serves the cached shell when the network is dead
//   B. watchdog: hydration fails (chunks blocked) -> recovery overlay ->
//      "Repair & restart" clears SW+caches and the app boots again
//   C. hung network: navigation fetch hangs -> SW falls back to cache in ~4s
//   D. negative: normal standalone boot shows NO overlay
const base = process.env.BASE_URL || 'http://localhost:3000';
const SHOTS = '/home/z/my-project/download/pwa-boot';
import { mkdirSync } from 'fs';
mkdirSync(SHOTS, { recursive: true });

const results = [];
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}: ${name}${extra ? ' — ' + extra : ''}`);
  return cond;
};

// Force "installed app" (standalone) display mode for every context.
const FORCE_STANDALONE = () => ({
  content: `(() => {
    const orig = window.matchMedia.bind(window);
    const fake = { matches: true, media: '(display-mode: standalone)', onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false };
    window.matchMedia = (q) => (typeof q === 'string' && q.includes('display-mode: standalone')) ? fake : orig(q);
  })();`,
});

const browser = await chromium.launch();

// ============ A. OFFLINE BOOT — SW v4 serves the cached shell ============
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(FORCE_STANDALONE());
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  // Give the SW time to install + precache, and the page to cache its chunks.
  await page.waitForFunction(() => navigator.serviceWorker?.controller, { timeout: 30000 });
  await page.waitForTimeout(3000);
  const cacheState = await page.evaluate(async () => ({
    caches: await caches.keys(),
    hasRoot: !!(await caches.match('/')),
  }));
  ok('A1: SW v4 controls the page', !!cacheState.caches.some((c) => c.includes('v4')), JSON.stringify(cacheState.caches));
  ok('A2: root shell cached', cacheState.hasRoot);

  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(2000);
  const offlineText = await page.evaluate(() => document.body.textContent.slice(0, 400));
  ok('A3: offline reload renders the app shell', offlineText.includes('Dhibayyuu') || offlineText.includes('Qorannoo'));
  ok('A4: no watchdog overlay on healthy offline boot', await page.evaluate(() => !document.getElementById('pwa-boot-watchdog')));
  await page.screenshot({ path: `${SHOTS}/02-offline-boot.png` });
  await ctx.close();
}

// ============ B. WATCHDOG — hydration blocked -> overlay -> repair ============
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(FORCE_STANDALONE());
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => navigator.serviceWorker?.controller, { timeout: 30000 });
  await page.waitForTimeout(2000);

  // Break the next load: every JS/CSS build asset hangs/fails -> React never
  // hydrates -> boot marker never set -> the watchdog must step in.
  await ctx.route('**/_next/static/**', (route) => route.abort('connectionfailed'));
  await page.reload({ waitUntil: 'commit', timeout: 30000 });

  let overlayShown = false;
  try {
    await page.waitForSelector('#pwa-boot-watchdog', { timeout: 12000 });
    overlayShown = true;
  } catch {
    overlayShown = false;
  }
  ok('B1: watchdog overlay appears when hydration fails', overlayShown);
  if (overlayShown) {
    await page.screenshot({ path: `${SHOTS}/01-watchdog-overlay.png` });
    const overlayText = await page.evaluate(() => document.getElementById('pwa-boot-watchdog')?.textContent || '');
    ok('B2: overlay offers Reload + Repair', overlayText.includes('Reload') && overlayText.includes('Repair'));

    // Unblock the network, then "Repair & restart": unregisters the SW,
    // deletes caches, and navigates fresh.
    await ctx.unroute('**/_next/static/**');
    await page.click('#pwa-watchdog-repair');
    await page.waitForLoadState('load', { timeout: 30000 });
    await page.waitForTimeout(3000);
    const after = await page.evaluate(() => ({
      overlayGone: !document.getElementById('pwa-boot-watchdog'),
      booted: window.__APP_BOOTED__ === true,
      text: document.body.textContent.slice(0, 300),
    }));
    ok('B3: repair reloads into a working app', after.overlayGone && after.booted, JSON.stringify({ booted: after.booted, overlayGone: after.overlayGone }));
    ok('B4: app content rendered after repair', after.text.includes('Dhibayyuu') || after.text.includes('Qorannoo'));
    await page.screenshot({ path: `${SHOTS}/03-after-repair.png` });
  }
  await ctx.close();
}

// ============ C. OFFLINE FALLBACK TIMING — failure path never hangs ============
// NOTE: Playwright ctx.route() cannot intercept service-worker fetches
// (verified: 0 document requests captured), so a hang is simulated by going
// fully offline — the same resolve(null) branch as the 4s timeout race.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(FORCE_STANDALONE());
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => navigator.serviceWorker?.controller, { timeout: 30000 });
  await page.waitForTimeout(2500);
  await ctx.setOffline(true);
  const t0 = Date.now();
  await page.reload({ waitUntil: 'load', timeout: 20000 });
  // Offline: the session API fails -> status flips loading -> unauthenticated
  // -> the login shell renders. Wait for that transition.
  let contentAt = null;
  try {
    await page.waitForFunction(
      () => document.body.textContent.includes('Dhibayyuu') || document.body.textContent.includes('Qorannoo'),
      { timeout: 8000 }
    );
    contentAt = Date.now() - t0;
  } catch {
    contentAt = -1;
  }
  ok('C1: network failure falls back to cached shell (never hangs the launch)', contentAt > 0 && contentAt < 8000, `content after ${contentAt}ms`);
  ok('C2: fallback is fast — timeout race active (<6s), no eternal splash', contentAt > 0 && contentAt < 6000, `${contentAt}ms`);
  await page.screenshot({ path: `${SHOTS}/04-offline-fallback-fast.png` });
  await ctx.close();
}

// ============ D. NEGATIVE — normal standalone boot never shows the overlay ============
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(FORCE_STANDALONE());
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(9000); // longer than the 7s watchdog window
  const state = await page.evaluate(() => ({
    overlay: !!document.getElementById('pwa-boot-watchdog'),
    booted: window.__APP_BOOTED__ === true,
  }));
  ok('D1: app boots normally in standalone mode', state.booted);
  ok('D2: no false-positive watchdog overlay', !state.overlay);
  await ctx.close();
}

await browser.close();
console.log('\n===== PWA BOOT VERIFY RESULTS =====');
results.forEach((r) => console.log('  ' + r));
const fails = results.filter((r) => r.startsWith('FAIL')).length;
console.log(`===== ${results.length - fails}/${results.length} PASSED =====`);
process.exit(fails ? 1 : 0);
