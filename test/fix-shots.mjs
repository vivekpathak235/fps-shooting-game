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

// 1. depot door: same camera as the earlier close-depot-door frame, from the road
const depot = await p.evaluate(() => {
  const f = window.__fps;
  const w = f.world;
  const s = w.sites.find((x) => x.id === 'depot-ridge');
  const road = w.roads.nearestRoad(s.x, s.z);
  const yaw = Math.atan2(-(s.x - road.x), -(s.z - road.z));
  f.setPos(road.x, road.z);
  f.look(yaw, 0.02);
  f.simulate(0.8);
  f.renderOnce();
  return { cam: [+road.x.toFixed(1), +road.z.toFixed(1)], site: [s.x, s.z], dist: +Math.hypot(s.x - road.x, s.z - road.z).toFixed(1) };
});
await sleep(220);
await p.screenshot({ path: '/downloads/depot-door-v3.png' });
console.log('depot', JSON.stringify(depot));

// 2. settlement well from outside at standing distance
const well = await p.evaluate(() => {
  const f = window.__fps;
  const wx = 374, wz = 660;
  const y = f.world.groundHeightAt(wx, wz + 13);
  f.setPos(wx + 0.4, wz + 13);
  f.simulate(2.6);
  const cam = f.camera;
  cam.position.set(wx + 0.4, y + 1.7, wz + 13);
  cam.lookAt(wx, y + 1.1, wz);
  cam.updateProjectionMatrix();
  f.renderOnce();
  return { ground: +y.toFixed(2) };
});
await sleep(220);
await p.screenshot({ path: '/downloads/well-outside-v3.png' });
console.log('well', JSON.stringify(well));
console.log('errors', JSON.stringify(errs.slice(0, 3)));
await b.close();
