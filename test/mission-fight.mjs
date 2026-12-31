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
await sleep(600);
const step1 = await p.evaluate(() => {
  const f = window.__fps;
  const site = f.world.sites.find((s) => s.id === 'checkpoint-valley');
  f.setPos(site.x, site.z + 24);
  f.advance(2.5);
  return { state: f.mission.state_(), enemies: f.enemies.list.length, combat: f.enemies.combatOn, objective: document.getElementById('objText').textContent };
});
const step2 = await p.evaluate(() => {
  const f = window.__fps;
  f.advance(9);
  const st = f.state();
  return { health: st.health, dead: st.dead, mission: f.mission.state_(), tracers: f.enemies.tracers.length, damageTaken: f.mission.damageTaken, aiming: f.enemies.list.filter((e) => !e.dead && e.aiming).length };
});
await sleep(200);
await p.screenshot({ path: '/downloads/mission-fight.png' });
console.log(JSON.stringify({ step1, step2, errs: errs.slice(0, 3) }));
await b.close();
