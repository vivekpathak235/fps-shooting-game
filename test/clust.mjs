import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
const r = await p.evaluate(() => {
  const f = window.__fps; const T = f.THREE;
  f.setPos(0, 38); f.simulate(0.2);
  const out = [];
  const meshes = [];
  f.scene.traverse((o) => { if (o.isInstancedMesh && o.count > 0) meshes.push(o); });
  for (const m of meshes) {
    const mm = new T.Matrix4(); const v = new T.Vector3();
    const grid = new Map();
    let top = null;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, mm); v.setFromMatrixPosition(mm);
      const k = Math.round(v.x / 10) + ',' + Math.round(v.z / 10);
      grid.set(k, (grid.get(k) || 0) + 1);
      if (!top || v.y > top.y) top = { i, x: +v.x.toFixed(1), y: +v.y.toFixed(1), z: +v.z.toFixed(1) };
    }
    let densest = null;
    for (const [k, n] of grid) if (!densest || n > densest[1]) densest = [k, n];
    out.push({ count: m.count, geo: m.geometry.type, colour: m.material.color.getHexString(), densest, highest: top, ground: top ? +f.world.terrainHeight(top.x, top.z).toFixed(1) : null });
  }
  return out;
});
console.log(JSON.stringify(r, null, 1));
await b.close();
