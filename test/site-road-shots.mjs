// One eye-level frame per combat location, taken from the road that serves it,
// with the player standing on the road rather than on the neighbouring slope.
// Also checks that every site is seated: the ground under its footprint should
// match the height the site was built at.
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4184/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);

// where does the road come closest to this site, and how far off the road is it?
const plan = await p.evaluate(() => {
  const w = window.__fps.world;
  return w.sites.map((s) => {
    let best = null;
    for (const r of w.roads.routes) {
      for (let i = 0; i < r.samples.length; i++) {
        const p = r.samples[i];
        const d = Math.hypot(p[0] - s.x, p[1] - s.z);
        if (!best || d < best.d) best = { d, x: p[0], z: p[1], i, route: r.id, y: r.y[i] };
      }
    }
    // a camera spot on the road, a little short of the closest point, so the
    // site is seen from along the road rather than from beside it
    const r = w.roads.routes.find((x) => x.id === best.route);
    const back = Math.max(2, Math.round((best.d + 12) / 5));
    const cam = r.samples[Math.max(0, best.i - back)];
    const fwd = r.samples[Math.min(r.samples.length - 1, best.i + 1)];
    const dist = Math.hypot(s.x - cam[0], s.z - cam[1]);
    const pitch = Math.atan2(s.y + 1.4 - (w.groundHeightAt(cam[0], cam[1]) + 1.7), dist) + 0.04;
    return {
      id: s.id,
      site: [s.x, s.z],
      y: s.y,
      route: best.route,
      offRoad: +best.d.toFixed(1),
      cam: [cam[0], cam[1]],
      look: [s.x, s.z],
      dir: [fwd[0] - cam[0], fwd[1] - cam[1]],
      pitch: +pitch.toFixed(3),
      groundAtCam: +w.groundHeightAt(cam[0], cam[1]).toFixed(2),
      groundAtSite: +w.groundHeightAt(s.x, s.z).toFixed(2),
    };
  });
});
console.log('plan', JSON.stringify(plan));

const from = +(process.env.FROM || 0);
const to = +(process.env.TO || plan.length);
for (const s of plan.slice(from, to)) {
  const yaw = Math.atan2(-(s.look[0] - s.cam[0]), -(s.look[1] - s.cam[1]));
  const info = await p.evaluate(
    ({ x, z, yaw, pitch }) => {
      const f = window.__fps;
      f.setPos(x, z);
      f.look(yaw, pitch);
      f.simulate(0.8);
      f.renderOnce();
      const st = f.state();
      return {
        camY: +st.pos[1].toFixed(2),
        ground: +f.world.groundHeightAt(x, z).toFixed(2),
        drawn: +f.chunks.surfaceAt(x, z).toFixed(2),
        onGround: st.onGround,
        errors: st.errors,
      };
    },
    { x: s.cam[0], z: s.cam[1], yaw, pitch: s.pitch }
  );
  await sleep(220);
  await p.screenshot({ path: `/downloads/site2-${s.id}.png` });
  console.log(s.id, 'offRoad', s.offRoad, 'camY', info.camY, 'ground', info.ground, 'drawn', info.drawn, 'onGround', info.onGround, 'err', info.errors.length);
}
console.log('pageErrors', JSON.stringify(errs.slice(0, 3)));
await b.close();
