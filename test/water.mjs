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
const stats = await p.evaluate(() => window.__fps.state().water);
console.log('water', JSON.stringify(stats));

// 1. the bridge over the river, from the road
const bridge = await p.evaluate(() => {
  const f = window.__fps;
  const w = f.world;
  const r = w.roads.routes.find((x) => x.id === 'plain');
  // stand on the highway 25 m before the deck and look along it
  const s = r.spans[r.spans.length - 1];
  const a = r.samples[Math.max(0, s.i0 - 5)];
  const c = r.samples[Math.min(r.samples.length - 1, s.i0 + 1)];
  f.setPos(a[0], a[1]);
  f.look(Math.atan2(-(c[0] - a[0]), -(c[1] - a[1])), 0.02);
  f.simulate(1.2);
  f.renderOnce();
  const st = f.state();
  return { span: { from: r.samples[s.i0].map((v) => Math.round(v)), to: r.samples[s.i1].map((v) => Math.round(v)), max: +s.max.toFixed(1) }, y: +st.pos[1].toFixed(2), onGround: st.onGround, errors: st.errors.length };
});
console.log('bridge', JSON.stringify(bridge));
await p.screenshot({ path: '/downloads/water-bridge.png' });

// 2. the river from the bank, away from any crossing
const bank = await p.evaluate(() => {
  const f = window.__fps;
  const w = f.world;
  const r = w.water.river;
  const i = Math.floor(r.samples.length * 0.35);
  const c = r.samples[i];
  const prev = r.samples[i - 1];
  const nxt = r.samples[i + 1];
  let tx = nxt[0] - prev[0];
  let tz = nxt[1] - prev[1];
  const l = Math.hypot(tx, tz) || 1;
  const nx = -tz / l;
  const nz = tx / l;
  const bx = c[0] - nx * 46;
  const bz = c[1] - nz * 46;
  f.setPos(bx, bz);
  f.look(Math.atan2(-(c[0] - bx), -(c[1] - bz)), -0.06);
  f.simulate(1.2);
  f.renderOnce();
  const st = f.state();
  return { centre: c.map((v) => Math.round(v)), level: +r.level[i].toFixed(2), bankY: +st.pos[1].toFixed(2), onGround: st.onGround, errors: st.errors.length };
});
console.log('bank', JSON.stringify(bank));
await p.screenshot({ path: '/downloads/water-bank.png' });

// 3. wade in at that point: does he stand on the bed, not on the surface, and not fall through?
const wade = await p.evaluate(() => {
  const f = window.__fps;
  const w = f.world;
  const r = w.water.river;
  const i = Math.floor(r.samples.length * 0.35);
  const c = r.samples[i];
  const prev = r.samples[i - 1];
  const nxt = r.samples[i + 1];
  let tx = nxt[0] - prev[0];
  let tz = nxt[1] - prev[1];
  const l = Math.hypot(tx, tz) || 1;
  const nx = -tz / l;
  const nz = tx / l;
  // start on the bank and walk straight at the centre line
  const sx = c[0] - nx * 30;
  const sz = c[1] - nz * 30;
  f.setPos(sx, sz);
  f.look(Math.atan2(-(c[0] - sx), -(c[1] - sz)), 0);
  f.simulate(0.4);
  const out = [];
  f.key('KeyW', true);
  for (let k = 0; k < 8; k++) {
    f.simulate(0.8);
    const st = f.state();
    out.push({
      x: +st.pos[0].toFixed(1),
      z: +st.pos[2].toFixed(1),
      y: +st.pos[1].toFixed(2),
      ground: +w.groundHeightAt(st.pos[0], st.pos[2]).toFixed(2),
      water: w.water.surfaceAt(st.pos[0], st.pos[2]),
      surf: w.surfaceAt(st.pos[0], st.pos[2]),
      onGround: st.onGround,
    });
  }
  f.key('KeyW', false);
  return out;
});
console.log('wade', JSON.stringify(wade));

// 4. drive the truck across the deck over the river
const drive = await p.evaluate(() => {
  const f = window.__fps;
  const w = f.world;
  const r = w.roads.routes.find((x) => x.id === 'plain');
  const s = r.spans[r.spans.length - 1];
  const a = r.samples[Math.max(0, s.i0 - 6)];
  const c = r.samples[Math.min(r.samples.length - 1, s.i0 + 1)];
  const yaw = Math.atan2(-(c[0] - a[0]), -(c[1] - a[1]));
  f.carTeleport(a[0], a[1], yaw);
  f.simulate(0.4);
  if (!f.state().vehicle.driving) f.enterCar();
  f.simulate(0.3);
  const start = f.state().vehicle.pos;
  const samples = [];
  f.key('KeyW', true);
  for (let k = 0; k < 16; k++) {
    f.simulate(0.5);
    const st = f.state().vehicle;
    samples.push({
      pos: st.pos.map((v) => +v.toFixed(1)),
      kmh: Math.round(st.kmh),
      deck: w.roads.deckAt(st.pos[0], st.pos[2]),
      ground: +w.groundHeightAt(st.pos[0], st.pos[2]).toFixed(2),
      water: w.water.surfaceAt(st.pos[0], st.pos[2]),
    });
  }
  f.key('KeyW', false);
  const end = f.state().vehicle.pos;
  return { start: start.map((v) => +v.toFixed(1)), end: end.map((v) => +v.toFixed(1)), travelled: +Math.hypot(end[0] - start[0], end[2] - start[2]).toFixed(1), samples };
});
console.log('drive', JSON.stringify(drive));
console.log('errors', JSON.stringify(errs.slice(0, 4)));
await b.close();
