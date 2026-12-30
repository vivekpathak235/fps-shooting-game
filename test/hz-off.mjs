import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
for (const shot of [{ id: 'alpine', x: 700, z: -700, yaw: 2.356 }, { id: 'spawn', x: 0, z: 38, yaw: 0 }]) {
  for (const on of [true, false]) {
    await p.evaluate((shot, on) => {
      const f = window.__fps;
      f.setQuality('low');
      const h = f.scene.getObjectByName('horizon');
      if (h) h.visible = on;
      f.setPos(shot.x, shot.z);
      f.look(shot.yaw, -0.01);
      f.simulate(2.2);
      f.renderOnce();
    }, shot, on);
    await sleep(150);
    await p.screenshot({ path: `/downloads/hzoff-${shot.id}-${on ? 'on' : 'off'}.png` });
  }
}
console.log('done');
await b.close();
