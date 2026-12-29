import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4173/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const errs = [];
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL + '?touch=1', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await p.click('#start');
await sleep(700);
await p.evaluate(() => { window.__fps.setPos(2, 12); window.__fps.look(0.3, -0.02); window.__fps.advance(0.1); });
await sleep(200);
await p.screenshot({ path: '/downloads/fps-phone-2.png' });
const layout = await p.evaluate(() => {
  const box = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
  const overlap = (a, c) => !(a[0] + a[2] < c[0] || c[0] + c[2] < a[0] || a[1] + a[3] < c[1] || c[1] + c[3] < a[1]);
  const ammo = box('ammo'), fire = box('btnFire');
  return { fire, stick: box('stick'), ammo, ammoOverlapsFire: overlap(ammo, fire), w: innerWidth, h: innerHeight, enemies: window.__fps.enemies.state().alive };
});
console.log('PHONE', JSON.stringify(layout));
console.log('ERRORS', errs.slice(0, 3));
await b.close();
