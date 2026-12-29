import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 500, height: 300 });
await p.goto('http://localhost:4173/?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
const out = await p.evaluate(() => {
  const w = window.__fps.world;
  const clear = (x, z, r) => {
    for (const b of w.colliders) {
      const cx = Math.max(b.min.x, Math.min(x, b.max.x));
      const cz = Math.max(b.min.z, Math.min(z, b.max.z));
      if (Math.hypot(x - cx, z - cz) < r) return false;
    }
    return true;
  };
  const res = [];
  for (let x = -140; x <= 140; x += 4) {
    for (let z = -140; z <= 140; z += 4) {
      if (!clear(x, z, 5.5)) continue;
      const h = w.groundHeightAt(x, z);
      const slope = Math.max(
        Math.abs(w.groundHeightAt(x + 3, z) - h), Math.abs(w.groundHeightAt(x - 3, z) - h),
        Math.abs(w.groundHeightAt(x, z + 3) - h), Math.abs(w.groundHeightAt(x, z - 3) - h)
      ) / 3;
      if (slope > 0.1) continue;
      const dSpawn = Math.hypot(x - 0, z - 38);
      const surf = w.surfaceAt(x, z);
      res.push({ x, z, slope: +slope.toFixed(3), surf, dSpawn: +dSpawn.toFixed(0) });
    }
  }
  res.sort((a, b) => a.dSpawn - b.dSpawn);
  return { total: res.length, near: res.slice(0, 10), roads: res.filter(r => r.surf !== 'grass').slice(0, 6) };
});
console.log(JSON.stringify(out));
await b.close();
