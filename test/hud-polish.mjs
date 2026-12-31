import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const out = {};
for (const [w, h, mobile] of [[360, 640, true], [900, 520, false]]) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto((process.env.URL || 'http://localhost:4192/') + '?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
  await p.click('#start'); await sleep(800);
  await p.evaluate(() => window.__fps.mission.start(0));
  await sleep(1800);
  const r = await p.evaluate(() => {
    const box = (id) => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); if (!r.width) return null; return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const ov = (a, c) => !!(a && c && a.x < c.x + c.w && a.x + a.w > c.x && a.y < c.y + c.h && a.y + a.h > c.y);
    const hit = (id, dx, dy) => { const e = document.getElementById(id); const r = e.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2 + dx, r.top + r.height / 2 + dy); return el ? (el.id || el.tagName.toLowerCase()) : 'none'; };
    const B = { obj: box('objective'), fps: box('fps'), ammo: box('ammo'), health: box('healthWrap'), stick: box('stick'), fire: box('btnFire'), ads: box('btnAds'), reload: box('btnReload'), swap: box('btnSwap'), jump: box('btnJump') };
    return { B, overlaps: { fpsObj: ov(B.fps, B.obj), fpsAmmo: ov(B.fps, B.ammo), fpsHealth: ov(B.fps, B.health), objAmmo: ov(B.obj, B.ammo) },
      hitFire: { out8: hit('btnFire', 0, -46 - 8), out10: hit('btnFire', -46 - 10, 0), in: hit('btnFire', 0, 0) },
      hitStick: { left: hit('stick', -66 - 12, 0), bottom: hit('stick', 0, 66 + 12), in: hit('stick', 0, 0) },
      ammo: { mag: document.getElementById('ammoMag').textContent, res: document.getElementById('ammoRes').textContent },
      perfUp: document.getElementById('perf').className };
  });
  // the chip must be the only thing that opens the panel
  await p.click('#fps'); await sleep(300);
  r.afterClick = await p.evaluate(() => document.getElementById('perf').className);
  r.perfBox = await p.evaluate(() => { const r = document.getElementById('perf').getBoundingClientRect(); const c = document.getElementById('fps').getBoundingClientRect(); return { perf: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], chip: [Math.round(c.x), Math.round(c.y), Math.round(c.width), Math.round(c.height)] }; });
  await p.screenshot({ path: `/downloads/polish-${w}.png` });
  await p.click('#fps'); await sleep(200);
  // drain a magazine and reload: the reserve must fall by the rounds taken
  const res = await p.evaluate(async () => {
    const f = window.__fps; const w = f.weapons; const st = w.state;
    const before = { mag: st.mag, reserve: st.reserve };
    st.mag = 4; w.active.finishReload ? w.active.finishReload() : null;
    const after = { mag: st.mag, reserve: st.reserve };
    return { before, after, hud: document.getElementById('ammoRes').textContent };
  });
  r.reserve = res;
  r.errs = errs.slice(0, 2);
  out[w + 'x' + h] = r;
  await p.close();
}
console.log(JSON.stringify(out));
await b.close();
