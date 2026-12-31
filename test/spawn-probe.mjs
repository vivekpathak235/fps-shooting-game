import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 600 });
await p.goto((process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
const out = await p.evaluate(() => {
  const f = window.__fps;
  const w = f.world;
  const THREE = f.THREE;
  const s = w.spawn;
  const contains = w.colliders.filter((b) => b.containsPoint(s)).length;
  const half = 0.4, h = 1.7;
  const cap = new THREE.Box3(new THREE.Vector3(s.x - half, s.y + 0.05, s.z - half), new THREE.Vector3(s.x + half, s.y + h, s.z + half));
  const overlap = w.colliders.filter((b) => b.intersectsBox(cap));
  // nearest colliders around the spawn, by centre distance
  const near = w.colliders
    .map((b) => { const c = b.getCenter(new THREE.Vector3()); return { d: +Math.hypot(c.x - s.x, c.z - s.z).toFixed(2), y0: +b.min.y.toFixed(2), y1: +b.max.y.toFixed(2) }; })
    .sort((a, b) => a.d - b.d).slice(0, 5);
  const st = f.state();
  return { spawn: s.toArray().map((v) => +v.toFixed(2)), colliderCount: w.colliders.length, containsPoint: contains, capsuleOverlaps: overlap.length, nearest: near, playerPos: st.pos.map((v) => +v.toFixed(2)), onGround: st.onGround };
});
console.log(JSON.stringify(out));
await b.close();
