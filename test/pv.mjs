import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
await p.evaluate(() => { const f = window.__fps; f.setPos(0, 38); f.look(0.35, 0); f.simulate(0.2); f.renderOnce(); });
await sleep(150);
await p.screenshot({ path: '/downloads/p0.png' });
// hide only the chunk scatter (the four pooled props), keep every other instanced mesh
await p.evaluate(() => {
  const f = window.__fps;
  const g = f.scene.getObjectByName('chunk-terrain');
  g.children.forEach((c) => { if (c.isInstancedMesh) c.visible = false; });
  f.renderOnce();
});
await sleep(150);
await p.screenshot({ path: '/downloads/p1.png' });
await b.close();
console.log('done');
