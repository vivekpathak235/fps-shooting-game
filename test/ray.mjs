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
const out = await p.evaluate(async () => {
  const f = window.__fps, v = f.vehicle, w = f.world;
  const sun = w.sun.position.clone().sub(w.sun.target.position).normalize();
  const a = Math.atan2(sun.z, sun.x);
  const px = 200 + Math.cos(a) * 5.2, pz = 200 + Math.sin(a) * 5.2;
  v.teleport(200, 200, Math.atan2(-Math.cos(a), -Math.sin(a)));
  f.player.teleport(px, pz);
  f.look(Math.atan2(-(v.pos.x - px), -(v.pos.z - pz)), -0.13);
  f.simulate(0.5);
  const THREE = window.__three || null;
  return { needThree: !THREE };
});
// use the page's own three via the camera's constructor chain
const res = await p.evaluate(() => {
  const f = window.__fps;
  const cam = f.camera || (f.state && null);
  return { hasCam: !!cam };
});
console.log(JSON.stringify(out), JSON.stringify(res));
await b.close();
