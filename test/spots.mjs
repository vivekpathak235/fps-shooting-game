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
const spot = (process.env.SPOT || '200,200').split(',').map(Number);
const offs = [0.55, -0.55, 1.9, 2.5];
for (const off of offs) {
  await p.evaluate(({x,z,off}) => {
    const f = window.__fps, v = f.vehicle, w = f.world;
    v.teleport(x, z, 0.6);
    const sun = w.sun.position.clone().sub(w.sun.target.position).normalize();
    const a = Math.atan2(sun.z, sun.x) + off;
    const dist = 5.2;
    const px = v.pos.x + Math.cos(a) * dist, pz = v.pos.z + Math.sin(a) * dist;
    f.player.teleport(px, pz);
    f.look(Math.atan2(-(v.pos.x - px), -(v.pos.z - pz)), -0.13);
    f.simulate(0.5);
  }, {x:spot[0], z:spot[1], off});
  await sleep(300);
  await p.screenshot({ path: `/downloads/off-${off}.png` });
}
console.log('done');
await b.close();
