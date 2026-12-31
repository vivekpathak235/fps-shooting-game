import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 500 });
const warns = [];
p.on('console', (m) => { warns.push(m.type() + ':' + m.text()); });
await p.goto((process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(500);
const out = await p.evaluate(() => {
  const f = window.__fps; const w = f.world; const THREE = f.THREE;
  const s = w.spawn.clone();
  const before = w.freePoint(s.x, s.z);
  // wall the spawn in: a dense grid of tall boxes out to 20 m
  const added = [];
  for (let dx = -20; dx <= 20; dx += 1.5) {
    for (let dz = -20; dz <= 20; dz += 1.5) {
      const x = s.x + dx, z = s.z + dz;
      const gy = w.groundHeightAt(x, z);
      added.push(new THREE.Box3(new THREE.Vector3(x - 0.9, gy - 1, z - 0.9), new THREE.Vector3(x + 0.9, gy + 3, z + 0.9)));
    }
  }
  const n0 = w.colliders.length;
  w.colliders.push(...added);
  const blocked = w.freePoint(s.x, s.z);
  // clean up so the rest of the page is unaffected
  w.colliders.length = n0;
  return {
    spawn: s.toArray().map((v) => +v.toFixed(2)),
    clearCall: { x: +before.x.toFixed(2), z: +before.z.toFixed(2), moved: before.moved },
    walledIn: { x: +blocked.x.toFixed(2), z: +blocked.z.toFixed(2), moved: blocked.moved, addedBoxes: added.length },
    afterCleanup: (() => { const r = w.freePoint(s.x, s.z); return { moved: r.moved }; })(),
  };
});
await sleep(200);
console.log(JSON.stringify({ ...out, warnings: warns.slice(0, 3) }));
await b.close();
