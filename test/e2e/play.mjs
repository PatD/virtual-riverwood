// A robot plays the built village in a real browser: it walks, flies, enters a
// shop, opens the journal, takes a photograph and changes a setting, then does
// the basics again on a phone. Any error in the page fails the run.
//
//   npm run build && npm run e2e            both
//   npm run e2e -- desktop                  just one of them
//   URL=https://... npm run e2e             against a site that is already up
//
// The browser draws without a graphics card, which can take seconds a frame, so
// the picture is small and drawn only now and then while the game runs on.
// Every step waits for a result rather than for a time.
import { mkdirSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { preview } from 'vite';

const WAIT = 180_000;
const SHOTS = 'test-results';
let step = '';

async function until(page, what, fn, arg) {
  try { await Promise.race([page.waitForFunction(fn, arg, { timeout: WAIT, polling: 200 }), page.waitForEvent('pageerror', { timeout: 0 }).then((e) => { throw e; })]); } catch (e) {
    throw new Error(/Timeout/.test(e.message) ? `gave up waiting until ${what}` : e.message);
  }
}
/** Draw a frame about once every two seconds; the rest of the game keeps its pace. */
const drawSeldom = () => {
  const { renderer } = riverwood, draw = renderer.render;
  const seen = window.robot = { frames: 0, draws: [] };
  (function count() { seen.frames++; requestAnimationFrame(count); })();
  let from = -Infinity, done = -Infinity;
  renderer.render = (...a) => {
    const now = performance.now();
    if (now - done > 2000) from = now;
    else if (now - from > 50) return; // not part of the frame being drawn
    draw.apply(renderer, a);
    done = performance.now();
    seen.draws.push(Math.round(done - now));
  };
};
const where = (page) => page.evaluate(() => riverwood.player.pos.toArray());
/** What the page was up to when a step got stuck. */
const state = (page) => Promise.race([
  page.evaluate(() => {
    const { player, controls, renderer } = riverwood;
    return JSON.stringify({ ...robot, locked: document.pointerLockElement?.id, active: player.active, held: controls.held, at: player.pos.toArray(), moving: player.vel.toArray(), programs: renderer.info.programs.length, clock: Math.round(performance.now()) });
  }).catch((e) => e.message),
  new Promise((r) => { setTimeout(r, 15_000, 'the page does not answer'); }),
]);
const movedFrom = ([from, d]) => Math.hypot(riverwood.player.pos.x - from[0], riverwood.player.pos.z - from[2]) > d;

const desktop = [
  ['walks', async (page) => {
    await page.click('#enter');
    await until(page, 'the mouse is captured', () => riverwood.player.active);
    const from = await where(page);
    await page.keyboard.down('KeyS');
    await until(page, 'they have walked two metres', movedFrom, [from, 2]);
    await page.keyboard.up('KeyS');
  }],
  ['looks around', async (page) => {
    const yaw = await page.evaluate(() => riverwood.player.yaw);
    // A captured mouse only reports how far it moved, which a robot's never does.
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 60, movementY: 0, bubbles: true })));
    await until(page, 'the view has turned', (y) => Math.abs(riverwood.player.yaw - y) > 0.02, yaw);
  }],
  ['flies as a raven and lands', async (page) => {
    await page.keyboard.press('KeyR');
    await until(page, 'they are flying', () => riverwood.player.flying);
    const from = await where(page);
    await page.keyboard.down('KeyW');
    await until(page, 'they have flown twenty metres', movedFrom, [from, 20]);
    await page.keyboard.up('KeyW');
    await page.keyboard.press('KeyR');
    await until(page, 'they have landed', () => !riverwood.player.flying);
  }],
  ['enters a shop and leaves', async (page) => {
    const title = await page.evaluate(() => {
      const { village, doors, atmosphere, player } = riverwood;
      atmosphere.hour = 12;
      const home = village.homes.find((h) => doors.info(h)?.shop);
      const p = doors.exitPose(home);
      const [cx, cy] = home.building.c, d = Math.hypot(p.x - cx, p.y - cy); // a step back from the door
      player.placeAt(p.x + ((p.x - cx) / d) * 1.4, p.y + ((p.y - cy) / d) * 1.4, p.facing + Math.PI);
      return doors.info(home).title;
    });
    await until(page, 'the door offers to open', () => document.getElementById('prompt').textContent.includes('Enter'));
    await page.keyboard.press('KeyE');
    await until(page, `they are inside ${title}`, (t) => riverwood.inside?.info.title === t, title);
    // The door does nothing until the whiteout has cleared, so keep trying it.
    await until(page, 'they are outdoors again', () => { riverwood.goOutside(); return !riverwood.inside; });
    await page.waitForTimeout(1000);
  }],
  ['finds the shop in the journal', async (page) => {
    await page.keyboard.press('KeyJ');
    await until(page, 'the journal opens', () => riverwood.panel.name === 'journal');
    if (!/Shops visited\s*1 of/i.test(await page.innerText('#panel'))) throw new Error('the shop is not in the journal');
    await page.keyboard.press('KeyJ');
    await until(page, 'the journal closes and the walk goes on', () => !riverwood.panel.open && riverwood.player.active);
  }],
  ['takes a photograph', async (page) => {
    await page.keyboard.press('KeyP');
    await until(page, 'the camera is up', () => riverwood.photo.active);
    await page.mouse.down();
    await page.mouse.up();
    await until(page, 'the postcard is printed', () => riverwood.panel.name === 'photo-print');
    await page.click('#panel button:has-text("Put the camera away")');
    await until(page, 'the camera is away', () => !riverwood.photo.active && !riverwood.panel.open && riverwood.player.active);
  }],
  ['changes a setting', async (page) => {
    await page.evaluate(() => document.exitPointerLock());
    await until(page, 'the pause screen shows', () => !document.getElementById('title').classList.contains('hidden'));
    await page.click('#open-settings');
    await page.click('#panel >> text=Balanced');
    await page.click('#panel button:has-text("Done")');
    await until(page, 'the choice is saved', () => JSON.parse(localStorage['riverwood.settings']).quality === 'balanced');
  }],
];

const phone = [
  ['walks with a thumb', async (page) => {
    await page.tap('#enter');
    await until(page, 'the buttons show', () => !document.getElementById('touch').hidden);
    const from = await where(page);
    // A thumb held on the left of the screen, dragged down to walk backward.
    const cdp = await page.context().newCDPSession(page);
    const thumb = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 90, y }] : [] });
    await thumb('touchStart', 180);
    await thumb('touchMove', 250);
    await until(page, 'they have walked two metres', movedFrom, [from, 2]);
    await thumb('touchEnd');
  }],
  ['travels by tapping the map', async (page) => {
    await page.tap('[data-act="map"]');
    await until(page, 'the map opens', () => riverwood.hud.mapOpen && document.getElementById('touch').classList.contains('through'));
    const from = await where(page);
    const at = await page.evaluate(() => {
      const { hud, player } = riverwood, box = document.getElementById('map').getBoundingClientRect();
      // The farthest waystone that no button covers.
      const far = hud.waystones.map((w, i) => ({ d: Math.hypot(w.stone[0] - player.pos.x, w.stone[1] + player.pos.z), p: hud.stoneScreen[i] }))
        .map(({ d, p }) => ({ d, x: box.left + p[0], y: box.top + p[1] }))
        .filter(({ x, y }) => document.elementFromPoint(x, y)?.id === 'map').sort((a, b) => b.d - a.d)[0];
      return far;
    });
    if (!at) throw new Error('no waystone on the map can be tapped');
    await page.touchscreen.tap(at.x, at.y);
    await until(page, 'they have arrived', movedFrom, [from, 50]);
    await until(page, 'the map has closed', () => !riverwood.hud.mapOpen);
  }],
  ['rides a carriage', async (page) => {
    await page.evaluate(() => {
      const { rides, board } = riverwood, c = rides.carriages.list.find((k) => k.track);
      board({ kind: 'carriage', type: c.type, c, who: c.driver });
    });
    await page.tap('#dialog.show button >> nth=0', { timeout: WAIT });
    await until(page, 'the driver has a destination', () => !!riverwood.rides.now?.c.bound);
  }],
  ['opens the menu', async (page) => {
    await page.tap('[data-act="menu"]');
    await page.tap('#open-journal');
    await until(page, 'the journal opens', () => riverwood.panel.name === 'journal');
  }],
];

async function play(browser, url, name, steps, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route('**/api.open-meteo.com/**', (r) => r.abort()); // no real weather: every run is alike
  // Without a graphics card the browser sometimes stops asking for frames for
  // minutes on end, so the game is given a clock of its own.
  await page.addInitScript(() => { window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16); window.cancelAnimationFrame = clearTimeout; });
  await page.addInitScript(() => { localStorage['riverwood.settings'] ||= JSON.stringify({ quality: 'fast' }); });
  try {
    step = 'loads';
    await page.goto(url);
    await until(page, 'the village is ready', () => window.riverwood && !document.getElementById('enter').disabled);
    await page.evaluate(drawSeldom);
    console.log(`✓ ${name}: ${step}`);
    for (const [title, fn] of steps) {
      step = title;
      await fn(page);
      if (errors.length) throw new Error(`the page reported an error:\n${errors.join('\n')}`);
      console.log(`✓ ${name}: ${title}`);
    }
    return true;
  } catch (e) {
    console.error(`✗ ${name}: ${step}\n  ${e.message}${errors.length ? `\n  In the page: ${errors.join('\n')}` : ''}`);
    console.error(`  State: ${await state(page)}`);
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 30_000 }).catch(() => {});
    return false;
  } finally { await context.close(); }
}

const only = process.argv[2];
const server = process.env.URL ? null : await preview({ preview: { port: 4180, strictPort: false }, logLevel: 'error' });
const url = process.env.URL || server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const { defaultBrowserType, ...iphone } = devices['iPhone 14 landscape'];
let ok = true;
if (only !== 'phone') ok = (await play(browser, url, 'desktop', desktop, { viewport: { width: 640, height: 360 } })) && ok;
if (only !== 'desktop') ok = (await play(browser, url, 'phone', phone, { ...iphone, deviceScaleFactor: 1 })) && ok;
await browser.close();
await server?.close();
process.exit(ok ? 0 : 1);
