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
const shots = [
  { q: 'low', id: 'spawn', x: 0, z: 38, yaw: 0, pitch: -0.02 },
  { q: 'low', id: 'forest', x: -640, z: -840, yaw: 0.7, pitch: -0.02 },
  { q: 'low', id: 'summit', x: 700, z: -700, yaw: 2.356, pitch: -0.01 },
  { q: 'low', id: 'ridge', x: 1150, z: -1150, yaw: 0.8, pitch: -0.01 },
  { q: 'medium', id: 'spawn', x: 0, z: 38, yaw: 0, pitch: -0.02 },
  { q: 'high', id: 'spawn', x: 0, z: 38, yaw: 0, pitch: -0.02 },
  { q: 'high', id: 'summit', x: 700, z: -700, yaw: 2.356, pitch: -0.01 },
];
for (const s of shots) {
  const info = await p.evaluate((s) => {
    const f = window.__fps;
    f.setQuality(s.q);
    f.setPos(s.x, s.z);
    f.look(s.yaw, s.pitch);
    f.simulate(2.4);
    f.renderOnce();
    const st = f.state();
    return { pos: st.pos.map((v) => Math.round(v)), sky: st.sky, far: f.camera.far };
  }, s);
  await sleep(150);
  await p.screenshot({ path: `/downloads/sky-${s.q}-${s.id}.png` });
  console.log(s.q, s.id, JSON.stringify(info));
}
console.log('errors', JSON.stringify(errs.slice(0, 4)));
await b.close();
