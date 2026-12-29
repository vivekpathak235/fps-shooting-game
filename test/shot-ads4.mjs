import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(500);
for (const id of ['ak47', 'm416', 'pistol']) {
  await p.evaluate((id) => {
    const { weapons, player } = window.__fps;
    weapons.switchTo(id);
    weapons.guns[id].state.mag = weapons.guns[id].config.magSize;
    window.__fps.setPos(4, 6);
    player.lookAt(0.42, -0.03);
    window.__fps.setAds(true);
    window.__fps.simulate(0.8);
    window.__fps.advance(0.1);
  }, id);
  await sleep(120);
  await p.screenshot({ path: `/downloads/adsfix-${id}.png` });
}
await b.close();
