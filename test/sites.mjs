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
await sleep(700);
const sites = await p.evaluate(() => window.__fps.world.sites.map((s) => ({ id: s.id, x: s.x, z: s.z, y: s.y })));
console.log('sites', JSON.stringify(sites));
const yawTo = (f, t) => Math.atan2(-(t[0] - f[0]), -(t[1] - f[1]));
const from_ = +(process.env.FROM || 0), to_ = +(process.env.TO || sites.length);
for (const s of sites.slice(from_, to_)) {
  const from = [s.x + 15, s.z + 13];
  const info = await p.evaluate(({ x, z, yaw, pitch }) => {
    const f = window.__fps;
    f.setPos(x, z);
    f.look(yaw, pitch);
    f.simulate(1.2);
    f.renderOnce();
    const st = f.state();
    return { y: +st.pos[1].toFixed(2), onGround: st.onGround, chunks: st.chunks.chunks, errors: st.errors };
  }, { x: from[0], z: from[1], yaw: yawTo(from, [s.x, s.z]), pitch: 0.03 });
  await sleep(250);
  await p.screenshot({ path: `/downloads/site-${s.id}.png` });
  console.log(s.id, JSON.stringify(info));
}
console.log('errors', JSON.stringify(errs.slice(0, 5)));
await b.close();
