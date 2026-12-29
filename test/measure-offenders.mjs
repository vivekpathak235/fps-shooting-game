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

const info = await p.evaluate(() => {
  const { weapons } = window.__fps;
  weapons.switchTo('ak47');
  const g = weapons.guns.ak47;
  g.model.adsEye = 0.6;
  g.model.adsScale = 0.85;
  weapons.adsFov = 22;
  window.__fps.setAds(true);
  window.__fps.simulate(1.0);
  window.__fps.advance(0.05);
  const cam = weapons.camera;
  cam.updateMatrixWorld();
  const group = g.model.group;
  group.updateMatrixWorld(true);
  const THREE = window.__fps.THREE;
  const v = new THREE.Vector3();
  const offenders = [];
  const visibleChain = (o) => {
    let q = o;
    while (q) {
      if (!q.visible) return false;
      if (q.userData && (q.userData.stock || q.userData.hands)) return false;
      q = q.parent;
    }
    return true;
  };
  group.traverse((o) => {
    if (!o.isMesh || o.userData.optic) return;
    if (!visibleChain(o)) return;
    const pos = o.geometry.attributes.position;
    let best = 999;
    let bestPt = null;
    for (let i = 0; i < pos.count; i++) {
      const w = v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).clone();
      const ndc = w.clone().project(cam);
      const y = (0.5 - ndc.y * 0.5) * 100;
      if (y < best) {
        best = y;
        bestPt = w;
      }
    }
    offenders.push({
      y: Number(best.toFixed(1)),
      geo: o.geometry.type,
      col: o.material && o.material.color ? o.material.color.getHexString() : '-',
      dist: Number((-bestPt.z).toFixed(2)),
      worldY: Number(bestPt.y.toFixed(3)),
    });
  });
  offenders.sort((a, b) => a.y - b.y);
  return offenders.slice(0, 6);
});
console.log(JSON.stringify(info, null, 1));
await b.close();
