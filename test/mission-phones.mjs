import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const out = {};
for (const [w, h, name] of [[412, 915, '412'], [360, 640, '360']]) {
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.goto((process.env.URL || 'http://localhost:4192/') + '?touch=1', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
  await p.tap('#start');
  await sleep(700);
  out[name] = await p.evaluate(() => {
    const f = window.__fps;
    f.look(0.6, -0.02);
    f.advance(1.1);
    const box = (id) => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const overlap = (a, b) => !!(a && b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y);
    const obj = box('objective'), ammo = box('ammo'), health = box('healthWrap'), stick = box('stick'), fire = box('btnFire'), arrow = box('objArrow');
    return {
      obj, ammo, health, stick, arrow,
      overlaps: {
        objAmmo: overlap(obj, ammo), objArrow, healthStick: overlap(health, stick), healthFire: overlap(health, fire), arrowStick: overlap(arrow, stick), arrowFire: overlap(arrow, fire),
      },
      dist: document.getElementById('objDist').textContent,
      title: document.getElementById('objTitle').textContent,
      text: document.getElementById('objText').textContent,
    };
  });
  await sleep(150);
  await p.screenshot({ path: `/downloads/mission-phone-${name}.png` });
  out[name].errs = errs.slice(0, 2);
  await p.close();
}
console.log(JSON.stringify(out));
await b.close();
