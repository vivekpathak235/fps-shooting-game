import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(500);
const out = await p.evaluate(() => {
  const f = window.__fps;
  const { weapons, player } = f;
  weapons.switchTo('ak47');
  f.setPos(4, 6);
  player.lookAt(0.42, -0.03);
  f.setAds(true);
  f.simulate(1.0);
  f.advance(0.05);
  const THREE = f.THREE;
  const cam = weapons.camera;
  cam.updateMatrixWorld();
  const g = weapons.guns.ak47;
  g.model.group.updateMatrixWorld(true);
  const rows = [];
  const v = new THREE.Vector3();
  g.model.group.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    const c = bb.getCenter(new THREE.Vector3());
    const pr = c.clone().project(cam);
    const inCentre = Math.abs(pr.x) < 0.12 && Math.abs(pr.y) < 0.12;
    if (!inCentre) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    rows.push({
      geo: o.geometry.type,
      p: o.geometry.parameters ? JSON.stringify(o.geometry.parameters).slice(0, 70) : '',
      mat: m && m.type, col: m && m.color ? '#' + m.color.getHexString() : null,
      op: m && m.opacity, vis: o.visible, optic: !!o.userData.optic,
      ndc: [+pr.x.toFixed(3), +pr.y.toFixed(3)],
      world: c.toArray().map((x) => +x.toFixed(3)),
      dist: +cam.position.distanceTo(c).toFixed(3),
    });
  });
  rows.sort((a, b) => a.dist - b.dist);
  return { adsEye: g.model.adsEye, fov: cam.fov, rows };
});
console.log('adsEye', out.adsEye, 'fov', out.fov);
for (const r of out.rows) console.log(`${r.dist} ${r.geo} ${r.mat} ${r.col} op=${r.op} vis=${r.vis} optic=${r.optic} ndc=${r.ndc} world=${r.world} ${r.p}`);
await b.close();
