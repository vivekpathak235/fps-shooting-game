// Drive the Crags Track viaduct end to end, then drive a trail, and report
// whether the truck stays on the deck and on the ground.
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);

const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

const out = {};

// 1. the viaduct: start on the deck at the east abutment, drive across
out.viaduct = await p.evaluate(
  ({ x, z, yaw }) => {
    const f = window.__fps;
    f.carTeleport(x, z, yaw);
    f.simulate(0.4);
    if (!f.state().vehicle.driving) f.enterCar();
    f.simulate(0.3);
    const start = f.state().vehicle.pos;
    const deckStart = f.world.roads.deckAt(start[0], start[2]);
    const samples = [];
    f.key('KeyW', true);
    let minClear = 1e9;
    let maxDrop = 0;
    for (let i = 0; i < 24; i++) {
      f.simulate(0.5);
      const s = f.state().vehicle;
      const deck = f.world.roads.deckAt(s.pos[0], s.pos[2]);
      const ground = f.world.groundHeightAt(s.pos[0], s.pos[2]);
      const clear = s.pos[1] - ground;
      if (deck != null) minClear = Math.min(minClear, clear);
      maxDrop = Math.max(maxDrop, Math.abs(clear));
      if (i % 6 === 0) samples.push({ t: i * 0.5, pos: s.pos.map((v) => +v.toFixed(1)), kmh: Math.round(s.kmh), deck: deck == null ? null : +deck.toFixed(1), ground: +ground.toFixed(1), clear: +clear.toFixed(2) });
    }
    f.key('KeyW', false);
    const end = f.state().vehicle.pos;
    return {
      start: start.map((v) => +v.toFixed(1)),
      deckStart: deckStart == null ? null : +deckStart.toFixed(1),
      end: end.map((v) => +v.toFixed(1)),
      travelled: +Math.hypot(end[0] - start[0], end[2] - start[2]).toFixed(1),
      minClearOnDeck: minClear === 1e9 ? null : +minClear.toFixed(2),
      maxClear: +maxDrop.toFixed(2),
      endOnDeck: f.world.roads.deckAt(end[0], end[2]),
      samples,
      errors: f.state().errors,
    };
  },
  { x: -655, z: 312, yaw: yawTo([-655, 312], [-756, 325]) }
);

// 2. a trail: drive a stretch of the Ridge Trail and check the truck follows it
out.trail = await p.evaluate(
  ({ x, z, yaw }) => {
    const f = window.__fps;
    f.carTeleport(x, z, yaw);
    f.simulate(0.4);
    if (!f.state().vehicle.driving) f.enterCar();
    f.simulate(0.3);
    const s0 = f.state().vehicle.pos;
    f.key('KeyW', true);
    f.simulate(4);
    f.key('KeyW', false);
    const s1 = f.state().vehicle;
    return {
      start: s0.map((v) => +v.toFixed(1)),
      end: s1.pos.map((v) => +v.toFixed(1)),
      kmh: Math.round(s1.kmh),
      travelled: +Math.hypot(s1.pos[0] - s0[0], s1.pos[2] - s0[2]).toFixed(1),
      clearOfGround: +(s1.pos[1] - f.world.groundHeightAt(s1.pos[0], s1.pos[2])).toFixed(2),
      onRoad: f.world.roads.surfaceAt(s1.pos[0], s1.pos[2]),
    };
  },
  { x: -700, z: -760, yaw: yawTo([-700, -760], [-740, -660]) }
);

console.log(JSON.stringify({ out, errors: errs }, null, 1));
await b.close();
