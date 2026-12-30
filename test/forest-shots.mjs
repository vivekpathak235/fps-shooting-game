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
await sleep(700);
for (const s of [
  { id: 'forest', x: -640, z: -840, yaw: 0.7, pitch: -0.08 },
  { id: 'forest2', x: -560, z: -760, yaw: 2.1, pitch: -0.06 },
]) {
  const info = await p.evaluate((s) => {
    const f = window.__fps;
    f.setQuality('high');
    f.setPos(s.x, s.z);
    f.look(s.yaw, s.pitch);
    f.simulate(2.6);
    f.renderer.info.autoReset = false;
    f.renderer.info.reset();
    f.renderOnce();
    const st = f.state();
    return { pos: st.pos.map((v) => Math.round(v)), calls: f.renderer.info.render.calls, tris: f.renderer.info.render.triangles, logs: st.chunks.logs, stumps: st.chunks.stumps, trees: st.chunks.trees, chunks: st.chunks.chunks };
  }, s);
  await sleep(150);
  await p.screenshot({ path: `/downloads/ft-${s.id}.png` });
  console.log(s.id, JSON.stringify(info));
}
console.log('errors', JSON.stringify(errs.slice(0, 3)));
await b.close();
