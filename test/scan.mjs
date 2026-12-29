import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(500);
await p.evaluate(() => { const f = window.__fps; f.setPos(0, 38); f.simulate(0.2); f.renderOnce(); });
const r = await p.evaluate(() => {
  const f = window.__fps;
  let meshes = 0, badPos = 0, badCol = 0, badNrm = 0, minCol = 9, samples = [];
  f.scene.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes) return;
    const g = o.geometry;
    const pa = g.attributes.position, ca = g.attributes.color, na = g.attributes.normal;
    meshes++;
    if (pa) for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) badPos++; }
    if (ca) for (let i = 0; i < ca.count; i++) { const s = ca.getX(i) + ca.getY(i) + ca.getZ(i); if (!Number.isFinite(s)) badCol++; else if (s < minCol) minCol = s; }
    if (na) for (let i = 0; i < na.count; i++) { const s = na.getX(i) + na.getY(i) + na.getZ(i); if (!Number.isFinite(s)) badNrm++; }
  });
  let hNaN = 0, hmin = 1e9, hmax = -1e9;
  for (let x = -2600; x <= 2600; x += 40) for (let z = -2600; z <= 2600; z += 40) {
    const h = f.world.terrainHeight(x, z);
    if (!Number.isFinite(h)) { hNaN++; if (samples.length < 5) samples.push([x, z, h]); }
    else { if (h < hmin) hmin = h; if (h > hmax) hmax = h; }
  }
  return { meshes, badPos, badCol, badNrm, minCol: +minCol.toFixed(3), hNaN, hmin: +hmin.toFixed(1), hmax: +hmax.toFixed(1), samples };
});
console.log(JSON.stringify(r));
await b.close();
