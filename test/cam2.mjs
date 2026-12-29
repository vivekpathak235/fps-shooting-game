import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4182/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);
// park against a building with the wall behind the truck
const wall = await p.evaluate(() => {
  const f = window.__fps;
  const c = f.world.colliders.filter((b) => b.max.y - b.min.y > 2.4 && (b.max.x - b.min.x) > 3)
    .sort((a, b) => (b.max.x - b.min.x) * (b.max.z - b.min.z) - (a.max.x - a.min.x) * (a.max.z - a.min.z))[0];
  const cx = (c.min.x + c.max.x) / 2, cz = (c.min.z + c.max.z) / 2;
  // stand the truck just north of the building, nose north: the wall is behind it
  f.enterCar();
  f.carTeleport(cx, c.max.z + 6.5, 0);
  f.simulate(0.6);
  return { cam: f.camera.position.toArray().map(v => +v.toFixed(1)), car: f.state().vehicle.pos, wallTop: +c.max.y.toFixed(1) };
});
await sleep(300);
await p.screenshot({ path: '/downloads/cam-wall.png' });
// walk-up view from the side-front
const walk = await p.evaluate(() => {
  const f = window.__fps, v = f.vehicle;
  f.exitCar();
  const px = v.pos.x + 5.4, pz = v.pos.z - 6.0;
  f.player.teleport(px, pz);
  const yaw = Math.atan2(-(v.pos.x - px), -(v.pos.z - pz));
  f.look(yaw, -0.07);
  f.simulate(0.5);
  return { prompt: document.getElementById('carPrompt').classList.contains('on'), dist: +Math.hypot(px - v.pos.x, pz - v.pos.z).toFixed(1) };
});
await sleep(350);
await p.screenshot({ path: '/downloads/suv-front34.png' });
console.log(JSON.stringify({ wall, walk, errors: errs.slice(0,3) }));
await b.close();
