import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await p.goto((process.env.URL || 'http://localhost:4192/') + '?touch=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.tap('#start');
await sleep(800);
const out = await p.evaluate(() => {
  const f = window.__fps;
  // look away from the checkpoint: it is behind and to the left of spawn
  f.look(0.6, -0.02);
  f.advance(1.2);
  const el = (id) => document.getElementById(id);
  const arrow = el('objArrow');
  const r = arrow.getBoundingClientRect();
  return {
    state: f.mission.state,
    dist: el('objDist').textContent,
    arrowOn: arrow.className,
    arrowBox: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    bearing: el('objBearing').style.transform,
    title: el('objTitle').textContent,
  };
});
await sleep(200);
await p.screenshot({ path: '/downloads/mission-phone-412.png' });
// walk backwards to open the gap and check the trend arrow
const trend = await p.evaluate(() => {
  const f = window.__fps;
  const d0 = el => el;
  f.look(0.6, 0);
  f.key('KeyS', true);
  f.advance(2.2);
  f.key('KeyS', false);
  return { dist: document.getElementById('objDist').textContent, trend: f.mission.trend };
});
await sleep(150);
await p.screenshot({ path: '/downloads/mission-phone-412-trend.png' });
console.log(JSON.stringify({ out, trend, errs: errs.slice(0, 3) }));
await b.close();
