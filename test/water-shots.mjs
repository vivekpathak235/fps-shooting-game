import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
console.log('water', JSON.stringify(await p.evaluate(() => window.__fps.state().water)));

// 1. on the highway approaching the deck, water on both sides
const r1 = await p.evaluate(() => {
  const f = window.__fps, w = f.world;
  const r = w.roads.routes.find((x) => x.id === 'plain');
  const s = r.spans[r.spans.length - 1];
  const a = r.samples[Math.max(0, s.i0 - 14)];
  const c = r.samples[Math.min(r.samples.length - 1, s.i0 + 2)];
  f.setPos(a[0], a[1]);
  f.look(Math.atan2(-(c[0] - a[0]), -(c[1] - a[1])), -0.02);
  f.simulate(1.2); f.renderOnce();
  const st = f.state();
  return { pos: st.pos.map((v) => +v.toFixed(2)), onGround: st.onGround, spanMax: +s.max.toFixed(1) };
});
await sleep(200);
await p.screenshot({ path: '/downloads/water-road.png' });

// 2. close on the bank, looking across the channel
const r2 = await p.evaluate(() => {
  const f = window.__fps, w = f.world;
  const wa = w.water;
  const sm = wa.river.samples;
  const i = Math.round(sm.length * 0.42);
  const c = sm[i];
  const d = sm[Math.min(sm.length - 1, i + 2)];
  const len = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
  const dx = (d[0] - c[0]) / len, dz = (d[1] - c[1]) / len;
  const nx = -dz, nz = dx;
  const px = c[0] + nx * 22, pz = c[1] + nz * 22;
  f.setPos(px, pz);
  f.look(Math.atan2(-(c[0] - px), -(c[1] - pz)), -0.09);
  f.simulate(1.0); f.renderOnce();
  const st = f.state();
  return { pos: st.pos.map((v) => +v.toFixed(2)), onGround: st.onGround, level: +wa.river.level[i].toFixed(2), centre: c.map((v) => Math.round(v)) };
});
await sleep(200);
await p.screenshot({ path: '/downloads/water-close.png' });

// 3. standing on the deck, looking down the river
const r3 = await p.evaluate(() => {
  const f = window.__fps, w = f.world;
  const r = w.roads.routes.find((x) => x.id === 'plain');
  const s = r.spans[r.spans.length - 1];
  const m = Math.round((s.i0 + s.i1) / 2);
  const a = r.samples[m], d = r.samples[m + 6];
  f.setPos(a[0], a[1]);
  const yaw = Math.atan2(-(d[0] - a[0]), -(d[1] - a[1])) + Math.PI / 2;
  f.look(yaw, -0.22);
  f.simulate(1.0); f.renderOnce();
  const st = f.state();
  return { pos: st.pos.map((v) => +v.toFixed(2)), onGround: st.onGround };
});
await sleep(200);
await p.screenshot({ path: '/downloads/water-deck.png' });
console.log('frames', JSON.stringify({ r1, r2, r3, errors: errs.slice(0, 4) }));
await b.close();
