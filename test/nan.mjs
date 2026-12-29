import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(500);
const r = await p.evaluate(() => {
  const f = window.__fps;
  f.setPos(0, 38); f.simulate(0.2);
  const out = [];
  f.scene.traverse((o) => {
    if (!o.isInstancedMesh) return;
    const a = o.instanceMatrix.array;
    let bad = 0, huge = 0, zero = 0, first = null;
    for (let i = 0; i < o.count; i++) {
      let finite = true;
      for (let k = 0; k < 16; k++) if (!Number.isFinite(a[i * 16 + k])) { finite = false; break; }
      if (!finite) { bad++; if (first === null) first = i; continue; }
      const sx = Math.hypot(a[i * 16], a[i * 16 + 1], a[i * 16 + 2]);
      const sy = Math.hypot(a[i * 16 + 4], a[i * 16 + 5], a[i * 16 + 6]);
      if (sx > 40 || sy > 40) huge++;
      if (sx < 1e-4 || sy < 1e-4) zero++;
    }
    out.push({ count: o.count, geo: o.geometry.type, bad, huge, zero, first });
  });
  return out;
});
console.log(JSON.stringify(r));
await b.close();
