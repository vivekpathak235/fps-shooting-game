import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto((process.env.URL || 'http://localhost:4188/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
for (const id of ['ak47', 'm416', 'pistol']) {
  const info = await p.evaluate((id) => {
    const f = window.__fps;
    const { weapons, player } = f;
    weapons.switchTo(id);
    try { const g = weapons.guns[id]; g.state.mag = g.config.magSize; } catch (e) {}
    f.setPos(4, 6);
    player.lookAt(0.42, 0.0);
    f.setAds(true);
    f.simulate(0.9);
    f.advance(0.05);
    const cam = weapons.camera;
    const g = weapons.guns[id];
    const THREE = f.THREE;
    const v = new THREE.Vector3();
    g.model.reticle.getWorldPosition(v);
    const dist = Math.abs(v.z);
    const ringPct = (2 * g.model.reticle.geometry.parameters.outerRadius / dist) / (2 * Math.tan((cam.fov * Math.PI) / 360)) * 100;
    return { dist: +dist.toFixed(3), fov: +cam.fov.toFixed(1), ringPct: +ringPct.toFixed(1), adsEye: g.model.adsEye };
  }, id);
  await sleep(150);
  await p.screenshot({ path: `/downloads/sight-${id}.png` });
  console.log(id, JSON.stringify(info));
}
await b.close();
