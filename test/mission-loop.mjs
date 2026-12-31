import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const URL = process.env.URL || 'http://localhost:4192/';
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);

const out = {};
out.start = await p.evaluate(() => {
  const f = window.__fps;
  return { state: f.mission.state, dist: Math.round(f.mission.distanceToMarker()), marker: !!f.mission.marker, obj: document.getElementById('objText').textContent };
});

out.protection = await p.evaluate(() => {
  const f = window.__fps;
  const hp0 = f.player.health;
  f.player.protectT = 2.0;
  const taken = f.player.damage(40, { x: 0, y: 0, z: 0 });
  return { hp0, afterShieldedHit: f.player.health, taken, protectedNow: f.player.protectedNow };
});

out.fight = await p.evaluate(() => {
  const f = window.__fps;
  const site = f.world.sites.find((s) => s.id === 'checkpoint-valley');
  f.setPos(site.x, site.z + 24);
  f.advance(1.2);
  return { state: f.mission.state, enemies: f.enemies.list.length, combat: f.enemies.combatOn, obj: document.getElementById('objText').textContent };
});

out.complete = await p.evaluate(() => {
  const f = window.__fps;
  for (const e of f.enemies.list.slice()) { if (!e.dead) e.damage(9, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true); }
  f.advance(1.6);
  const m = f.mission;
  return {
    state: m.state, kills: m.kills, headshots: m.headshots,
    results: document.getElementById('results').className,
    title: document.getElementById('resTitle').textContent,
    score: document.getElementById('resScore').textContent,
    medals: document.getElementById('resMedals').textContent,
    best: m.readBest('valley-checkpoint'),
  };
});
await sleep(200);
await p.screenshot({ path: '/downloads/mission-results.png' });

await p.click('#resRetry');
await sleep(500);
out.retry = await p.evaluate(() => {
  const f = window.__fps;
  return { state: f.mission.state, health: f.player.health, results: document.getElementById('results').className, overlay: document.getElementById('overlay').className, enemies: f.enemies.list.length };
});

await p.reload({ waitUntil: 'networkidle2' });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
out.persisted = await p.evaluate(() => {
  const raw = localStorage.getItem('fps.mission.best.valley-checkpoint');
  return raw ? JSON.parse(raw) : null;
});
console.log(JSON.stringify({ ...out, errs: errs.slice(0, 3) }));
await b.close();
