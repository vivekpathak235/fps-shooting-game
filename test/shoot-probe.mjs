import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
const out = await p.evaluate(() => {
  const f = window.__fps;
  const THREE = f.THREE;
  const w = f.world;
  const spots = [[0, 38], [18, 80], [-40, 60], [60, -30]];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7]];
  const rows = [];
  const rc = new THREE.Raycaster();
  for (const [x, z] of spots) {
    f.setPos(x, z);
    f.simulate(0.6);
    const st = f.state();
    const origin = new THREE.Vector3(st.pos[0], st.pos[1] + 1.6, st.pos[2]);
    for (const [dx, dz] of dirs) {
      const dir = new THREE.Vector3(dx, 0, dz).normalize();
      rc.set(origin, dir);
      rc.far = 200;
      const hits = rc.intersectObjects(w.targets, true);
      const h = hits.find((h) => h.distance > 0.2);
      rows.push({ spot: [x, z], dir: [dx, dz], d: h ? +h.distance.toFixed(2) : null, pt: h ? [+h.point.x.toFixed(2), +h.point.y.toFixed(2), +h.point.z.toFixed(2)] : null });
    }
  }
  return { rows, targets: w.targets.length };
});
console.log(JSON.stringify(out));
await b.close();
