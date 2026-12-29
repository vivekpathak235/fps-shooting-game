import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 500 });
const errs=[]; p.on('pageerror', e=>errs.push(e.message));
await p.goto('http://localhost:4173/?nofs=1', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await p.click('#start');
await new Promise(r=>setTimeout(r,600));
const out = await p.evaluate(() => {
  const { player, chunks, scene, camera } = window.__fps;
  player.teleport(250, 40);
  for (let i=0;i<20;i++) window.__fps.simulate(0.1);
  const list = [...chunks.chunks.entries()].slice(0,6).map(([k,c]) => {
    const g = c.mesh.geometry; g.computeBoundingBox();
    const bb = g.boundingBox;
    return { k, seg: c.seg, minY: +bb.min.y.toFixed(2), maxY: +bb.max.y.toFixed(2), minX: +bb.min.x.toFixed(0), maxX: +bb.max.x.toFixed(0), vis: c.mesh.visible, par: !!c.mesh.parent };
  });
  return { n: chunks.chunks.size, pending: chunks.stats.pending, playerY: +player.pos.y.toFixed(2), camY: +camera.position.y.toFixed(2), far: camera.far, list, kids: scene.children.length };
});
console.log(JSON.stringify(out));
console.log('errors', JSON.stringify(errs.slice(0,2)));
await b.close();
