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
  f.enemies.debugLog = true;
  f.enemies.fireLog.length = 0;
  // stand behind the checkpoint, on the far side from the road, for 10 s
  f.setPos(site.x - 14, site.z - 14);
  const hp0 = f.player.health;
  f.advance(10);
  const log = f.enemies.fireLog.slice();
  const blocked = log.filter((l) => l.blocked).length;
  return { hp0, hp: Math.round(f.player.health), shots: log.length, blocked, sample: log.slice(0, 8), enemies: f.enemies.list.filter((e) => !e.dead).map((e) => ({ d: Math.round(Math.hypot(e.pos.x - f.player.pos.x, e.pos.z - f.player.pos.z)) })) };
});
console.log(JSON.stringify({ r, errs: errs.slice(0, 2) }));
await b.close();
