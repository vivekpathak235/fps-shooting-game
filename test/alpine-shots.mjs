import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const shots = [
  { q: 'low', id: 'alpine-a', x: 700, z: -700, yaw: 2.356, pitch: -0.01 },
  { q: 'low', id: 'alpine-b', x: 1150, z: -1150, yaw: 0.8, pitch: -0.01 },
  { q: 'low', id: 'alpine-c', x: 1300, z: -600, yaw: 2.0, pitch: -0.01 },
  { q: 'high', id: 'alpine-d', x: 700, z: -700, yaw: 2.356, pitch: -0.01 },
];
for (const s of shots) {
  const info = await p.evaluate((s) => {
    const f = window.__fps;
    f.setQuality(s.q);
    f.setPos(s.x, s.z);
    f.look(s.yaw, s.pitch);
    f.simulate(2.6);
    f.renderOnce();
    const st = f.state();
    // is the camera inside a collider? cheap check against the scene's rock meshes
    return { pos: st.pos.map((v) => Math.round(v)), horizon: st.horizon, calls: st.drawCalls };
  }, s);
  await sleep(200);
  await p.screenshot({ path: `/downloads/al-${s.id}.png` });
  console.log(s.id, JSON.stringify(info));
}
console.log('errors', JSON.stringify(errs.slice(0, 3)));
await b.close();
