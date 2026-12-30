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

await page.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await page.click('#start');
await sleep(1200);

// Two parts. The whole suite takes 108-120 s, which sits on the command
// timeout and kept being killed just before its last check. PART=1 runs load,
// movement, jump, collision, shooting, reload and the weapon checks; PART=2
// runs the enemies section, the screenshots and the final error check. Both
// print their own summary, so each one is a complete result on its own.
const PART = process.env.PART || 'all';
const wantA = PART === 'all' || PART === '1';
const wantB = PART === 'all' || PART === '2';

const st = () => page.evaluate(() => window.__fps.state());

if (wantA) {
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
  const w = window.__fps.weapons;
  w.switchTo('pistol');
  w.guns.pistol.state.mag = 12;
  w.guns.pistol.cooldown = 0;
  window.__fps.setPos(16, -8);
  window.__fps.look(0, 0);
  window.__fps.advance(0.2);
});
const before = await st();
await page.evaluate(() => {
  window.__fps.weapons.decals.forEach((d) => d.parent && d.parent.remove(d));
  window.__fps.weapons.decals.length = 0;
  window.__fps.weapons.hits = 0;
  window.__fps.weapons.shots = 0;
  window.__fps.weapons.active.cooldown = 0;
  window.__fps.fire();
  window.__fps.advance(0.017);
  window.__fps.stopFire();
});
const shot = await st();
const decal = await page.evaluate(() => {
  const d = window.__fps.weapons.decals[window.__fps.weapons.decals.length - 1];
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
    window.__fps.weapons.active.cooldown = 0;
    window.__fps.fire();
    window.__fps.advance(0.017);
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
check('R reloads the magazine', r1.mag === 12, `mag ${r1.mag}`);
check(
  'reserve ammo never depletes',
  r1.reserve === beforeReload.reserve && r1.reserve === 'unlimited',
  `reserve ${r1.reserve} (was ${beforeReload.reserve})`
);

// empty magazine does nothing but click
await page.evaluate(() => {
  window.__fps.weapons.state.mag = 0;
  window.__fps.weapons.active.cooldown = 0;
  window.__fps.fire();
  window.__fps.advance(0.1);
  window.__fps.stopFire();
  window.__fps.advance(2.4);
});
const r2 = await st();
check('empty mag auto-reloads', r2.mag === 12, `mag ${r2.mag}`);

// ---------------------------------------------------------------- weapons
const w0 = await page.evaluate(() => {
  const w = window.__fps.weapons;
  w.switchTo('ak47');
  w.guns.ak47.state.mag = 30;
  w.guns.m416.state.mag = 30;
  w.guns.pistol.state.mag = 12;
  return { state: w.debugState(), hud: document.getElementById('weaponName').textContent };
});
check('three weapons exist and switch', !!w0.state.guns.ak47 && !!w0.state.guns.m416 && !!w0.state.guns.pistol && w0.state.active === 'ak47', JSON.stringify(Object.keys(w0.state.guns)));
check('HUD shows the equipped weapon', w0.hud === 'AK-47', `HUD "${w0.hud}"`);

async function burst(id, seconds) {
  return page.evaluate(
    ({ id, seconds }) => {
      const w = window.__fps.weapons;
      w.switchTo(id);
      const g = w.guns[id];
      g.state.mag = g.config.magSize;
      g.state.reloading = false;
      g.cooldown = 0;
      window.__fps.player.pitch = 0;
      const before = w.shots;
      window.__fps.input.firing = true;
      window.__fps.simulate(seconds);
      window.__fps.input.firing = false;
      return { shots: w.shots - before, mag: g.state.mag, pitch: window.__fps.player.pitch };
    },
    { id, seconds }
  );
}

const ak = await burst('ak47', 1.0);
const m4 = await burst('m416', 1.0);
const pis = await burst('pistol', 1.0);
check('AK-47 fires at its own rate', ak.shots >= 8 && ak.shots <= 11, `${ak.shots} rounds in 1 s (600 rpm target)`);
check('M416 fires faster than the AK', m4.shots > ak.shots, `M416 ${m4.shots} vs AK ${ak.shots} rounds in 1 s`);
check('pistol keeps its slower rate', pis.shots < ak.shots, `pistol ${pis.shots} vs AK ${ak.shots} rounds in 1 s`);
check('AK kicks the camera harder than the M416', ak.pitch > m4.pitch * 1.4, `pitch climb AK ${ak.pitch.toFixed(3)} vs M416 ${m4.pitch.toFixed(3)}`);

const indep = await page.evaluate(() => {
  const w = window.__fps.weapons;
  w.switchTo('ak47');
  w.guns.ak47.state.mag = 30;
  w.guns.m416.state.mag = 30;
  w.guns.ak47.cooldown = 0;
  window.__fps.input.firing = true;
  window.__fps.simulate(0.35);
  window.__fps.input.firing = false;
  const akMag = w.guns.ak47.state.mag;
  w.switchTo('m416');
  w.guns.m416.cooldown = 0;
  window.__fps.input.firing = true;
  window.__fps.simulate(0.2);
  window.__fps.input.firing = false;
  const m4Mag = w.guns.m416.state.mag;
  w.switchTo('ak47');
  return { akMag, m4Mag, akAfter: w.guns.ak47.state.mag, m4After: w.guns.m416.state.mag, active: w.activeId };
});
check('each weapon keeps its own magazine', indep.akMag < 30 && indep.m4Mag < 30 && indep.akAfter === indep.akMag && indep.m4After === indep.m4Mag, JSON.stringify(indep));

const reloadM4 = await page.evaluate(() => {
  const w = window.__fps.weapons;
  w.switchTo('m416');
  w.guns.m416.state.mag = 4;
  w.startReload();
  window.__fps.simulate(2.2);
  return { mag: w.guns.m416.state.mag, akMag: w.guns.ak47.state.mag };
});
check('M416 reload refills to 30 without touching the AK', reloadM4.mag === 30 && reloadM4.akMag === indep.akMag, JSON.stringify(reloadM4));

} // end part 1
if (wantB) {
// ---------------------------------------------------------------- enemies
const e0 = await page.evaluate(() => {
  const en = window.__fps.enemies;
  en.reset();
  en.start(window.__fps.player);
  window.__fps.advance(0.1);
  return en.state();
});
check('a wave starts with a single enemy', e0.alive === 1, `alive ${e0.alive}`);

const e1 = await page.evaluate(() => {
  const { enemies, player } = window.__fps;
  enemies.reset();
  player.teleport(0, 30);
  player.lookAt(0, 0);
  const e = enemies.spawnAt(0, 18);
  const d0 = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
  window.__fps.advance(2.0);
  const d1 = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
  return { d0, d1 };
});
check('enemy walks toward the player', e1.d1 < e1.d0 - 2.0, `${e1.d0.toFixed(1)} m -> ${e1.d1.toFixed(1)} m in 2 s`);

const e2 = await page.evaluate(() => {
  const { enemies, player, weapons } = window.__fps;
  enemies.reset();
  player.teleport(0, 30);
  const e = enemies.spawnAt(0, 22);
  const eye = player.camera.position.y;
  const aim = Math.atan2(e.pos.y + 1.15 - eye, player.pos.z - e.pos.z);
  weapons.switchTo('pistol');
  const g = weapons.guns.pistol;
  g.state.mag = 12;
  g.state.reloading = false;
  const hitsBefore = weapons.hits;
  const shotsBefore = weapons.shots;
  for (let i = 0; i < 4; i++) {
    player.lookAt(0, aim);
    g.cooldown = 0;
    window.__fps.input.firing = true;
    window.__fps.simulate(0.05);
    window.__fps.input.firing = false;
  }
  return { kills: enemies.state().kills, alive: enemies.state().alive, dead: e.dead, hits: weapons.hits - hitsBefore, shots: weapons.shots - shotsBefore };
});
check('enemy takes hits and dies', e2.kills === 1 && e2.dead, `kills ${e2.kills}, hits ${e2.hits}, shots ${e2.shots}`);

const e3 = await page.evaluate(() => {
  window.__fps.advance(6.0);
  return window.__fps.enemies.state();
});
check('the next enemy arrives after a kill', e3.alive >= 1, `alive ${e3.alive}, kills ${e3.kills}`);

// ---------------------------------------------------------------- screenshots
await page.evaluate(() => {
  window.__fps.setPos(4, 6);
  window.__fps.look(0.42, -0.03);
  window.__fps.advance(0.4);
});
await sleep(300);
if (!process.env.NOSHOTS) await page.screenshot({ path: `${OUT}/fps-desktop-1.png` });

await page.evaluate(() => {
  window.__fps.setPos(-6, -2);
  window.__fps.look(0.9, -0.02);
  window.__fps.advance(0.3);
  window.__fps.weapons.active.cooldown = 0;
  window.__fps.fire();
  window.__fps.advance(0.03);
  window.__fps.stopFire();
});
if (!process.env.NOSHOTS) await page.screenshot({ path: `${OUT}/fps-desktop-2.png` });

const finalState = await st();
check('no runtime errors after play', finalState.errors.length === 0, finalState.errors.slice(0, 3).join(' | '));

} // end part 2
fs.writeFileSync('/tmp/fps-test-results.json', JSON.stringify({ results, consoleErrors, consoleWarnings, consoleAll: consoleAll.slice(0, 40) }, null, 2));
console.log('\n--- summary ---');
console.log(`${results.filter((r) => r.ok).length}/${results.length} checks passed`);
if (consoleErrors.length) console.log('console errors:\n' + consoleErrors.join('\n'));
if (consoleWarnings.length) console.log('console warnings:\n' + consoleWarnings.slice(0, 6).join('\n'));

await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
