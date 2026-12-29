import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(600);
const variants = [
  { tag: 'a', s: 0.58, ze: 0.75, fov: 28 },
  { tag: 'b', s: 0.5, ze: 0.95, fov: 24 },
  { tag: 'c', s: 0.42, ze: 1.2, fov: 22 },
];
for (const v of variants) {
  for (const id of ['ak47', 'm416']) {
    await p.evaluate(({ id, v }) => {
      const { weapons, player } = window.__fps;
      weapons.switchTo(id);
      const g = weapons.guns[id];
      g.state.mag = g.config.magSize;
      g.model.adsScale = v.s;
      g.model.adsEye = v.ze;
      weapons.adsFov = v.fov;
      window.__fps.setPos(4, 6);
      player.lookAt(0.42, -0.03);
      window.__fps.setAds(true);
      window.__fps.simulate(0.8);
      window.__fps.advance(0.1);
    }, { id, v });
    await sleep(200);
    await p.screenshot({ path: `/downloads/adsvar-${id}-${v.tag}.png` });
  }
}
await b.close();
