import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const out = {};
for (const [w, h] of [[900, 520], [1100, 620]]) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4192/?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
  await p.click('#start'); await sleep(600);
  await p.evaluate(() => window.__fps.mission.start(4));
  await sleep(2200);
  const r = await p.evaluate(() => {
    const box = (id) => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); if (!r.width) return null; return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const ov = (a, c) => !!(a && c && a.x < c.x + c.w && a.x + a.w > c.x && a.y < c.y + c.h && a.y + a.h > c.y);
    const B = { obj: box('objective'), perf: box('perfHint'), ammo: box('ammo'), health: box('healthWrap'), fps: box('fps'), arrow: box('objArrow') };
    return { B, dist: document.getElementById('objDist').textContent, overlaps: {
      objPerf: ov(B.obj, B.perf), objAmmo: ov(B.obj, B.ammo), perfAmmo: ov(B.perf, B.ammo), fpsObj: ov(B.fps, B.obj), fpsPerf: ov(B.fps, B.perf), perfHealth: ov(B.perf, B.health), arrowObj: ov(B.arrow, B.obj), arrowPerf: ov(B.arrow, B.perf) }, errs: [] };
  });
  r.errs = errs.slice(0, 2);
  await p.screenshot({ path: `/downloads/m2-${w}.png` });
  out[w + 'x' + h] = r;
  await p.close();
}
console.log(JSON.stringify(out));
await b.close();
