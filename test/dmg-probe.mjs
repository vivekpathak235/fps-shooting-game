import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage(); await p.setViewport({ width: 412, height: 869 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:4192/?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.click('#start'); await sleep(700);
const r = await p.evaluate(() => {
  const f = window.__fps; const m = f.mission;
  m.start(0);
  const site = f.world.sites.find((s) => s.id === m.mission.site);
  const approach = { hp: f.player.health, state: m.state, enemies: f.enemies.list.length };
  f.setPos(site.x + 2, site.z + 2); f.advance(1.4);
  const afterSpawn = { hp: f.player.health, enemies: f.enemies.list.filter((e) => !e.dead).length, alive: f.enemies.list.length };
  for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(99, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true);
  f.advance(0.6);
  const holdStart = { hp: f.player.health, state: m.state, alive: f.enemies.list.filter((e) => !e.dead).length };
  const timeline = [];
  for (let s = 1; s <= 10; s++) {
    f.advance(1);
    timeline.push({ s, hp: Math.round(f.player.health), alive: f.enemies.list.filter((e) => !e.dead).length, dists: f.enemies.list.filter((e) => !e.dead).map((e) => Math.round(Math.hypot(e.pos.x - f.player.pos.x, e.pos.z - f.player.pos.z))) });
  }
  return { approach, afterSpawn, holdStart, timeline, detect: f.enemies.list[0] ? f.enemies.list[0].detectRange : null };
});
console.log(JSON.stringify(r));
await b.close();
