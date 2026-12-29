import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 500, height: 300 });
await p.goto('http://localhost:4181/?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(600);
const out = await p.evaluate(() => {
  const f = window.__fps;
  const v = f.vehicle;
  f.enterCar();
  v.carTeleport ? v.carTeleport(16, 80, 0) : v.teleport(16, 80, 0);
  const w = f.world;
  const rows = [];
  f.key('KeyW', true);
  for (let i = 0; i < 12; i++) {
    f.simulate(0.25);
    const s = f.state().vehicle;
    rows.push({ t: (i + 1) * 0.25, kmh: s.kmh, speed: s.speed, gear: s.gear, y: s.pos[1], z: s.pos[2], keys: [...f.input.keys].join(',') });
  }
  f.key('KeyW', false);
  const h = w.groundHeightAt(16, 80);
  const ahead = w.groundHeightAt(16, 78.4), behind = w.groundHeightAt(16, 81.6);
  return { rows, ground: +h.toFixed(2), slope: +((ahead - behind) / 3.2).toFixed(3), isTouch: f.input.isTouch };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
