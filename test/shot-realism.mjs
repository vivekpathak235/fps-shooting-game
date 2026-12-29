import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errs = [];
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(800);
const views = [
  ['closeup', 12, 44, 0.4, -0.85],
  ['sunlit', 18, 100, 0.05, -0.04],
  ['street', 18, 60, 0.02, -0.03],
];
for (const [name, x, z, yaw, pitch] of views) {
  await p.evaluate(({ x, z, yaw, pitch }) => {
    const { player } = window.__fps;
    player.teleport(x, z);
    window.__fps.look(yaw, pitch);
    window.__fps.advance(0.4);
  }, { x, z, yaw, pitch });
  await sleep(350);
  await p.screenshot({ path: `/downloads/re-${name}.png` });
  console.log('shot', name);
}
const st = await p.evaluate(() => {
  const { renderer, scene, camera } = window.__fps;
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
  return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, errors: window.__fps.state().errors };
});
console.log('draws', st.calls, 'tris', st.tris, 'errors', JSON.stringify(st.errors), 'console', JSON.stringify(errs.slice(0, 4)));
await b.close();
