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
await sleep(600);
const sites = await p.evaluate(() => window.__fps.world.sites.filter((s) => s.kind === 'checkpoint').map((s) => ({ id: s.id, x: s.x, z: s.z })));
for (const s of sites) {
  const shot = await p.evaluate(({ x, z }) => {
    const f = window.__fps;
    const w = f.world;
    const road = w.roads.nearestRoad(x, z);
    // stand 30 m back down the road and look along it, through the gate
    const bx = road.x - road.dir[0] * 30;
    const bz = road.z - road.dir[1] * 30;
    f.setPos(bx, bz);
    f.look(Math.atan2(-road.dir[0], -road.dir[1]), -0.03);
    f.simulate(1.0);
    f.renderOnce();
    const st = f.state();
    return { cam: [+bx.toFixed(1), +bz.toFixed(1)], y: +st.pos[1].toFixed(2), onGround: st.onGround, errors: st.errors.length };
  }, { x: s.x, z: s.z });
  await sleep(250);
  await p.screenshot({ path: `/downloads/gate-${s.id}.png` });
  console.log(s.id, JSON.stringify(shot));
}
console.log('errors', JSON.stringify(errs.slice(0, 3)));
await b.close();
