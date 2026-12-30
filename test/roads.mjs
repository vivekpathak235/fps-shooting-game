import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4184/';
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(800);

const st0 = await p.evaluate(() => {
  const s = window.__fps.state();
  return { roads: s.roads, chunks: s.chunks, draws: s.drawCalls, tris: s.triangles, errors: s.errors };
});
console.log('roads', JSON.stringify(st0.roads, null, 1));
console.log('chunks', JSON.stringify(st0.chunks), 'draws', st0.draws, 'tris', st0.tris, 'errors', st0.errors);

const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

const spots = [
  ['road-valley', [26, 128], [30, 190], -0.02],
  ['road-alpine', [190, -252], [262, -302], -0.03],
  ['road-ridge', [340, 110], [430, 160], -0.02],
  ['road-forest', [-380, -304], [-444, -356], -0.02],
  ['viaduct-below', [-700, 232], [-704, 318], 0.06],
  ['viaduct-deck', [-700, 318], [-756, 325], -0.02],
  ['viaduct-side', [-620, 250], [-720, 320], 0.02],
];

for (const [name, from, to, pitch] of spots) {
  const yaw = yawTo(from, to);
  const info = await p.evaluate(
    ({ x, z, yaw, pitch }) => {
      const f = window.__fps;
      f.setPos(x, z);
      f.look(yaw, pitch);
      f.simulate(1.2);
      f.simulate(1.2);
      f.renderOnce();
      const s = f.state();
      return { y: +s.pos[1].toFixed(2), onGround: s.onGround, draws: s.drawCalls, tris: s.triangles, errors: s.errors };
    },
    { x: from[0], z: from[1], yaw, pitch }
  );
  await sleep(350);
  await p.screenshot({ path: `/downloads/rd-${name}.png` });
  console.log(name, JSON.stringify(info));
}
await b.close();
