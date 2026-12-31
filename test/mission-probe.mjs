import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto((process.env.URL || 'http://localhost:4192/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const a = await p.evaluate(() => {
  const f = window.__fps;
  const m = f.mission;
  const site = f.world.sites.find((s) => s.id === 'checkpoint-valley');
  return { state: m.state_(), site: { x: site.x, z: site.z }, objective: document.getElementById('objText').textContent, dist: document.getElementById('objDist').textContent, health: f.state().health };
});
// teleport near the site and let the wave spawn
const b2 = await p.evaluate(() => {
  const f = window.__fps;
  const site = f.world.sites.find((s) => s.id === 'checkpoint-valley');
  f.setPos(site.x, site.z + 18);
  f.simulate(1.0);
  const m = f.mission;
  return { state: m.state_(), enemies: f.enemies.list.length, objective: document.getElementById('objText').textContent };
});
await sleep(300);
await p.screenshot({ path: '/downloads/mission-travel.png' });
// kill everything to reach completion
const c = await p.evaluate(() => {
  const f = window.__fps;
  const m = f.mission;
  for (const e of f.enemies.list.slice()) { if (!e.dead) e.damage(9, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true); }
  f.simulate(1.4);
  m.update(0.1);
  return { state: m.state_(), results: document.getElementById('results').className, score: document.getElementById('resScore').textContent, rows: document.getElementById('resRows').innerText.split('\n').slice(0, 4) };
});
await sleep(300);
await p.screenshot({ path: '/downloads/mission-results.png' });
console.log(JSON.stringify({ a, b2, c, errs: errs.slice(0, 3) }));
await b.close();
