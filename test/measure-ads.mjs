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

const combos = [
  { ze: 0.6, s: 0.85, fov: 10.5 },
  { ze: 0.6, s: 0.85, fov: 9.5 },
  { ze: 0.6, s: 0.85, fov: 11 },
  { ze: 0.6, s: 0.85, fov: 10 },
];

const measure = (id, c) =>
  p.evaluate(({ id, c }) => {
    const { weapons } = window.__fps;
    weapons.switchTo(id);
    const g = weapons.guns[id];
    g.model.adsEye = c.ze;
    g.model.adsScale = c.s;
    weapons.adsFov = c.fov;
    window.__fps.setAds(true);
    window.__fps.simulate(1.0);
    window.__fps.advance(0.05);
    const cam = weapons.camera;
    cam.updateMatrixWorld();
    const group = g.model.group;
    group.updateMatrixWorld(true);
    const THREE = window.__fps.THREE;
    const v = new THREE.Vector3();
    const proj = (pt) => {
      v.copy(pt).project(cam);
      return { x: (v.x * 0.5 + 0.5) * 100, y: (0.5 - v.y * 0.5) * 100 };
    };
    const retWorld = new THREE.Vector3();
    g.model.reticle.getWorldPosition(retWorld);
    const ret = proj(retWorld);
    const visibleChain = (o) => {
      let q = o;
      while (q) {
        if (!q.visible) return false;
        if (q.userData && (q.userData.stock || q.userData.hands)) return false;
        q = q.parent;
      }
      return true;
    };
    let topBody = 999;
    let botBody = -999;
    group.traverse((o) => {
      if (!o.isMesh || o.userData.optic) return;
      if (!visibleChain(o)) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const s = proj(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).clone());
        if (s.y < topBody) topBody = s.y;
        if (s.y > botBody) botBody = s.y;
      }
    });
    return { ret, topBody, botBody, fov: cam.fov, dist: -retWorld.z, radius: g.model.reticle.geometry.parameters.radius };
  }, { id, c });

for (const id of ['ak47', 'm416']) {
  for (const c of combos) {
    const m = await measure(id, c);
    const ringPct = (2 * m.radius / m.dist) / (2 * Math.tan((m.fov * Math.PI) / 360)) * 100;
    console.log(`${id} fov=${c.fov} | reticle(${m.ret.x.toFixed(1)}%,${m.ret.y.toFixed(1)}%) | body covers bottom ${(100 - m.topBody).toFixed(0)}% | ring ${ringPct.toFixed(1)}% of frame height`);
  }
}

await p.setViewport({ width: 420, height: 860 });
await sleep(400);
await p.evaluate(() => window.dispatchEvent(new Event('resize')));
await sleep(400);
for (const c of combos) {
  const m = await measure('ak47', c);
  const ringPct = (2 * m.radius / m.dist) / (2 * Math.tan((m.fov * Math.PI) / 360)) * 100;
  console.log(`PORTRAIT ak47 fov=${c.fov} | reticle(${m.ret.x.toFixed(1)}%,${m.ret.y.toFixed(1)}%) | covers bottom ${(100 - m.topBody).toFixed(0)}% | ring ${ringPct.toFixed(1)}%`);
}
await b.close();
