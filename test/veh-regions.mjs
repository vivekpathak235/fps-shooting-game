import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'http://localhost:4173/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const spots = [['forest', -640, -840], ['valley', 140, 1000], ['rocky', -900, 280]];
const out = {};
for (const [name, x, z] of spots) {
  out[name] = await p.evaluate(({ x, z }) => {
    const f = window.__fps;
    f.carTeleport(x, z, 0);
    f.simulate(0.3);
    if (!f.state().vehicle.driving) f.enterCar();
    f.simulate(0.3);
    const s0 = f.state().vehicle;
    const ground0 = f.world.terrainHeight(s0.pos[0], s0.pos[2]);
    f.key('KeyW', true);
    f.simulate(4);
    f.key('KeyW', false);
    const s1 = f.state().vehicle;
    const ground1 = f.world.terrainHeight(s1.pos[0], s1.pos[2]);
    const under = f.world.terrainHeight(s1.pos[0], s1.pos[2]) - s1.pos[1];
    return {
      start: { y: +s0.pos[1].toFixed(2), ground: +ground0.toFixed(2), drop: +(ground0 - s0.pos[1]).toFixed(2) },
      end: { y: +s1.pos[1].toFixed(2), ground: +ground1.toFixed(2), kmh: Math.round(s1.kmh), gear: s1.gear, mode: s1.mode },
      travelled: +Math.hypot(s1.pos[0] - s0.pos[0], s1.pos[2] - s0.pos[2]).toFixed(1),
      belowGround: +under.toFixed(2),
      airborne: Math.abs(s1.pos[1] - ground1) > 2,
    };
  }, { x, z });
  await sleep(100);
}
console.log(JSON.stringify({ out, errors: errs }));
await b.close();
