import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const out = {};
for (const [w, h, mobile] of [[900, 520, false], [1100, 620, false], [360, 640, true]]) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('https://vivekpathak235.github.io/fps-shooting-game/?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
  await p.click('#start'); await sleep(800);
  await p.evaluate(() => window.__fps.mission.start(4));
  await sleep(2600);
  const r = await p.evaluate(() => {
    const box = (id) => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); if (!r.width) return null; return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const ov = (a, c) => !!(a && c && a.x < c.x + c.w && a.x + a.w > c.x && a.y < c.y + c.h && a.y + a.h > c.y);
    const B = { obj: box('objective'), perf: box('perfHint'), ammo: box('ammo'), health: box('healthWrap'), fps: box('fps'), arrow: box('objArrow') };
    const o = document.getElementById('objective');
    return { B, lines: Math.round(o.getBoundingClientRect().height), dist: document.getElementById('objDist').textContent, distBox: box('objDist'), overlaps: { objPerf: ov(B.obj, B.perf), objAmmo: ov(B.obj, B.ammo), perfAmmo: ov(B.perf, B.ammo), fpsObj: ov(B.fps, B.obj), fpsPerf: ov(B.fps, B.perf), perfHealth: ov(B.perf, B.health), arrowObj: ov(B.arrow, B.obj) } };
  });
  r.errs = errs.slice(0, 2);
  await p.screenshot({ path: `/downloads/hudfix-${w}.png` });
  out[w + 'x' + h] = r;
  await p.close();
}
console.log(JSON.stringify(out));
await b.close();
