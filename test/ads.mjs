import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = [];
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await page.click('#start');
await sleep(800);

const st = () => page.evaluate(() => window.__fps.state());
const reset = (id = 'ak47') =>
  page.evaluate((id) => {
    const { weapons, player } = window.__fps;
    for (const k of Object.keys(weapons.guns)) {
      const g = weapons.guns[k];
      g.state.mag = g.config.magSize;
      g.state.reloading = false;
      g.cooldown = 0;
    }
    weapons.switchTo(id);
    weapons.shots = 0;
    weapons.hits = 0;
    weapons.decals.forEach((d) => d.parent && d.parent.remove(d));
    weapons.decals.length = 0;
    player.recoilPending = 0;
    player.sinceFire = 9;
    player.sinceLook = 9;
    window.__fps.input.aiming = false;
    window.__fps.input.firing = false;
    player.lookAt(0, 0);
    return true;
  }, id);

// ---------------------------------------------------------------- 1. ADS zoom
await reset('ak47');
const hipFov = (await st()).fov;
await page.evaluate(() => {
  window.__fps.setAds(true);
  window.__fps.simulate(0.5);
});
const aimed = await st();
check('ADS zooms the camera in', aimed.ads > 0.95 && aimed.fov < hipFov - 20, `fov ${hipFov.toFixed(1)} -> ${aimed.fov.toFixed(1)} at adsT ${aimed.ads.toFixed(2)}`);
check('ADS matches the gun\'s own zoom setting', Math.abs(aimed.fov - 46) < 0.5, `AK adsFov 46, camera ${aimed.fov.toFixed(2)}`);

const pose = await page.evaluate(() => {
  const w = window.__fps.weapons;
  return { x: w.guns.ak47.model.group.position.x, ads: w.adsT };
});
check('weapon model moves to the centred sight line when aiming', Math.abs(pose.x) < 0.02 && pose.ads > 0.95, `gun x ${pose.x.toFixed(3)} (hip 0.16)`);

await page.evaluate(() => {
  window.__fps.setAds(false);
  window.__fps.simulate(0.5);
});
const lowered = await st();
check('releasing ADS returns the zoom', lowered.ads < 0.05 && Math.abs(lowered.fov - hipFov) < 0.5, `fov ${lowered.fov.toFixed(1)}, adsT ${lowered.ads.toFixed(2)}`);

// ---------------------------------------------------------------- 2. ADS sensitivity
await reset('ak47');
const sens = await page.evaluate(() => {
  const out = {};
  for (const ads of [false, true]) {
    window.__fps.setAds(ads);
    window.__fps.simulate(0.3);
    window.__fps.player.lookAt(0, 0);
    window.__fps.player.input.lookX = 200;
    window.__fps.simulate(0.05);
    out[ads ? 'ads' : 'hip'] = Math.abs(window.__fps.player.yaw);
    window.__fps.setAds(false);
  }
  return out;
});
check('aiming slows the look speed', sens.ads < sens.hip * 0.85 && sens.ads > 0.01, `hip yaw ${sens.hip.toFixed(3)} vs ADS yaw ${sens.ads.toFixed(3)}`);
const adsSens = await page.evaluate(() => {
  const before = window.__fps.getAdsSensitivity();
  const set = window.__fps.setAdsSensitivity(1.2);
  const stored = localStorage.getItem('fps.adsSensitivity');
  window.__fps.setAdsSensitivity(before);
  return { before, set, stored };
});
check('ADS sensitivity is adjustable and saved', adsSens.set === 1.2 && adsSens.stored === '1.2', JSON.stringify(adsSens));

// ---------------------------------------------------------------- 3. recoil: vertical vs horizontal
async function burstRecoil(id, seconds, dragY = 0) {
  return page.evaluate(
    ({ id, seconds, dragY }) => {
      const { weapons, player } = window.__fps;
      weapons.switchTo(id);
      const g = weapons.guns[id];
      g.state.mag = g.config.magSize;
      g.state.reloading = false;
      g.cooldown = 0;
      player.lookAt(0, 0);
      player.recoilPending = 0;
      const shotsBefore = weapons.shots;
      window.__fps.input.firing = true;
      const n = Math.round(seconds * 60);
      for (let i = 0; i < n; i++) {
        if (dragY) player.input.lookY = dragY; // drag down while shooting
        window.__fps.simulate(1 / 60);
      }
      player.input.lookY = 0;
      window.__fps.input.firing = false;
      return {
        shots: weapons.shots - shotsBefore,
        pitch: player.pitch,
        yaw: player.yaw,
        pitchTotal: player.recoilPitchTotal,
        yawTotal: player.recoilYawTotal,
        pending: player.recoilPending,
      };
    },
    { id, seconds, dragY }
  );
}

await reset('ak47');
const akR = await burstRecoil('ak47', 1.0);
await page.evaluate(() => {
  window.__fps.player.recoilPitchTotal = 0;
  window.__fps.player.recoilYawTotal = 0;
});
const m4R = await burstRecoil('m416', 1.0);
check('vertical recoil climbs the aim', akR.pitch > 0.2, `AK pitch ${akR.pitch.toFixed(3)} over ${akR.shots} rounds`);
check('horizontal recoil walks the aim sideways', Math.abs(akR.yaw) > 0.02, `AK yaw ${akR.yaw.toFixed(3)}`);
check('AK recoil is much stronger than the M416', akR.pitchTotal / akR.shots > (m4R.pitchTotal / m4R.shots) * 1.6, `AK ${(akR.pitchTotal / akR.shots).toFixed(4)} vs M416 ${(m4R.pitchTotal / m4R.shots).toFixed(4)} per round`);
check('M416 stays more controllable sideways', Math.abs(m4R.yaw) < Math.abs(akR.yaw), `AK yaw ${akR.yaw.toFixed(3)} vs M416 ${m4R.yaw.toFixed(3)}`);

// ---------------------------------------------------------------- 4. dragging compensates recoil
await reset('ak47');
const compensated = await burstRecoil('ak47', 1.0, 2.4);
check(
  'dragging down cancels the recoil climb',
  Math.abs(compensated.pitch) < akR.pitch * 0.3 && compensated.shots >= akR.shots - 1,
  `pitch ${compensated.pitch.toFixed(3)} vs uncontrolled ${akR.pitch.toFixed(3)} over ${compensated.shots} rounds`
);

// ---------------------------------------------------------------- 5. ADS tightens the cone
async function spreadOf(id, ads) {
  return page.evaluate(
    ({ id, ads }) => {
      const { weapons, player } = window.__fps;
      weapons.switchTo(id);
      const g = weapons.guns[id];
      g.state.mag = 30;
      g.state.reloading = false;
      weapons.decals.forEach((d) => d.parent && d.parent.remove(d));
      weapons.decals.length = 0;
      window.__fps.setPos(16, -6);
      player.lookAt(0, 0);
      window.__fps.setAds(ads);
      window.__fps.simulate(0.5);
      player.lookAt(0, 0);
      const pts = [];
      for (let i = 0; i < 12; i++) {
        g.cooldown = 0;
        player.lookAt(0, 0);
        window.__fps.input.firing = true;
        window.__fps.simulate(1 / 60);
        window.__fps.input.firing = false;
        const d = weapons.decals[weapons.decals.length - 1];
        if (d) pts.push([d.position.x - 16, d.position.y]);
      }
      window.__fps.setAds(false);
      const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
      const mx = mean(pts.map((p) => p[0]));
      const my = mean(pts.map((p) => p[1]));
      const sd = Math.sqrt(mean(pts.map((p) => (p[0] - mx) ** 2 + (p[1] - my) ** 2)));
      return { n: pts.length, sd };
    },
    { id, ads }
  );
}
const hipSpread = await spreadOf('m416', false);
const adsSpread = await spreadOf('m416', true);
check('aiming tightens the bullet cone', adsSpread.sd < hipSpread.sd * 0.6 && adsSpread.n >= 10, `spread hip ${hipSpread.sd.toFixed(3)} m vs ADS ${adsSpread.sd.toFixed(3)} m over ${adsSpread.n} shots`);

// ---------------------------------------------------------------- 6. damage per weapon
const dmg = await page.evaluate(() => {
  const { enemies, player, weapons } = window.__fps;
  const out = {};
  for (const id of ['ak47', 'm416', 'pistol']) {
    enemies.reset();
    player.teleport(0, 30);
    const e = enemies.spawnAt(0, 22);
    const eye = player.camera.position.y;
    const aim = Math.atan2(e.pos.y + 1.15 - eye, player.pos.z - e.pos.z);
    weapons.switchTo(id);
    const g = weapons.guns[id];
    g.state.mag = g.config.magSize;
    g.state.reloading = false;
    window.__fps.setAds(false);
    let shots = 0;
    while (!e.dead && shots < 6) {
      player.lookAt(0, aim);
      g.cooldown = 0;
      window.__fps.input.firing = true;
      window.__fps.simulate(1 / 60);
      window.__fps.input.firing = false;
      shots++;
    }
    out[id] = { shots, dead: e.dead, damage: g.config.damage };
  }
  enemies.reset();
  return out;
});
check('AK-47 hits harder than the M416 and pistol', dmg.ak47.shots <= 2 && dmg.m416.shots >= 2 && dmg.pistol.shots >= 3, JSON.stringify(dmg));

// ---------------------------------------------------------------- 7. aiming while firing and moving
const simultaneous = await page.evaluate(() => {
  const { player, weapons, input } = window.__fps;
  weapons.switchTo('ak47');
  const g = weapons.guns.ak47;
  g.state.mag = 30;
  g.state.reloading = false;
  window.__fps.setPos(0, 30);
  player.lookAt(0, 0);
  const p0 = player.pos.clone();
  window.__fps.setAds(true);
  input.firing = true;
  input.keys.add('KeyW');
  const shots0 = weapons.shots;
  const yaw0 = player.yaw;
  for (let i = 0; i < 60; i++) {
    input.lookX = 3;
    window.__fps.simulate(1 / 60);
  }
  input.firing = false;
  input.keys.delete('KeyW');
  input.lookX = 0;
  const out = {
    shots: weapons.shots - shots0,
    moved: Math.hypot(player.pos.x - p0.x, player.pos.z - p0.z),
    turned: Math.abs(player.yaw - yaw0),
    ads: player.adsT,
  };
  window.__fps.setAds(false);
  return out;
});
check(
  'fire + aim + look + move all run at once',
  simultaneous.shots >= 8 && simultaneous.moved > 1.2 && simultaneous.turned > 0.1 && simultaneous.ads > 0.9,
  `${simultaneous.shots} rounds, moved ${simultaneous.moved.toFixed(2)} m, turned ${simultaneous.turned.toFixed(2)} rad, adsT ${simultaneous.ads.toFixed(2)}`
);

// ---------------------------------------------------------------- 8. reload drops the sights
const reloadAds = await page.evaluate(() => {
  const { weapons } = window.__fps;
  weapons.switchTo('ak47');
  weapons.guns.ak47.state.mag = 3;
  window.__fps.setAds(true);
  window.__fps.simulate(0.4);
  const before = window.__fps.player.adsT;
  weapons.startReload();
  window.__fps.simulate(0.4);
  const during = window.__fps.player.adsT;
  window.__fps.simulate(2.4);
  const after = window.__fps.player.adsT;
  window.__fps.setAds(false);
  return { before, during, after };
});
check('reload drops the sights, then they come back', reloadAds.before > 0.9 && reloadAds.during < 0.2 && reloadAds.after > 0.9, JSON.stringify(reloadAds));

// ---------------------------------------------------------------- 8b. the dot IS the aim point
const aim = await page.evaluate(() => {
  const { weapons, player, camera, THREE } = window.__fps;
  weapons.switchTo('ak47');
  const g = weapons.guns.ak47;
  g.state.mag = 30;
  g.state.reloading = false;
  g.cooldown = 0;
  window.__fps.setPos(16, -6);
  player.lookAt(0, 0);
  window.__fps.setAds(true);
  window.__fps.simulate(0.7);
  const cam = weapons.camera;
  cam.updateMatrixWorld();
  const wp = new THREE.Vector3();
  const ndc = () => {
    cam.updateMatrixWorld();
    g.model.group.updateMatrixWorld(true);
    g.model.reticle.getWorldPosition(wp);
    const n = wp.clone().project(cam);
    return { x: (n.x * 0.5 + 0.5) * 100, y: (0.5 - n.y * 0.5) * 100 };
  };
  const start = ndc();
  const samples = [];
  for (let i = 0; i < 12; i++) {
    g.cooldown = 0;
    window.__fps.input.firing = true;
    window.__fps.simulate(1 / 60);
    window.__fps.input.firing = false;
    samples.push(ndc());
  }
  window.__fps.simulate(1.2);
  player.lookAt(0, 0);
  window.__fps.simulate(0.2);
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  const eye = camera.position.clone();
  g.cooldown = 0;
  window.__fps.input.firing = true;
  window.__fps.simulate(1 / 60);
  window.__fps.input.firing = false;
  const decal = weapons.decals[weapons.decals.length - 1];
  let angle = null;
  if (decal) {
    const toHit = decal.position.clone().sub(eye).normalize();
    angle = (Math.acos(Math.min(1, Math.max(-1, toHit.dot(dir)))) * 180) / Math.PI;
  }
  window.__fps.setAds(false);
  const worstX = Math.max(...samples.map((s) => Math.abs(s.x - 50)));
  const worstY = Math.max(...samples.map((s) => Math.abs(s.y - 50)));
  return { start, worstX, worstY, angle };
});
check('red dot sits on the crosshair', Math.abs(aim.start.x - 50) < 0.6 && Math.abs(aim.start.y - 50) < 0.6, `reticle at ${aim.start.x.toFixed(1)}%, ${aim.start.y.toFixed(1)}% of the frame`);
check('red dot stays on the crosshair through a full magazine', aim.worstX < 1 && aim.worstY < 1, `worst drift ${aim.worstX.toFixed(2)}% x, ${aim.worstY.toFixed(2)}% y over 12 rounds`);
check('bullet impact lands on the dot', aim.angle !== null && aim.angle < 0.6, `impact ${aim.angle === null ? 'missing' : aim.angle.toFixed(2) + ' deg off the centre ray'}`);

// ---------------------------------------------------------------- 9. screenshots
await page.evaluate(() => {
  const { weapons, player } = window.__fps;
  weapons.switchTo('ak47');
  weapons.guns.ak47.state.mag = 30;
  window.__fps.setPos(4, 6);
  player.lookAt(0.42, -0.03);
  window.__fps.setAds(true);
  window.__fps.simulate(0.6);
  window.__fps.advance(0.1);
});
await sleep(300);
await page.screenshot({ path: '/downloads/fps-ads-ak47.png' });

await page.evaluate(() => {
  const { weapons, player } = window.__fps;
  weapons.switchTo('m416');
  window.__fps.setPos(-6, -2);
  player.lookAt(0.9, -0.02);
  window.__fps.setAds(true);
  window.__fps.simulate(0.6);
  window.__fps.input.firing = true;
  window.__fps.simulate(0.15);
  window.__fps.input.firing = false;
  window.__fps.advance(0.05);
});
await sleep(250);
await page.screenshot({ path: '/downloads/fps-ads-m416.png' });

await page.evaluate(() => {
  window.__fps.setAds(false);
  const { player } = window.__fps;
  window.__fps.setPos(12, 0);
  player.lookAt(-0.6, -0.05);
  window.__fps.simulate(0.4);
  window.__fps.advance(0.05);
});
await sleep(250);
await page.screenshot({ path: '/downloads/fps-hip-m416.png' });

check('no console errors during the ADS checks', errs.length === 0, errs.slice(0, 3).join(' | '));

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} ADS / recoil checks passed`);
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
