import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 140)); });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);

const points = [
  { id: 'spawn', x: null, z: null, yaw: 0, pitch: -0.05 },
  { id: 'forest', x: -640, z: -840, yaw: 0.7, pitch: -0.02 },
  { id: 'alpine', x: 980, z: -980, yaw: 2.2, pitch: -0.02 },
];
const out = [];
for (const pt of points) {
  const r = await p.evaluate((pt) => {
    const f = window.__fps;
    if (pt.x !== null) f.setPos(pt.x, pt.z);
    f.look(pt.yaw, pt.pitch);
    f.simulate(2.2);
    f.renderer.info.autoReset = false;
    f.renderer.info.reset();
    f.renderOnce();
    const st = f.state();
    const info = f.renderer.info;
    return {
      pos: st.pos.map((v) => Math.round(v)),
      drawCalls: st.drawCalls,
      triangles: st.triangles,
      calls: info.render.calls,
      tris: info.render.triangles,
      chunks: st.chunks,
      far: f.camera.far,
      pr: f.renderer.getPixelRatio(),
      canvas: [f.renderer.domElement.width, f.renderer.domElement.height],
      shadows: f.renderer.shadowMap.enabled,
      fps: st.fps,
      water: st.water ? st.water.river.samples : null,
    };
  }, pt);
  out.push({ id: pt.id, ...r });
  await sleep(120);
}
for (const r of out) console.log(r.id, JSON.stringify({ pos: r.pos, calls: r.calls, tris: r.tris, chunks: r.chunks.chunks, chunkTris: r.chunks.tris, rocks: r.chunks.rocks, bushes: r.chunks.bushes, trees: r.chunks.trees, pr: r.pr, canvas: r.canvas, hudFps: await Promise.resolve(0) }));
console.log('errors', JSON.stringify(errs.slice(0, 4)));
await b.close();
