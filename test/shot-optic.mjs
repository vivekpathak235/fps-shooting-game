import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(500);
for (const id of ['ak47', 'm416']) {
  await p.evaluate((id) => {
    const { weapons, player } = window.__fps;
    weapons.switchTo(id);
    weapons.guns[id].state.mag = weapons.guns[id].config.magSize;
    window.__fps.setPos(4, 6);
    player.lookAt(0.42, -0.03);
    window.__fps.setAds(true);
    window.__fps.simulate(0.9);
    window.__fps.advance(0.1);
  }, id);
  await sleep(150);
  await p.screenshot({ path: `/downloads/optic-${id}.png` });
}
await p.setViewport({ width: 420, height: 860 });
await sleep(500);
await p.evaluate(() => window.dispatchEvent(new Event('resize')));
await sleep(400);
await p.evaluate(() => {
  const { weapons, player } = window.__fps;
  weapons.switchTo('ak47');
  player.lookAt(0.42, -0.03);
  window.__fps.setAds(true);
  window.__fps.simulate(0.9);
  window.__fps.advance(0.1);
});
await sleep(300);
await p.screenshot({ path: '/downloads/optic-ak47-portrait.png' });
await b.close();
