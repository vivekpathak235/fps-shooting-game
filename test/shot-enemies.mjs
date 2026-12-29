import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4173/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const errs = [];
async function page(w, h, touch) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, deviceScaleFactor: touch ? 2 : 1, isMobile: !!touch, hasTouch: !!touch });
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL + (touch ? '?touch=1' : ''), { waitUntil: 'networkidle2', timeout: 60000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
  await p.click('#start');
  await sleep(500);
  return p;
}
const d = await page(1280, 720, false);
await d.evaluate(() => {
  const { enemies, player } = window.__fps;
  enemies.reset();
  player.teleport(0, 26);
  player.lookAt(0, -0.03);
  enemies.spawnAt(1.5, 16);
  enemies.spawnAt(-2.5, 12);
  enemies.spawnAt(3.5, 9);
  window.__fps.advance(1.2);
});
await sleep(250);
await d.screenshot({ path: '/downloads/fps-enemies-desktop.png' });
const st = await d.evaluate(() => window.__fps.enemies.state());
console.log('desktop enemies', JSON.stringify(st));
const m = await page(390, 844, true);
await m.evaluate(() => {
  const { enemies, player } = window.__fps;
  enemies.reset();
  player.teleport(0, 24);
  player.lookAt(0, -0.03);
  enemies.spawnAt(1.2, 15);
  enemies.spawnAt(-2.0, 11);
  window.__fps.advance(1.0);
});
await sleep(250);
await m.screenshot({ path: '/downloads/fps-enemies-phone.png' });
const layout = await m.evaluate(() => {
  const box = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
  const overlap = (a, c) => !(a[0] + a[2] < c[0] || c[0] + c[2] < a[0] || a[1] + a[3] < c[1] || c[1] + c[3] < a[1]);
  return { ammoOverlapsFire: overlap(box('ammo'), box('btnFire')), fire: box('btnFire'), stick: box('stick'), alive: window.__fps.enemies.state().alive };
});
console.log('PHONE', JSON.stringify(layout));
console.log('ERRORS', errs.slice(0, 3));
await b.close();
