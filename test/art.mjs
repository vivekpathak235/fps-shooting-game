import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4184/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(800);
await p.evaluate(() => { const f = window.__fps; f.setPos(0, 38); f.look(0.35, 0); f.simulate(0.2); f.renderOnce(); });
await sleep(250);
await p.screenshot({ path: '/downloads/art-all.png' });
const info = await p.evaluate(() => {
  const f = window.__fps;
  const out = [];
  f.scene.traverse((o) => {
    if (o.isInstancedMesh) out.push({ count: o.count, cap: o.instanceMatrix.count, geo: o.geometry.type, mat: o.material.type, fog: o.material.fog, vis: o.visible });
  });
  return out;
});
console.log(JSON.stringify(info));
for (let i = 0; i < 4; i++) {
  await p.evaluate((i) => {
    const f = window.__fps;
    let n = 0;
    f.scene.traverse((o) => { if (o.isInstancedMesh) { if (n === i) o.visible = false; n++; } });
    f.renderOnce();
  }, i);
  await sleep(200);
  await p.screenshot({ path: `/downloads/art-hide${i}.png` });
  await p.evaluate(() => { window.__fps.scene.traverse((o) => { if (o.isInstancedMesh) o.visible = true; }); window.__fps.renderOnce(); });
  await sleep(120);
}
await b.close();
console.log('done');
