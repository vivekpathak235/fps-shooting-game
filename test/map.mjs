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
await page.setViewport({ width: 1100, height: 620 });
const errs = [];
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await page.click('#start');
await sleep(700);

const base = await page.evaluate(() => {
  const { world, renderer, scene, camera } = window.__fps;
  renderer.clear();
  renderer.render(scene, camera);
  return {
    bounds: world.bounds,
    colliders: world.colliders.length,
    targets: world.targets.length,
    calls: renderer.info.render.calls,
    tris: renderer.info.render.triangles,
    spawn: world.spawn.toArray(),
    batched: world.info.batched,
  };
});
check('map bounds grew to the expanded size', base.bounds >= 140, `bounds ±${base.bounds} m`);
check('world keeps its collider set after batching', base.colliders > 400 && base.targets > 20, `${base.colliders} colliders, ${base.targets} batched raycast targets`);
check('draw calls stay low on the bigger map', base.calls < 160, `${base.calls} draws, ${base.tris} triangles, ${base.batched.merged} batched meshes`);

// each new area: land on the ground and be able to move
const areas = [
  ['village', 18, 74],
  ['quarry', 78, -6],
  ['bunker line', -72, -66],
  ['radio hill', -84, 46],
  ['open field', 60, 62],
  ['checkpoint', 0, -70],
];
for (const [name, x, z] of areas) {
  const r = await page.evaluate(
    ({ x, z }) => {
      const { player, world } = window.__fps;
      player.teleport(x, z);
      const ground = world.groundHeightAt(player.pos.x, player.pos.z);
      const p0 = player.pos.clone();
      window.__fps.look(0, 0);
      window.__fps.key('KeyW', true);
      window.__fps.advance(1.5);
      window.__fps.key('KeyW', false);
      return {
        y: player.pos.y,
        ground,
        moved: Math.hypot(player.pos.x - p0.x, player.pos.z - p0.z),
        onGround: player.onGround,
      };
    },
    { x, z }
  );
  check(`${name} is walkable ground`, r.onGround && Math.abs(r.y - r.ground) < 0.35 && r.moved > 0.8, `y ${r.y.toFixed(2)} vs ground ${r.ground.toFixed(2)}, moved ${r.moved.toFixed(2)} m`);
}

// a village house blocks, its doorway lets you in
const house = await page.evaluate(() => {
  const { player } = window.__fps;
  player.teleport(14, 76);
  window.__fps.look(0, 0);
  window.__fps.key('KeyW', true);
  window.__fps.advance(3.0);
  window.__fps.key('KeyW', false);
  const wall = { x: player.pos.x, z: player.pos.z };
  player.teleport(10, 76);
  window.__fps.look(0, 0);
  window.__fps.key('KeyW', true);
  window.__fps.advance(2.6);
  window.__fps.key('KeyW', false);
  return { wall, inside: { x: player.pos.x, z: player.pos.z } };
});
check('village house wall stops the player', house.wall.z > 71.4 && house.wall.z < 73.2, `stopped at z ${house.wall.z.toFixed(2)} (front wall 71.25)`);
check('village house doorway is walkable', house.inside.z < 70.6, `walked to z ${house.inside.z.toFixed(2)} through the door at 71.25`);

// boundary still holds far out
const edge = await page.evaluate(() => {
  const { player } = window.__fps;
  player.teleport(140, 0);
  window.__fps.look(-Math.PI / 2, 0);
  window.__fps.key('KeyW', true);
  window.__fps.advance(4.0);
  window.__fps.key('KeyW', false);
  return { x: player.pos.x, bounds: window.__fps.world.bounds };
});
check('map boundary stops the player', edge.x <= edge.bounds + 0.6, `reached x ${edge.x.toFixed(2)} with bounds ${edge.bounds}`);

// enemies work out in the new areas
const enemy = await page.evaluate(() => {
  const { enemies, player } = window.__fps;
  enemies.reset();
  player.teleport(60, 62);
  const e = enemies.spawnAt(60, 74);
  const d0 = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
  window.__fps.advance(2.0);
  const d1 = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
  const out = { d0, d1, alive: enemies.state().alive };
  enemies.reset();
  return out;
});
check('enemies path toward the player in the new areas', enemy.d1 < enemy.d0 - 1.0 && enemy.alive >= 1, `${enemy.d0.toFixed(1)} m -> ${enemy.d1.toFixed(1)} m`);

check('no console errors on the expanded map', errs.length === 0, errs.slice(0, 3).join(' | '));

await page.evaluate(() => {
  const { player } = window.__fps;
  player.teleport(18, 62);
  window.__fps.look(0, 0);
  window.__fps.advance(0.3);
});
await sleep(300);
await page.screenshot({ path: '/downloads/map-village.png' });
await page.evaluate(() => {
  const { player } = window.__fps;
  player.teleport(62, 2);
  window.__fps.look(-1.2, -0.02);
  window.__fps.advance(0.3);
});
await sleep(300);
await page.screenshot({ path: '/downloads/map-quarry.png' });

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} map checks passed`);
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
