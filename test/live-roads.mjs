// Live-build check: spawn plus the three road views, straight from Pages.
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(800);
const bundle = await p.evaluate(() => [...document.scripts].map((s) => s.src).join(','));
console.log('bundle', bundle);

const yawTo = (f, t) => Math.atan2(-(t[0] - f[0]), -(t[1] - f[1]));
const spots = [
  ['live-spawn', null, null, null, -0.02],
  ['live-road-valley', [26, 150], [30, 200], Math.PI, -0.45],
  ['live-viaduct', [-620, 250], [-720, 320], yawTo([-620, 250], [-720, 320]), 0.02],
  ['live-viaduct-deck', [-700, 318], [-756, 325], yawTo([-700, 318], [-756, 325]), -0.02],
];
for (const [name, from, to, yaw, pitch] of spots) {
  const info = await p.evaluate(({ from, to, yaw, pitch }) => {
    const f = window.__fps;
    if (from) {
      f.setPos(from[0], from[1]);
      f.look(yaw, pitch);
    }
    f.simulate(1.5);
    f.simulate(1.5);
    f.renderOnce();
    const s = f.state();
    return { y: +s.pos[1].toFixed(2), onGround: s.onGround, chunks: s.chunks, roads: s.roads ? { count: s.roads.count, totalLength: s.roads.totalLength, bridges: s.roads.bridges } : null, errors: s.errors };
  }, { from, to, yaw, pitch });
  await sleep(300);
  await p.screenshot({ path: `/downloads/${name}.png` });
  console.log(name, JSON.stringify(info));
}
console.log('page errors', JSON.stringify(errs));
await b.close();
