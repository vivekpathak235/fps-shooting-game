import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto('http://localhost:4192/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(500);
const a = await p.evaluate(() => {
  const f = window.__fps; const m = f.mission;
  const hasBtn = !!m.hud.retry;
  const rect = m.hud.retry ? m.hud.retry.getBoundingClientRect() : null;
  // force a finish, then call restart directly
  const site = f.world.sites.find((s) => s.id === 'checkpoint-valley');
  f.setPos(site.x, site.z + 24); f.advance(1.2);
  for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(9, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true);
  f.advance(1.2);
  const before = { state: m.state, results: document.getElementById('results').className };
  m.restart();
  const after = { state: m.state, results: document.getElementById('results').className, health: f.player.health, overlay: document.getElementById('overlay').className };
  return { hasBtn, rect, before, after };
});
console.log(JSON.stringify(a));
await b.close();
