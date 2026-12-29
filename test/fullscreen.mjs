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
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--window-size=390,844'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errs = [];
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(URL + '?touch=1', { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await page.click('#start');
await sleep(900);
const autoFs = await page.evaluate(() => !!document.fullscreenElement);
check('fullscreen turns on by itself on the first tap', autoFs === true, `fullscreenElement after the start tap: ${autoFs}`);
await page.evaluate(() => { const e = document.exitFullscreen || document.webkitExitFullscreen; if (e) e.call(document); });
let afterExit = true;
for (let i = 0; i < 16 && afterExit; i++) {
  await sleep(300);
  afterExit = await page.evaluate(() => !!document.fullscreenElement);
}
await sleep(1500);
const stayedOut = await page.evaluate(() => !!document.fullscreenElement);
check('leaving fullscreen is not overridden', afterExit === false && stayedOut === false, `after exit ${afterExit}, still out after a pause ${stayedOut}`);

const layout = await page.evaluate((ids) => {
  const out = {};
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) { out[id] = null; continue; }
    const b = el.getBoundingClientRect();
    out[id] = { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height, display: getComputedStyle(el).display };
  }
  return out;
}, ['btnFullscreen', 'btnFire', 'btnReload', 'btnJump', 'btnSwap', 'stick', 'ammo', 'weaponName']);

const overlap = (a, b) => !(a.r < b.l || a.l > b.r || a.b < b.t || a.t > b.b);
check('fullscreen button is visible on the phone layout', !!layout.btnFullscreen && layout.btnFullscreen.display !== 'none' && layout.btnFullscreen.w > 20, JSON.stringify(layout.btnFullscreen));
const collisions = ['btnFire', 'btnReload', 'btnJump', 'btnSwap', 'stick', 'ammo', 'weaponName'].filter(
  (id) => layout[id] && layout.btnFullscreen && overlap(layout.btnFullscreen, layout[id])
);
check('fullscreen button collides with nothing', collisions.length === 0, collisions.length ? collisions.join(', ') : 'clear of all controls');

const portraitPose = await page.evaluate(() => {
  const w = window.__fps.weapons;
  return { aspect: w.camera.aspect, ak: { z: w.guns.ak47.zOffset, y: w.guns.ak47.yOffset, scale: w.guns.ak47.scaleMul }, m4: w.guns.m416.zOffset, pistol: w.guns.pistol.zOffset };
});
check('portrait pulls the guns back', portraitPose.aspect < 1 && portraitPose.ak.z < -0.1 && portraitPose.m4 < -0.1 && portraitPose.pistol < -0.1 && portraitPose.ak.scale < 1, JSON.stringify(portraitPose));

const supported = await page.evaluate(() => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled));
await page.click('#btnFullscreen');
await sleep(900);
const fs = await page.evaluate(() => {
  const el = document.fullscreenElement || document.webkitFullscreenElement;
  const c = document.getElementById('game');
  const w = window.__fps.weapons;
  return { active: !!el, canvasW: c.width, canvasH: c.height, cssW: c.clientWidth, cssH: c.clientHeight, winW: innerWidth, winH: innerHeight, camAspect: window.__fps.camera.aspect, weaponAspect: w.camera.aspect, icon: document.querySelector('#btnFullscreen path').getAttribute('d') };
});
check('fullscreen API is available in this browser', supported === true, `document.fullscreenEnabled = ${supported}`);
check('button enters fullscreen', fs.active === true, JSON.stringify({ active: fs.active }));
check('canvas fills the viewport in fullscreen', Math.abs(fs.cssW - fs.winW) <= 2 && Math.abs(fs.cssH - fs.winH) <= 2, `${fs.cssW}x${fs.cssH} vs window ${fs.winW}x${fs.winH}`);
check('camera and weapon aspect follow the resize', Math.abs(fs.camAspect - fs.winW / fs.winH) < 0.02 && Math.abs(fs.weaponAspect - fs.winW / fs.winH) < 0.02, `camera ${fs.camAspect.toFixed(3)}, weapons ${fs.weaponAspect.toFixed(3)}`);
check('icon switches to the exit state', fs.icon && fs.icon.startsWith('M4 9'), fs.icon);

const client = await page.createCDPSession();
const touch = (type, pts) => client.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })) });
const fireRect = await page.evaluate(() => { const b = document.getElementById('btnFire').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
const before = await page.evaluate(() => ({ shots: window.__fps.weapons.shots, yaw: window.__fps.player.yaw }));
await touch('touchStart', [{ x: fireRect.x, y: fireRect.y, id: 1 }]);
await sleep(150);
for (let i = 1; i <= 5; i++) {
  await touch('touchMove', [{ x: fireRect.x - i * 20, y: fireRect.y, id: 1 }]);
  await sleep(50);
}
await page.evaluate(() => window.__fps.simulate(0.6));
await touch('touchEnd', []);
await sleep(150);
const after = await page.evaluate(() => ({ shots: window.__fps.weapons.shots, yaw: window.__fps.player.yaw, firing: window.__fps.input.firing }));
check('firing works in fullscreen', after.shots - before.shots >= 3, `${after.shots - before.shots} shots`);
check('drag-aim works in fullscreen', Math.abs(after.yaw - before.yaw) > 0.1, `yaw ${before.yaw.toFixed(3)} -> ${after.yaw.toFixed(3)}`);

await client.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
await sleep(700);
const rotated = await page.evaluate(() => ({ aspect: window.__fps.camera.aspect, weaponAspect: window.__fps.weapons.camera.aspect, z: window.__fps.weapons.guns.ak47.zOffset, w: innerWidth, h: innerHeight }));
check('orientation change updates the camera aspect', Math.abs(rotated.aspect - rotated.w / rotated.h) < 0.05 && Math.abs(rotated.weaponAspect - rotated.w / rotated.h) < 0.05, JSON.stringify(rotated));
check('landscape restores the normal gun framing', rotated.z === 0, `zOffset ${rotated.z}`);

await page.click('#btnFullscreen');
await sleep(800);
const exited = await page.evaluate(() => ({ active: !!(document.fullscreenElement || document.webkitFullscreenElement), camAspect: window.__fps.camera.aspect, w: innerWidth, h: innerHeight, icon: document.querySelector('#btnFullscreen path').getAttribute('d') }));
check('second press exits fullscreen', exited.active === false, `fullscreenElement ${exited.active}`);
check('aspect is correct after exiting', Math.abs(exited.camAspect - exited.w / exited.h) < 0.05, `${exited.camAspect.toFixed(3)} vs ${(exited.w / exited.h).toFixed(3)}`);
check('icon returns to the enter state', exited.icon && exited.icon.startsWith('M9 4'), exited.icon);

const desk = await browser.newPage();
await desk.setViewport({ width: 1280, height: 720 });
await desk.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 });
await desk.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
const deskPose = await desk.evaluate(() => ({ aspect: window.__fps.weapons.camera.aspect, z: window.__fps.weapons.guns.ak47.zOffset, scale: window.__fps.weapons.guns.ak47.scaleMul, fsDisplay: getComputedStyle(document.getElementById('btnFullscreen')).display }));
check('desktop keeps the original gun framing', deskPose.aspect > 1.5 && deskPose.z === 0 && deskPose.scale === 1, JSON.stringify(deskPose));
check('fullscreen button is offered on desktop too', deskPose.fsDisplay !== 'none', deskPose.fsDisplay);

console.log('\nerrors:', errs.slice(0, 4));
console.log(`${results.filter((r) => r.ok).length}/${results.length} fullscreen checks passed`);
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
