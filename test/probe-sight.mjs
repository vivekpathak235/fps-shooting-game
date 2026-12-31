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
  const rc = new THREE.Raycaster();
  const cam = weapons.camera;
  cam.updateMatrixWorld();
  const res = [];
  for (const [dx, dy] of [[0,0],[0,-12],[12,0],[-12,0],[0,12],[0,-25],[0,25]]) {
    const ndc = new THREE.Vector2(dx / (1100 / 2), -dy / (620 / 2));
    rc.setFromCamera(ndc, cam);
    const root = weapons.scene || g.model.group;
    const hits = rc.intersectObjects([root], true).filter((h) => h.object.isMesh).slice(0, 6).map((h) => {
      const m = Array.isArray(h.object.material) ? h.object.material[0] : h.object.material;
      return {
        d: +h.distance.toFixed(3),
        geo: h.object.geometry && h.object.geometry.type,
        optic: !!(h.object.userData && h.object.userData.optic),
        col: m && m.color ? '#' + m.color.getHexString() : null,
        mat: m && m.type,
        box: h.object.geometry && h.object.geometry.parameters ? JSON.stringify(h.object.geometry.parameters) : '',
        pos: h.object.position.toArray().map((v) => +v.toFixed(3)),
      };
    });
    res.push({ at: [dx, dy], hits });
  }
  const g = weapons.guns.ak47;
  return {
    adsEye: g.model.adsEye, adsScale: g.model.adsScale, adsPos: g.model.adsPos.toArray(),
    fov: cam.fov, camPos: cam.position.toArray().map((v) => +v.toFixed(3)),
    reticleWorld: (() => { const v = new THREE.Vector3(); g.model.reticle.getWorldPosition(v); return v.toArray().map((x) => +x.toFixed(3)); })(),
    res,
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
