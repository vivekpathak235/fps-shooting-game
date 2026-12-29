import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4184/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(800);
const spots = [
  ['spawn', 0, 38, 0.35, 0],
  ['alpine', 980, -980, 0.6, -0.05],
  ['forest', -640, -840, 2.1, -0.02],
  ['rocky', -900, 280, 1.0, -0.03],
  ['valley', 140, 1000, 3.4, -0.04],
];
for (const [name, x, z, yaw, pitch] of spots) {
  const info = await p.evaluate(({ x, z, yaw, pitch }) => {
    const f = window.__fps;
    f.setPos(x, z);
    f.look(yaw, pitch);
    f.simulate(1.2);
    f.simulate(1.2);
    f.renderOnce();
    const st = f.state();
    return { chunks: st.chunks, y: st.pos[1], draws: st.drawCalls, tris: st.triangles };
  }, { x, z, yaw, pitch });
  await sleep(400);
  await p.screenshot({ path: `/downloads/reg-${name}.png` });
  console.log(name, JSON.stringify(info));
}
await b.close();
