import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const out = await p.evaluate(() => {
  const f = window.__fps;
  f.setQuality('high');
  f.setPos(-640, -840);
  f.simulate(2.4);
  const logs = f.world.colliders.filter((c) => c._log);
  // walk straight at the nearest log from 3 m out
  let res = null;
  if (logs.length) {
    const box = logs[0];
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    f.setPos(cx, cz + 4);
    f.look(0, 0);
    f.simulate(0.3);
    const before = f.state().pos.slice();
    f.key('KeyW', true);
    f.advance(2.0);
    f.key('KeyW', false);
    const after = f.state().pos.slice();
    res = { before: before.map((v) => +v.toFixed(2)), after: after.map((v) => +v.toFixed(2)), boxZ: [+box.min.z.toFixed(2), +box.max.z.toFixed(2)], walked: +Math.hypot(after[0] - before[0], after[2] - before[2]).toFixed(2) };
  }
  return { logColliders: logs.length, totalColliders: f.world.colliders.length, res };
});
for (const s of [{ id: 'forest', x: -640, z: -840, yaw: 0.7, pitch: -0.08 }, { id: 'forest2', x: -560, z: -760, yaw: 2.1, pitch: -0.06 }]) {
  await p.evaluate((s) => { const f = window.__fps; f.setQuality('high'); f.setPos(s.x, s.z); f.look(s.yaw, s.pitch); f.simulate(2.4); f.renderOnce(); }, s);
  await sleep(150);
  await p.screenshot({ path: `/downloads/ft-${s.id}.png` });
}
console.log(JSON.stringify(out), 'errors', JSON.stringify(errs.slice(0, 2)));
await b.close();
