import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 600 });
await p.goto((process.env.URL || 'http://localhost:4188/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
const out = await p.evaluate(() => {
  const f = window.__fps; const w = f.world; const THREE = f.THREE;
  const s = w.spawn.clone();
  const half = 0.4, height = 1.7;
  const free = (x, z, cols) => {
    const gy = w.groundHeightAt(x, z);
    const box = new THREE.Box3(new THREE.Vector3(x - half, gy + 0.05, z - half), new THREE.Vector3(x + half, gy + height, z + half));
    for (const b of cols) if (b.intersectsBox(box)) return false;
    return true;
  };
  const before = free(s.x, s.z, w.colliders);
  // inject a crate-sized collider right on the spawn point, then run the same
  // ring search the guard uses
  const blocked = w.colliders.concat([new THREE.Box3(new THREE.Vector3(s.x - 1.2, s.y - 0.5, s.z - 1.2), new THREE.Vector3(s.x + 1.2, s.y + 2.2, s.z + 1.2))]);
  const blockedNow = free(s.x, s.z, blocked);
  let found = null;
  for (let r = 0.5; r <= 14 && !found; r += 0.5) {
    for (let i = 0; i < 24 && !found; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      if (free(x, z, blocked)) found = { x: +x.toFixed(2), z: +z.toFixed(2), dist: +Math.hypot(x - s.x, z - s.z).toFixed(2), freeThere: free(x, z, blocked) };
    }
  }
  return { spawn: s.toArray().map((v) => +v.toFixed(2)), freeNow: before, freeWithInjectedCrate: blockedNow, moved: found };
});
console.log(JSON.stringify(out));
await b.close();
