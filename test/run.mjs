import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const URL = process.env.URL || 'http://localhost:4173/';
const OUT = '/downloads';
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    '--hide-scrollbars',
    '--window-size=1280,800',
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
const consoleErrors = [];
const consoleWarnings = [];
const consoleAll = [];
page.on('console', (m) => {
  const line = `${m.type()}: ${m.text()}`;
  consoleAll.push(line);
  if (m.type() === 'error') consoleErrors.push(line);
  if (m.type() === 'warning') consoleWarnings.push(line);
});
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => consoleErrors.push('requestfailed: ' + r.url() + ' ' + (r.failure()?.errorText || '')));

await page.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await page.click('#start');
await sleep(1200);

const st = () => page.evaluate(() => window.__fps.state());

// ---------------------------------------------------------------- load
const s0 = await st();
check('page loads with no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
check('scene built (colliders + targets)', s0.colliders > 50 && s0.targets > 50, `${s0.colliders} colliders, ${s0.targets} raycast targets`);
const worldStats = await page.evaluate(() => {
  const { renderer, scene, camera } = window.__fps;
  renderer.clear();
  renderer.render(scene, camera);
  return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
});
check('world renders with real geometry', worldStats.calls > 40 && worldStats.tris > 20000, `${worldStats.calls} draw calls, ${worldStats.tris} tris`);

// ---------------------------------------------------------------- movement
await page.evaluate(() => {
  window.__fps.setPos(0, 38);
  window.__fps.look(0, 0);
  window.__fps.key('KeyW', true);
  window.__fps.advance(1.0);
  window.__fps.key('KeyW', false);
});
const m1 = await st();
check('W walks forward', m1.pos[2] < 34.2 && m1.pos[2] > 32.0, `z ${m1.pos[2].toFixed(2)} after 1s from 38`);

// strafe
await page.evaluate(() => {
  window.__fps.setPos(0, 20);
  window.__fps.look(0, 0);
  window.__fps.key('KeyD', true);
  window.__fps.advance(1.0);
  window.__fps.key('KeyD', false);
});
const m2 = await st();
check('D strafes right', m2.pos[0] > 3.2, `x ${m2.pos[0].toFixed(2)}`);

// look
await page.evaluate(() => {
  window.__fps.look(0, 0);
  window.__fps.player.input.lookX = 300;
  window.__fps.player.input.lookY = 100;
  window.__fps.advance(0.05);
});
const m3 = await st();
check('mouse look turns the camera', Math.abs(m3.yaw) > 0.3 && Math.abs(m3.pitch) > 0.1, `yaw ${m3.yaw.toFixed(2)} pitch ${m3.pitch.toFixed(2)}`);

// ---------------------------------------------------------------- jump
await page.evaluate(() => {
  window.__fps.setPos(0, 30);
  window.__fps.look(0, 0);
  window.__fps.key('Space', true);
  window.__fps.key('Space', false);
  window.__fps.advance(0.25);
});
const j1 = await st();
const groundY = await page.evaluate(() => window.__fps.world.groundHeightAt(window.__fps.player.pos.x, window.__fps.player.pos.z));
check('Space jumps', j1.pos[1] > groundY + 0.4 && !j1.onGround, `y ${j1.pos[1].toFixed(2)} vs ground ${groundY.toFixed(2)}`);
await page.evaluate(() => window.__fps.advance(1.5));
const j2 = await st();
check('lands back on the ground', j2.onGround && Math.abs(j2.pos[1] - groundY) < 0.08, `y ${j2.pos[1].toFixed(2)}`);

// ---------------------------------------------------------------- collision
await page.evaluate(() => {
  window.__fps.setPos(16, -8);
  window.__fps.look(0, 0);
  window.__fps.key('KeyW', true);
  window.__fps.advance(3.0);
  window.__fps.key('KeyW', false);
});
const c1 = await st();
check('warehouse wall stops the player', c1.pos[2] > -18.4 && c1.pos[2] < -17.6, `stopped at z ${c1.pos[2].toFixed(2)} (wall face -18.5)`);
check('camera does not clip into the wall', c1.camPos[2] > -18.45, `camera z ${c1.camPos[2].toFixed(2)}`);

// walking into the outpost door should get inside
await page.evaluate(() => {
  window.__fps.setPos(-18, -8.5);
  window.__fps.look(0, 0);
  window.__fps.key('KeyW', true);
  window.__fps.advance(2.0);
  window.__fps.key('KeyW', false);
});
const c2 = await st();
check('doorway is walkable', c2.pos[2] < -13.0, `entered to z ${c2.pos[2].toFixed(2)} (door at z -11.8)`);

// ---------------------------------------------------------------- shooting
await page.evaluate(() => {
  window.__fps.setPos(16, -8);
  window.__fps.look(0, 0);
  window.__fps.advance(0.2);
});
const before = await st();
await page.evaluate(() => {
  window.__fps.pistol.decals.forEach((d) => d.parent && d.parent.remove(d));
  window.__fps.pistol.decals.length = 0;
  window.__fps.pistol.hits = 0;
  window.__fps.pistol.shots = 0;
  window.__fps.pistol.lastFire = -99;
  window.__fps.fire();
  window.__fps.advance(0.15);
  window.__fps.stopFire();
});
const shot = await st();
const decal = await page.evaluate(() => {
  const d = window.__fps.pistol.decals[window.__fps.pistol.decals.length - 1];
  return d ? d.position.toArray() : null;
});
check('left click fires a round', shot.shots === 1 && shot.mag === 11, `shots ${shot.shots}, mag ${shot.mag}`);
check('bullet registers a hit', shot.hits === 1, `hits ${shot.hits}`);
check(
  'impact lands where the crosshair points',
  decal && Math.abs(decal[0] - 16) < 0.25 && Math.abs(decal[2] + 18.5) < 0.6,
  decal ? `decal at ${decal.map((v) => v.toFixed(2)).join(', ')}` : 'no decal'
);

// fire rate + ammo
await page.evaluate(() => {
  for (let i = 0; i < 5; i++) {
    window.__fps.pistol.lastFire = -99;
    window.__fps.fire();
    window.__fps.advance(0.2);
    window.__fps.stopFire();
  }
});
const s2 = await st();
check('ammo counts down', s2.mag === 6, `mag ${s2.mag}`);

// ---------------------------------------------------------------- reload
const beforeReload = await st();
await page.evaluate(() => {
  window.__fps.reload();
  window.__fps.advance(2.3);
});
const r1 = await st();
const expectedReserve = beforeReload.reserve - (12 - beforeReload.mag);
check(
  'R reloads the magazine',
  r1.mag === 12 && r1.reserve === expectedReserve,
  `mag ${r1.mag}, reserve ${r1.reserve} (expected ${expectedReserve})`
);

// empty magazine does nothing but click
await page.evaluate(() => {
  window.__fps.pistol.state.mag = 0;
  window.__fps.pistol.lastFire = -99;
  window.__fps.fire();
  window.__fps.advance(0.1);
  window.__fps.stopFire();
  window.__fps.advance(2.4);
});
const r2 = await st();
check('empty mag auto-reloads', r2.mag === 12, `mag ${r2.mag}`);

// ---------------------------------------------------------------- screenshots
await page.evaluate(() => {
  window.__fps.setPos(4, 6);
  window.__fps.look(0.42, -0.03);
  window.__fps.advance(0.4);
});
await sleep(300);
await page.screenshot({ path: `${OUT}/fps-desktop-1.png` });

await page.evaluate(() => {
  window.__fps.setPos(-6, -2);
  window.__fps.look(0.9, -0.02);
  window.__fps.advance(0.3);
  window.__fps.pistol.lastFire = -99;
  window.__fps.fire();
  window.__fps.advance(0.03);
  window.__fps.stopFire();
});
await page.screenshot({ path: `${OUT}/fps-desktop-2.png` });

await page.evaluate(() => {
  window.__fps.setPos(-14, -4);
  window.__fps.look(0.25, -0.06);
  window.__fps.advance(0.3);
});
await page.screenshot({ path: `${OUT}/fps-desktop-3.png` });

// ---------------------------------------------------------------- touch layout
const mob = await browser.newPage();
await mob.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await mob.goto(URL + '?touch=1', { waitUntil: 'networkidle2', timeout: 90000 });
await mob.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await mob.click('#start');
await sleep(1000);
await mob.evaluate(() => {
  window.__fps.setPos(2, 10);
  window.__fps.look(0.3, -0.04);
  window.__fps.advance(0.4);
});
await sleep(300);
await mob.screenshot({ path: `${OUT}/fps-phone.png` });

const touchVisible = await mob.evaluate(() => {
  const r = document.getElementById('btnFire').getBoundingClientRect();
  const s = document.getElementById('stick').getBoundingClientRect();
  const a = document.getElementById('ammo').getBoundingClientRect();
  const overlap = (p, q) => !(p.right < q.left || p.left > q.right || p.bottom < q.top || p.top > q.bottom);
  return {
    fire: r.width > 60 && r.bottom <= window.innerHeight && r.right <= window.innerWidth,
    stick: s.width > 100,
    ammoOverlapsFire: overlap(a, r),
    hud: { fire: r.toJSON(), ammo: a.toJSON() },
  };
});
check('touch controls are on screen', touchVisible.fire && touchVisible.stick, JSON.stringify({ fire: touchVisible.fire, stick: touchVisible.stick }));
check('HUD does not overlap the fire button', !touchVisible.ammoOverlapsFire, JSON.stringify(touchVisible.hud));

const mobileErrors = [];
mob.on('console', (m) => m.type() === 'error' && mobileErrors.push(m.text()));

const finalState = await st();
check('no runtime errors after play', finalState.errors.length === 0, finalState.errors.slice(0, 3).join(' | '));

fs.writeFileSync('/tmp/fps-test-results.json', JSON.stringify({ results, consoleErrors, consoleWarnings, consoleAll: consoleAll.slice(0, 40) }, null, 2));
console.log('\n--- summary ---');
console.log(`${results.filter((r) => r.ok).length}/${results.length} checks passed`);
if (consoleErrors.length) console.log('console errors:\n' + consoleErrors.join('\n'));
if (consoleWarnings.length) console.log('console warnings:\n' + consoleWarnings.slice(0, 6).join('\n'));

await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
