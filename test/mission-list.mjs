import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'http://localhost:4192/') + '?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.click('#start');
await sleep(600);
const first = await p.evaluate(() => ({ id: window.__fps.mission.mission.id, state: window.__fps.mission.state }));
const listOpen = await p.evaluate(() => { window.__fps.mission.openList(); const g = document.querySelectorAll('#misGrid .mis'); return { count: g.length, visible: document.getElementById('missions').className, names: Array.from(g).slice(0, 3).map((b) => b.querySelector('b').textContent) }; });
await sleep(200);
await p.screenshot({ path: '/downloads/mission-list.png' });
await p.evaluate(() => { document.querySelectorAll('#misGrid .mis')[3].click(); });
await sleep(500);
const picked = await p.evaluate(() => {
  const f = window.__fps;
  const m = f.mission;
  return { id: m.mission.id, state: m.state, dist: Math.round(m.distanceToMarker()), marker: !!m.marker, list: document.getElementById('missions').className, overlay: document.getElementById('overlay').className };
});
// complete mission 3 and press Next
const nxt = await p.evaluate(() => {
  const f = window.__fps; const m = f.mission;
  const site = f.world.sites.find((s) => s.id === m.mission.site);
  f.setPos(site.x, site.z + 24);
  f.advance(1.4);
  for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(9, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true);
  f.advance(1.4);
  const before = { id: m.mission.id, state: m.state, score: document.getElementById('resScore').textContent };
  document.getElementById('resNext').click();
  return { before, after: { id: m.mission.id, state: m.state, results: document.getElementById('results').className } };
});
console.log(JSON.stringify({ first, listOpen, picked, nxt, errs: errs.slice(0, 3) }));
await b.close();
