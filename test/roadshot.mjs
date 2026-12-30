import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:4173/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const shots = [['spawn', 0, 38, 0.35, 0], ['road0', 120, -500, 0.0, -0.05], ['road1', 120, -500, 1.6, -0.05], ['road2', 120, -500, 3.2, -0.05], ['road3', 120, -500, 4.8, -0.05]];
for (const [n, x, z, yaw, pitch] of shots) {
  const info = await p.evaluate(({ x, z, yaw, pitch }) => {
    const f = window.__fps; f.setPos(x, z); f.look(yaw, pitch); f.simulate(1.2); f.simulate(1.2); f.renderOnce();
    return { chunks: f.state().chunks.chunks, y: +f.state().pos[1].toFixed(1), ground: +f.world.terrainHeight(f.state().pos[0], f.state().pos[2]).toFixed(1) };
  }, { x, z, yaw, pitch });
  await sleep(150);
  await p.screenshot({ path: `/downloads/rd-${n}.png` });
  console.log(n, JSON.stringify(info));
}
console.log('errors', JSON.stringify(errs));
await b.close();
