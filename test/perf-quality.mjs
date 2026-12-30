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
await p.evaluate(() => { if (window.__fps.enemies) window.__fps.enemies.maxAlive = 0; });
const points = [
  { id: 'spawn', x: 0, z: 38, yaw: 0, pitch: -0.05 },
  { id: 'forest', x: -640, z: -840, yaw: 0.7, pitch: -0.02 },
  { id: 'alpine', x: 980, z: -980, yaw: 2.2, pitch: -0.02 },
];
const rows = [];
for (const qid of ['high', 'medium', 'low']) {
  for (const pt of points) {
    const r = await p.evaluate((pt, qid) => {
      const f = window.__fps;
      f.setQuality(qid);
      f.setPos(pt.x, pt.z);
      f.look(pt.yaw, pt.pitch);
      f.simulate(2.4);
      f.renderer.info.autoReset = false;
      f.renderer.info.reset();
      f.renderOnce();
      const st = f.state();
      const q = f.quality();
      return {
        pos: st.pos.map((v) => Math.round(v)),
        calls: f.renderer.info.render.calls,
        tris: f.renderer.info.render.triangles,
        chunks: st.chunks.chunks,
        pending: st.chunks.pending,
        rocks: st.chunks.rocks, bushes: st.chunks.bushes, trees: st.chunks.trees,
        pr: q.pixelRatio, shadows: f.renderer.shadowMap.enabled, far: q.far, post: q.post, fog: q.fog, alive: st.enemies ? st.enemies.alive : null,
      };
    }, pt, qid);
    rows.push({ quality: qid, point: pt.id, ...r });
  }
}
for (const r of rows) {
  console.log(r.quality.padEnd(6), r.point.padEnd(6), 'calls', String(r.calls).padStart(4), 'tris', String(r.tris).padStart(7), 'chunks', String(r.chunks).padStart(3), 'pending', r.pending, 'props', `${r.rocks}/${r.bushes}/${r.trees}`, 'pr', r.pr, 'shadows', r.shadows, 'far', r.far, 'post', r.post);
}
// phone viewport with the panel on
await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await sleep(500);
const ph = await p.evaluate(() => {
  const f = window.__fps;
  f.setQuality('medium');
  f.setPerf(true);
  f.setPos(0, 38);
  f.look(0, -0.05);
  f.simulate(1.2);
  f.renderOnce();
  const box = document.getElementById('perf').getBoundingClientRect();
  const fire = document.querySelector('.fire, #btnFire, #fire');
  const fr = fire ? fire.getBoundingClientRect() : null;
  return { perf: { x: box.x, y: box.y, w: box.width, h: box.height }, fire: fr ? { x: fr.x, y: fr.y, w: fr.width, h: fr.height } : null };
});
await sleep(300);
await p.screenshot({ path: '/downloads/perf-phone.png' });
console.log('phone', JSON.stringify(ph));
console.log('errors', JSON.stringify(errs.slice(0, 4)));
await b.close();
