import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const p = await b.newPage();
p.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 300)));
p.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 300)));
await p.setViewport({ width: 1100, height: 620 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(600);
const st = await p.evaluate(() => {
  const { weapons, player } = window.__fps;
  weapons.switchTo('ak47');
  window.__fps.setPos(4, 6);
  player.lookAt(0.42, -0.03);
  window.__fps.setAds(true);
  window.__fps.simulate(0.9);
  window.__fps.advance(0.1);
  return { ads: player.adsT, fov: weapons.camera.fov, reticle: weapons.guns.ak47.model.reticle ? 'yes' : 'no', errs: window.__fps.state().errors };
});
console.log('state', JSON.stringify(st));
try {
  await p.screenshot({ path: '/downloads/optic-probe.png' });
  console.log('screenshot ok');
} catch (e) {
  console.log('screenshot failed:', e.message);
}
await b.close();
