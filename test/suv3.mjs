import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:4181/?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);
// parked: walk up to it from outside
await p.evaluate(() => {
  const f = window.__fps, v = f.vehicle;
  v.teleport(84, 4, 0.4);
  const px = v.pos.x + 4.6, pz = v.pos.z + 6.8;
  f.player.teleport(px, pz);
  const yaw = Math.atan2(-(v.pos.x - px), -(v.pos.z - pz));
  f.look(yaw, -0.08);
  f.simulate(0.5);
});
await sleep(400);
await p.screenshot({ path: '/downloads/suv-parked.png' });
const st1 = await p.evaluate(() => ({ v: window.__fps.state().vehicle, prompt: document.getElementById('carPrompt').classList.contains('on') }));
// driving chase cam
await p.evaluate(() => {
  const f = window.__fps;
  f.enterCar();
  f.setCarMode('4H');
  f.carTeleport(84, 20, 0);
  f.key('KeyW', true);
  f.simulate(1.6);
  f.key('KeyW', false);
  f.simulate(0.2);
  f.renderOnce();
});
await sleep(400);
await p.screenshot({ path: '/downloads/suv-chase.png' });
const st2 = await p.evaluate(() => window.__fps.state().vehicle);
console.log(JSON.stringify({ st1, st2, errors: errs.slice(0,3) }));
await b.close();
