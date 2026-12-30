import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(800);

const out = {};
out.initial = await p.evaluate(() => window.__fps.state().vehicle);

// walk up to the truck and press E
out.near = await p.evaluate(() => {
  const v = window.__fps.vehicle;
  window.__fps.player.teleport(v.pos.x + 1.6, v.pos.z + 1.6);
  window.__fps.simulate(0.3);
  return { near: window.__fps.vehicle.state().near, promptOn: document.getElementById('carPrompt').classList.contains('on') };
});
out.entered = await p.evaluate(() => {
  window.__fps.key('KeyE', true);
  window.__fps.simulate(0.1);
  window.__fps.key('KeyE', false);
  window.__fps.simulate(0.1);
  return {
    driving: window.__fps.state().vehicle.driving,
    hudOn: document.getElementById('carHud').classList.contains('on'),
    bodyDriving: document.body.classList.contains('driving'),
    gunHidden: window.__fps.weapons.scene.visible === false,
  };
});

// accelerate
out.accel = await p.evaluate(() => {
  window.__fps.key('KeyW', true);
  window.__fps.simulate(3);
  const s = window.__fps.state().vehicle;
  window.__fps.key('KeyW', false);
  return { kmh: s.kmh, gear: s.gear, rpm: s.rpm, pos: s.pos, hudSpeed: document.getElementById('carSpeed').textContent };
});

// steer left for a second
out.steer = await p.evaluate(() => {
  const y0 = window.__fps.vehicle.yaw;
  window.__fps.key('KeyW', true);
  window.__fps.key('KeyA', true);
  window.__fps.simulate(1.2);
  window.__fps.key('KeyA', false);
  window.__fps.key('KeyW', false);
  const s = window.__fps.state().vehicle;
  return { yawDelta: +(s.yaw - y0).toFixed(3), steer: s.steer, roll: s.roll, kmh: s.kmh };
});

// brake to a stop
out.brake = await p.evaluate(() => {
  window.__fps.key('KeyS', true);
  window.__fps.simulate(2.5);
  window.__fps.key('KeyS', false);
  const s = window.__fps.state().vehicle;
  return { kmh: s.kmh, speed: s.speed };
});

// drivetrain modes: 4L should be slower over the same throttle
out.modes = await p.evaluate(() => {
  const run = (mode) => {
    window.__fps.setCarMode(mode);
    window.__fps.carTeleport(0, 60, 0);
    window.__fps.key('KeyW', true);
    window.__fps.simulate(3);
    window.__fps.key('KeyW', false);
    const s = window.__fps.state().vehicle;
    return { mode: s.mode, kmh: s.kmh, gear: s.gear };
  };
  return { four: run('4L'), two: run('2H'), high: run('4H') };
});

// hill climb: drive at a slope and see if the truck gains height
out.climb = await p.evaluate(() => {
  window.__fps.setCarMode('4L');
  // find a real slope nearby by scanning the height field
  const w = window.__fps.world;
  let best = null;
  for (let x = -160; x <= 160; x += 10) {
    for (let z = -160; z <= 160; z += 10) {
      const h = w.groundHeightAt(x, z);
      const h2 = w.groundHeightAt(x, z - 12);
      const grade = (h2 - h) / 12;
      if (grade > 0.34 && grade < 0.75 && (!best || grade > best.grade)) best = { x, z, grade };
    }
  }
  if (!best) return { error: 'no slope found' };
  window.__fps.carTeleport(best.x, best.z + 26, 0); // face -z, into the slope
  window.__fps.simulate(0.2);
  const y0 = window.__fps.state().vehicle.pos[1];
  window.__fps.key('KeyW', true);
  window.__fps.simulate(6);
  window.__fps.key('KeyW', false);
  const s = window.__fps.state().vehicle;
  return { grade: +best.grade.toFixed(2), startY: +y0.toFixed(2), endY: s.pos[1], gain: +(s.pos[1] - y0).toFixed(2), kmh: s.kmh, mode: s.mode };
});

// handbrake
out.handbrake = await p.evaluate(() => {
  window.__fps.carTeleport(0, 60, 0);
  window.__fps.key('KeyW', true);
  window.__fps.simulate(2.5);
  window.__fps.key('KeyW', false);
  window.__fps.key('Space', true);
  window.__fps.simulate(1.6);
  window.__fps.key('Space', false);
  const s = window.__fps.state().vehicle;
  return { kmh: s.kmh, hb: s.handbrake };
});

// camera modes
out.cameras = await p.evaluate(() => {
  const out = [];
  for (let i = 0; i < 3; i++) {
    out.push({ mode: window.__fps.vehicle.cameraMode, cam: window.__fps.camera.position.toArray().map((v) => +v.toFixed(1)) });
    window.__fps.vehicle.cycleCamera();
    window.__fps.simulate(0.4);
  }
  window.__fps.vehicle.cameraMode = 0;
  window.__fps.simulate(0.4);
  return out;
});

// drive into a wall
out.wall = await p.evaluate(() => {
  const w = window.__fps.world;
  const c = w.colliders.find((b) => b.max.y - b.min.y > 1.5);
  if (!c) return { error: 'no tall collider' };
  const cx = (c.min.x + c.max.x) / 2;
  const cz = (c.min.z + c.max.z) / 2;
  window.__fps.carTeleport(cx, cz + 12, 0);
  window.__fps.simulate(0.2);
  window.__fps.key('KeyW', true);
  window.__fps.simulate(4);
  window.__fps.key('KeyW', false);
  const s = window.__fps.state().vehicle;
  return { wallZ: +c.max.z.toFixed(1), carZ: s.pos[2], kmh: s.kmh, stoppedOutside: s.pos[2] > c.max.z - 0.5 };
});

// screenshot: chase cam on the dirt road
await p.evaluate(() => {
  window.__fps.carTeleport(18, 90, Math.PI);
  window.__fps.setCarMode('4H');
  window.__fps.simulate(0.4);
  window.__fps.renderOnce();
});
await sleep(400);
await p.screenshot({ path: '/downloads/suv-chase.png' });

// screenshot: parked truck from outside
out.exit = await p.evaluate(() => {
  window.__fps.exitCar();
  window.__fps.simulate(0.3);
  const s = window.__fps.state();
  const v = s.vehicle;
  const d = Math.hypot(s.pos[0] - v.pos[0], s.pos[2] - v.pos[2]);
  window.__fps.look(Math.atan2(-(v.pos[0] - s.pos[0]), -(v.pos[2] - s.pos[2])), -0.12);
  window.__fps.simulate(0.3);
  window.__fps.renderOnce();
  return { driving: s.vehicle.driving, hudOn: document.getElementById('carHud').classList.contains('on'), gunBack: window.__fps.weapons.scene.visible, distToCar: +d.toFixed(2), onGround: s.onGround };
});
await sleep(400);
await p.screenshot({ path: '/downloads/suv-parked.png' });

// re-enter and fire a shot after exiting (FPS must still work)
out.fpsAfter = await p.evaluate(() => {
  const before = window.__fps.state().shots;
  window.__fps.fire();
  window.__fps.simulate(0.4);
  window.__fps.stopFire();
  const s = window.__fps.state();
  return { shots: s.shots - before, mag: s.mag, weapon: s.weapon };
});

// third-person view of the truck from the side, for the visual check
await p.evaluate(() => {
  const v = window.__fps.vehicle;
  const cam = window.__fps.camera;
  cam.position.set(v.pos.x + 6.5, v.pos.y + 1.9, v.pos.z + 5.5);
  cam.lookAt(v.pos.x, v.pos.y + 0.7, v.pos.z);
  cam.fov = 55;
  cam.updateProjectionMatrix();
  window.__fps.renderOnce();
});
await sleep(300);
await p.screenshot({ path: '/downloads/suv-side.png' });

out.errors = errs.slice(0, 5);
// PASS/FAIL lines, so the suite runner can see this suite's result. A JSON-only
// suite reported pass=0 fail=0, which is a result the runner cannot fail.
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}
check('truck enters and shows the driving HUD', out.entered.driving && out.entered.hudOn && out.entered.gunHidden, JSON.stringify(out.entered));
check('accelerates in gear 2', out.accel.kmh >= 40 && out.accel.gear === 2, `${out.accel.kmh} km/h, gear ${out.accel.gear}`);
check('gear modes differ as designed', out.modes.high.kmh > out.modes.two.kmh && out.modes.two.kmh > out.modes.four.kmh, `4H ${out.modes.high.kmh} / 2H ${out.modes.two.kmh} / 4L ${out.modes.four.kmh}`);
check('handbrake holds it still', out.handbrake.kmh === 0 && out.handbrake.hb, JSON.stringify(out.handbrake));
check('three camera modes', out.cameras.length === 3, out.cameras.map((c) => c.mode).join(','));
check('a wall stops the truck outside it', out.wall.stoppedOutside === true, `car z ${out.wall.carZ}, wall z ${out.wall.wallZ}`);
check('leaving the truck gives the gun back', out.exit.gunBack === true && out.exit.driving === false, JSON.stringify(out.exit));
check('no console errors', out.errors.length === 0, out.errors.join(' | '));

console.log(JSON.stringify(out, null, 1));
await b.close();
