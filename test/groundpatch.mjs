import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 560 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
const info = await p.evaluate(() => {
  const w = window.__fps.world;
  const out = [];
  w.scene.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.color) return;
    const hex = o.material.color.getHex();
    if (hex !== 0xcfc6b6) return; // M.road colour used by groundPatch
    const n = o.geometry.attributes.normal;
    let sum = 0, up = 0, down = 0;
    for (let i = 0; i < n.count; i++) { const y = n.getY(i); sum += y; if (y > 0.1) up++; else if (y < -0.1) down++; }
    out.push({ tris: o.geometry.index ? o.geometry.index.count / 3 : 0, avgNormalY: +(sum / n.count).toFixed(3), upVerts: up, downVerts: down, side: o.material.side });
  });
  return out;
});
console.log('groundPatch meshes', JSON.stringify(info));
await p.evaluate(() => { const f = window.__fps; f.setPos(0, 52); f.look(Math.PI, -1.15); f.simulate(1.2); f.renderOnce(); });
await sleep(300);
await p.screenshot({ path: process.env.OUT || '/downloads/gp-spawn-road.png' });
await b.close();
