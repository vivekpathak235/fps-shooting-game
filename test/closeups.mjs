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

const shots = [
  ['gate-valley', 'checkpoint-valley', 'through', 10],
  ['gate-valley-side', 'checkpoint-valley', 'side', 5],
  ['gate-forest', 'checkpoint-forest', 'through', 10],
  ['gate-forest-side', 'checkpoint-forest', 'side', 5],
  ['depot-door', 'depot-ridge', 'front', 9],
  ['bunker-slit', 'bunker-alpine', 'front', 9],
  ['settlement-well', 'settlement-plains', 'front', 14],
];
for (const [name, id, mode, dist] of shots) {
  const info = await p.evaluate(({ id, mode, dist }) => {
    const f = window.__fps;
    const w = f.world;
    const s = w.sites.find((x) => x.id === id);
    const road = w.roads.nearestRoad(s.x, s.z);
    let cx, cz, yaw, pitch;
    const dx = road.x - s.x;
    const dz = road.z - s.z;
    const len = Math.hypot(dx, dz) || 1;
    if (mode === 'through') {
      // ten metres down the road, looking along it through the gate
      cx = road.x - road.dir[0] * dist;
      cz = road.z - road.dir[1] * dist;
      yaw = Math.atan2(-road.dir[0], -road.dir[1]);
      pitch = 0.0;
    } else if (mode === 'side') {
      // beside the gate post, looking at the hinge and counterweight
      cx = road.x - road.dir[1] * dist + road.dir[0] * 2;
      cz = road.z + road.dir[0] * dist + road.dir[1] * 2;
      yaw = Math.atan2(-(road.x - cx), -(road.z - cz));
      pitch = 0.05;
    } else {
      // in front of the road-facing detail
      cx = road.x;
      cz = road.z;
      yaw = Math.atan2(-(s.x - cx), -(s.z - cz));
      pitch = 0.02;
    }
    f.setPos(cx, cz);
    f.look(yaw, pitch);
    f.simulate(0.8);
    f.renderOnce();
    const st = f.state();
    return { cam: [+cx.toFixed(1), +cz.toFixed(1)], y: +st.pos[1].toFixed(2), onGround: st.onGround, errors: st.errors.length };
  }, { id, mode, dist });
  await sleep(220);
  await p.screenshot({ path: `/downloads/close-${name}.png` });
  console.log(name, JSON.stringify(info));
}

// walk the road at the two sites where ground and drawn surface disagree
for (const id of ['convoy-crags', 'rolled-plains']) {
  const out = await p.evaluate((id) => {
    const f = window.__fps;
    const w = f.world;
    const s = w.sites.find((x) => x.id === id);
    const road = w.roads.nearestRoad(s.x, s.z);
    f.setPos(road.x, road.z);
    f.simulate(0.6);
    const st = f.state();
    const ground = w.groundHeightAt(road.x, road.z);
    const drawn = f.chunks.surfaceAt(road.x, road.z);
    const roadY = road.y;
    // walk a few metres along the road and re-check
    f.key('KeyW', true);
    f.simulate(1.5);
    f.key('KeyW', false);
    const st2 = f.state();
    return {
      id,
      standY: +st.pos[1].toFixed(2),
      ground: +ground.toFixed(2),
      drawn: +drawn.toFixed(2),
      roadBed: +roadY.toFixed(2),
      walkedTo: st2.pos.map((v) => +v.toFixed(1)),
      afterY: +st2.pos[1].toFixed(2),
      afterGround: +w.groundHeightAt(st2.pos[0], st2.pos[2]).toFixed(2),
      onGround: st2.onGround,
    };
  }, id);
  console.log(JSON.stringify(out));
}
console.log('errors', JSON.stringify(errs.slice(0, 3)));
await b.close();
