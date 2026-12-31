import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'http://localhost:4192/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(500);
const death = await p.evaluate(() => {
  const f = window.__fps;
  const site = f.world.sites.find((s) => s.id === 'checkpoint-valley');
  f.setPos(site.x, site.z + 24); f.advance(1.2);
  f.player.protectT = 0;
  // take lethal damage from an enemy position
  const e = f.enemies.list.find((x) => !x.dead);
  const from = e ? { x: e.pos.x, y: e.pos.y, z: e.pos.z } : { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 30; i++) {
    const taken = f.player.damage(10, from);
    if (taken > 0) f.mission.onPlayerDamage(taken, from);
  }
  return {
    state: f.mission.state, health: f.player.health, dead: f.player.dead,
    title: document.getElementById('resTitle').textContent,
    score: document.getElementById('resScore').textContent,
    results: document.getElementById('results').className,
    dmgArc: document.getElementById('dmgDir').style.opacity,
  };
});
await sleep(200);
await p.screenshot({ path: '/downloads/mission-death.png' });
await p.click('#resMenu');
await sleep(400);
const menu = await p.evaluate(() => ({
  state: window.__fps.mission.state,
  overlay: document.getElementById('overlay').className,
  results: document.getElementById('results').className,
  running: window.__fps.state().running === undefined ? null : window.__fps.state().running,
}));
console.log(JSON.stringify({ death, menu, errs: errs.slice(0, 3) }));
await b.close();
