import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);
const shots = [
  ['village', 18, 58, 0.0, -0.03],
  ['quarry', 62, 2, -1.15, -0.03],
  ['bunker', -60, -54, 0.785, -0.02],
  ['field', 44, 48, -0.75, -0.02],
];
for (const [name, x, z, yaw, pitch] of shots) {
  const stats = await p.evaluate(({ x, z, yaw, pitch }) => {
    const { player, renderer, scene, camera } = window.__fps;
    player.teleport(x, z);
    window.__fps.look(yaw, pitch);
    window.__fps.advance(0.3);
    renderer.clear();
    renderer.render(scene, camera);
    return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  }, { x, z, yaw, pitch });
  console.log(name, JSON.stringify(stats));
  await sleep(200);
  await p.screenshot({ path: `/downloads/live-map-${name}.png` });
}
await b.close();
