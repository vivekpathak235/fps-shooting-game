import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto('http://localhost:4188/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const out = await p.evaluate(() => {
  const f = window.__fps; const { weapons, player } = f;
  const rows = [];
  for (const id of ['ak47', 'm416']) {
    weapons.switchTo(id);
    const g = weapons.guns[id];
    f.setPos(4, 6); player.lookAt(0.42, 0.0); f.setAds(true); f.simulate(0.9); f.advance(0.05);
    const cam = weapons.camera; const THREE = f.THREE; const v = new THREE.Vector3();
    g.model.reticle.getWorldPosition(v);
    const d = Math.abs(v.z);
    const ringPct = (2 * g.model.reticle.geometry.parameters.outerRadius / d) / (2 * Math.tan((cam.fov * Math.PI) / 360)) * 100;
    let topY = 100;
    g.model.group.updateMatrixWorld(true);
    g.model.group.traverse((o) => {
      if (!o.isMesh || o.userData.optic) return;
      const pos = o.geometry.attributes.position; if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        if (v.z > -0.06) continue;
        v.project(cam);
        if (v.z < -1 || v.z > 1) continue;
        const y = (0.5 - v.y * 0.5) * 100;
        if (y > 0 && y < topY) topY = y;
      }
    });
    rows.push({ id, ringPct: +ringPct.toFixed(1), bodyTopPct: +topY.toFixed(0) });
  }
  return rows;
});
await sleep(160);
await p.screenshot({ path: '/downloads/ak-pose-alt-mount.png' });
console.log(JSON.stringify(out));
await b.close();
