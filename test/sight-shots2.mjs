import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto((process.env.URL || 'http://localhost:4188/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const shots = [
  ['ak47', null, 'sight-ak47-v2'],
  ['m416', null, 'sight-m416-v2'],
  ['m416', { pos: [0, -0.155, -0.34] }, 'sight-m416-pose'],
];
for (const [id, pose, name] of shots) {
  const info = await p.evaluate(({ id, pose }) => {
    const f = window.__fps;
    const { weapons, player } = f;
    weapons.switchTo(id);
    const g = weapons.guns[id];
    try { g.state.mag = g.config.magSize; } catch (e) {}
    if (pose) { g.model.adsPos.set(pose.pos[0], pose.pos[1], pose.pos[2]); }
    f.setPos(4, 6);
    player.lookAt(0.42, 0.0);
    f.setAds(true);
    f.simulate(0.9);
    f.advance(0.05);
    const cam = weapons.camera;
    const THREE = f.THREE;
    const v = new THREE.Vector3();
    g.model.reticle.getWorldPosition(v);
    const dist = Math.abs(v.z);
    const ringPct = (2 * g.model.reticle.geometry.parameters.outerRadius / dist) / (2 * Math.tan((cam.fov * Math.PI) / 360)) * 100;
    // how much of the frame the gun body covers at the bottom
    let topBody = 999;
    g.model.group.updateMatrixWorld(true);
    g.model.group.traverse((o) => {
      if (!o.isMesh || o.userData.optic) return;
      const pos = o.geometry.attributes.position;
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(cam);
        const y = (0.5 - v.y * 0.5) * 100;
        if (y < topBody) topBody = y;
      }
    });
    return { ringPct: +ringPct.toFixed(1), bodyBottomPct: +(100 - topBody).toFixed(0), adsPos: g.model.adsPos.toArray() };
  }, { id, pose });
  await sleep(160);
  await p.screenshot({ path: `/downloads/${name}.png` });
  console.log(name, JSON.stringify(info));
}
await b.close();
