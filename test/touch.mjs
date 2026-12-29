import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errs = [];
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(URL + '?touch=1&nofs=1', { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await page.click('#start');
await sleep(800);

const client = await page.createCDPSession();
const rects = await page.evaluate(() => {
  const c = (id) => {
    const b = document.getElementById(id).getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, left: b.left, right: b.right };
  };
  return { fire: c('btnFire'), stick: c('stick'), swap: c('btnSwap') };
});
const touch = (type, pts) =>
  client.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })),
  });
const sim = (s) => page.evaluate((sec) => window.__fps.simulate(sec), s);
const st = () =>
  page.evaluate(() => {
    const s = window.__fps.state();
    return {
      shots: s.shots, yaw: s.yaw, pitch: s.pitch, pos: s.pos, mag: s.mag,
      firing: window.__fps.input.firing,
      firePointer: window.__fps.input._firePointer,
      lookPointer: window.__fps.input._lookPointer,
      move: { ...window.__fps.input.move },
    };
  });
const resetAmmo = () =>
  page.evaluate(() => {
    const w = window.__fps.weapons;
    for (const id of Object.keys(w.guns)) {
      const g = w.guns[id];
      g.state.mag = g.config.magSize;
      g.state.reloading = false;
      g.cooldown = 0;
    }
    w.switchTo('ak47');
  });

console.log('sensitivity', await page.evaluate(() => window.__fps.getSensitivity()));

// ---------- 1. hold FIRE without moving ----------
await resetAmmo();
let a = await st();
await touch('touchStart', [{ x: rects.fire.x, y: rects.fire.y, id: 1 }]);
let s1 = await sim(1.0);
let b = await st();
await touch('touchEnd', []);
await sleep(150);
let c = await st();
await sleep(450);
const c2 = await st();
check('1. hold FIRE keeps shooting', b.shots - a.shots >= 5, `${b.shots - a.shots} shots in 1.0 s, mag ${a.mag} -> ${b.mag}`);
check('1b. release FIRE stops shooting', c2.firing === false && c2.shots === c.shots, `firing ${c2.firing}, shots held at ${c2.shots} after release`);

// ---------- 2. hold FIRE + horizontal drag ----------
await page.evaluate(() => { window.__fps.setPos(0, 30); window.__fps.look(0, 0); });
await resetAmmo();
await touch('touchStart', [{ x: rects.fire.x, y: rects.fire.y, id: 1 }]);
await sim(0.2);
a = await st();
for (let i = 1; i <= 6; i++) {
  await touch('touchMove', [{ x: rects.fire.x - i * 24, y: rects.fire.y, id: 1 }]);
  await sleep(40);
}
b = await st(); // events processed, look not yet consumed
await sim(0.4);
c = await st();
const outsideButton = rects.fire.x - 6 * 24 < rects.fire.left - 40;
check('2. FIRE drag rotates the camera horizontally', Math.abs(c.yaw - a.yaw) > 0.15, `yaw ${a.yaw.toFixed(3)} -> ${c.yaw.toFixed(3)}`);
check('2b. shooting continues while dragging', c.shots > b.shots && b.shots > a.shots, `shots ${a.shots} -> ${b.shots} -> ${c.shots}`);
check('2c. no second look pointer (no double sensitivity)', c.lookPointer === null, `canvas look pointer: ${c.lookPointer}`);
check('2d. finger tracked outside the FIRE button', outsideButton && c.firePointer !== null && c.firing === true, `moved ${6 * 24}px left of centre, firePointer ${c.firePointer}, firing ${c.firing}`);
await touch('touchEnd', []);
await sleep(100);

// ---------- 3. hold FIRE + vertical drag ----------
await page.evaluate(() => { window.__fps.look(0, 0); });
await resetAmmo();
await touch('touchStart', [{ x: rects.fire.x, y: rects.fire.y, id: 1 }]);
await sim(0.2);
a = await st();
for (let i = 1; i <= 6; i++) {
  await touch('touchMove', [{ x: rects.fire.x, y: rects.fire.y - i * 18, id: 1 }]);
  await sleep(40);
}
b = await st();
await sim(0.4);
c = await st();
check('3. FIRE drag looks up and down', Math.abs(c.pitch - a.pitch) > 0.1, `pitch ${a.pitch.toFixed(3)} -> ${c.pitch.toFixed(3)}`);
check('3b. shooting continues during vertical drag', c.shots > b.shots, `shots ${a.shots} -> ${b.shots} -> ${c.shots}`);
await touch('touchEnd', []);
await sleep(100);

// ---------- 4. joystick + FIRE together ----------
await page.evaluate(() => { window.__fps.setPos(0, 30); window.__fps.look(0, 0); });
await resetAmmo();
a = await st();
await touch('touchStart', [{ x: rects.stick.x, y: rects.stick.y, id: 1 }]);
await sleep(60);
await touch('touchMove', [{ x: rects.stick.x, y: rects.stick.y - 46, id: 1 }]);
await sleep(60);
const afterStick = await st();
await touch('touchStart', [
  { x: rects.stick.x, y: rects.stick.y - 46, id: 1 },
  { x: rects.fire.x, y: rects.fire.y, id: 2 },
]);
await sleep(120);
const afterBoth = await st();
await sim(1.0);
b = await st();
await touch('touchEnd', []);
await sleep(120);
const moved = Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]);
check('4. joystick moves while FIRE shoots', moved > 2.0 && b.shots - a.shots >= 5,
  `moved ${moved.toFixed(2)} m, ${b.shots - a.shots} shots (stick ${afterStick.move.y.toFixed(2)}, fire ptr ${afterBoth.firePointer})`);

// ---------- 5. nothing stuck after release ----------
c = await st();
await sim(0.6);
const d = await st();
check('5. nothing keeps firing after release', d.shots === c.shots && !d.firing && d.move.x === 0 && d.move.y === 0 && d.firePointer === null,
  `shots ${c.shots} -> ${d.shots}, firing ${d.firing}, move ${JSON.stringify(d.move)}`);

// ---------- 6. sensitivity ----------
const sensOut = await page.evaluate(() => {
  const before = window.__fps.getSensitivity();
  window.__fps.setSensitivity(1.6);
  const after = window.__fps.getSensitivity();
  const stored = localStorage.getItem('fps.lookSensitivity');
  window.__fps.setSensitivity(before);
  return { before, after, stored };
});
check('6. look sensitivity is adjustable and saved', sensOut.after === 1.6 && sensOut.stored === '1.6', JSON.stringify(sensOut));

// ---------- 7. SWAP button ----------
const w1 = await page.evaluate(() => ({ id: window.__fps.weapons.activeId, hud: document.getElementById('weaponName').textContent }));
await page.evaluate(() => window.__fps.weapons.switchTo('ak47'));
await sleep(120);
await touch('touchStart', [{ x: rects.swap.x, y: rects.swap.y, id: 1 }]);
await sleep(80);
await touch('touchEnd', []);
await sleep(200);
const w2 = await page.evaluate(() => ({ id: window.__fps.weapons.activeId, hud: document.getElementById('weaponName').textContent }));
check('7. SWAP button changes weapon on touch', w2.id !== 'ak47' && w2.hud !== 'AK-47', `${w1.id} -> ${w2.id}, HUD "${w2.hud}"`);

// ---------- 8. rifle fires automatically while FIRE is held ----------
const akBurst = await page.evaluate(() => {
  const w = window.__fps.weapons;
  w.switchTo('ak47');
  const g = w.guns.ak47;
  g.state.mag = 30;
  g.cooldown = 0;
  const before = w.shots;
  window.__fps.input.firing = true;
  window.__fps.simulate(1.0);
  window.__fps.input.firing = false;
  return { shots: w.shots - before, mag: g.state.mag };
});
check('8. AK-47 auto-fires while FIRE is held', akBurst.shots >= 8 && akBurst.mag <= 22, `${akBurst.shots} rounds in 1 s, mag ${akBurst.mag}`);

console.log('\nerrors:', errs.slice(0, 4));
console.log(`${results.filter((r) => r.ok).length}/${results.length} touch checks passed`);
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
