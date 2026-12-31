import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto((process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const info = await p.evaluate(() => {
  const f = window.__fps; const { weapons, player } = f;
  weapons.switchTo('ak47');
  try { const g = weapons.guns.ak47; g.state.mag = g.config.magSize; } catch (e) {}
  f.setPos(4, 6); player.lookAt(0.42, 0.0); f.setAds(true); f.simulate(0.9); f.advance(0.05);
  const g = weapons.guns.ak47; const THREE = f.THREE; const v = new THREE.Vector3();
  g.model.reticle.getWorldPosition(v);
  const dist = Math.abs(v.z);
  return { ringPct: +((2 * g.model.reticle.geometry.parameters.outerRadius / dist) / (2 * Math.tan((weapons.camera.fov * Math.PI) / 360)) * 100).toFixed(1), ads: +weapons.adsT.toFixed(2) };
});
await sleep(160);
await p.screenshot({ path: '/downloads/ads-live-deployed.png' });
console.log(JSON.stringify(info));
await b.close();
