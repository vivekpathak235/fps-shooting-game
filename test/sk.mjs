import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 540 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
await p.evaluate(() => { const f = window.__fps; f.setPos(0, 38); f.look(0.35, 0); f.renderOnce(); });
await sleep(200);
await p.screenshot({ path: '/downloads/sk-base.png' });
const info = await p.evaluate(() => {
  const f = window.__fps; const T = f.THREE;
  const g = f.scene.getObjectByName('chunk-terrain');
  const meshes = g.children.filter((c) => c.isMesh && !c.isInstancedMesh);
  let skirtIdx = 0, gridIdx = 0, deg = 0;
  for (const m of meshes) {
    const pa = m.geometry.attributes.position; const ia = m.geometry.index;
    let N = Math.round(Math.sqrt(pa.count));
    while (N > 2 && N * N + 4 * (N - 1) !== pa.count) N--;
    const grid = (N - 1) * (N - 1) * 6;
    gridIdx += grid; skirtIdx += ia.count - grid;
  }
  // strip the skirt from every chunk
  for (const m of meshes) {
    const pa = m.geometry.attributes.position; const ia = m.geometry.index;
    let N = Math.round(Math.sqrt(pa.count));
    while (N > 2 && N * N + 4 * (N - 1) !== pa.count) N--;
    const grid = (N - 1) * (N - 1) * 6;
    const arr = new Uint32Array(ia.array.slice(0, grid));
    m.geometry.setIndex(new T.BufferAttribute(arr, 1));
  }
  f.renderOnce();
  return { meshes: meshes.length, gridIdx, skirtIdx };
});
console.log('SK', JSON.stringify(info));
await sleep(200);
await p.screenshot({ path: '/downloads/sk-noskirt.png' });
await b.close();
