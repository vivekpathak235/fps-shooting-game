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
// open grass at (200,200): nothing behind the truck, so the silhouette reads
// against sky. The camera always stands on the sun side, and the truck is
// rotated to present each face, so every shot is lit instead of backlit.
const SPOT = [200, 200];
const shot = async (name, yawOff) => {
  await p.evaluate(({ yawOff, SPOT }) => {
    const f = window.__fps, v = f.vehicle, w = f.world;
    const sun = w.sun.position.clone().sub(w.sun.target.position).normalize();
    const a = Math.atan2(sun.z, sun.x);
    const dist = 5.2;
    const px = SPOT[0] + Math.cos(a) * dist;
    const pz = SPOT[1] + Math.sin(a) * dist;
    const yawFront = Math.atan2(-Math.cos(a), -Math.sin(a));
    v.teleport(SPOT[0], SPOT[1], yawFront + yawOff);
    f.player.teleport(px, pz);
    f.look(Math.atan2(-(v.pos.x - px), -(v.pos.z - pz)), -0.13);
    f.simulate(0.5);
  }, { yawOff, SPOT });
  await sleep(300);
  await p.screenshot({ path: `/downloads/${name}.png` });
};
await shot('look-front', 0);
await shot('look-front34', 0.62);
await shot('look-side', Math.PI / 2);
await shot('look-rear34', Math.PI + 0.55);
console.log('done');
await b.close();
