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
const SPOT = [200, 200];
const shot = async (name, off) => {
  await p.evaluate(({ off, SPOT }) => {
    const f = window.__fps, v = f.vehicle, w = f.world;
    v.teleport(SPOT[0], SPOT[1], 0.6);
    const sun = w.sun.position.clone().sub(w.sun.target.position).normalize();
    const a = Math.atan2(sun.z, sun.x) + off;
    const dist = 5.2;
    const px = v.pos.x + Math.cos(a) * dist;
    const pz = v.pos.z + Math.sin(a) * dist;
    f.player.teleport(px, pz);
    f.look(Math.atan2(-(v.pos.x - px), -(v.pos.z - pz)), -0.13);
    f.simulate(0.5);
  }, { off, SPOT });
  await sleep(300);
  await p.screenshot({ path: `/downloads/${name}.png` });
};
await shot('look-front', 0.0);
await shot('look-front34', -0.55);
await shot('look-side', 1.35);
await shot('look-rear34', 2.4);
console.log('done');
await b.close();
