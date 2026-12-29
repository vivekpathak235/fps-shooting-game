import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4184/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);
const shot = async (name, angleOff, yaw) => {
  await p.evaluate(({ angleOff, yaw }) => {
    const f = window.__fps, v = f.vehicle, w = f.world;
    v.teleport(0, 120, yaw);
    // stand on the sunlit side so the paint is not in shadow
    const sun = w.sun.position.clone().sub(w.sun.target.position).normalize();
    const a = Math.atan2(sun.z, sun.x) + angleOff;
    const dist = 5.2;
    const px = v.pos.x + Math.cos(a) * dist;
    const pz = v.pos.z + Math.sin(a) * dist;
    f.player.teleport(px, pz);
    const look = Math.atan2(-(v.pos.x - px), -(v.pos.z - pz));
    f.look(look, -0.13);
    f.simulate(0.5);
  }, { angleOff, yaw });
  await sleep(350);
  await p.screenshot({ path: `/downloads/${name}.png` });
};
await shot('look-front34', 0.55, 0.6);
await shot('look-rear34', 2.6, 0.6);
await shot('look-side', 1.6, 1.5);
await shot('look-front', 0.0, 0.6);
console.log('done');
await b.close();
