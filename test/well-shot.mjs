import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const info = await p.evaluate(() => {
  const f = window.__fps;
  // the well sits at the settlement's origin: (374, 660)
  const wx = 374, wz = 660;
  const y = f.world.groundHeightAt(wx, wz + 11);
  f.setPos(wx + 0.4, wz + 11);
  f.simulate(1.2);
  const cam = f.camera;
  cam.position.set(wx + 0.4, y + 1.7, wz + 11);
  cam.lookAt(wx, y + 1.1, wz);
  cam.updateProjectionMatrix();
  f.renderOnce();
  return { ground: +y.toFixed(2), cam: cam.position.toArray().map((v) => +v.toFixed(2)) };
});
await sleep(150);
await p.screenshot({ path: '/downloads/well-outside.png' });
console.log(JSON.stringify(info));
await b.close();
