import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage(); await p.setViewport({ width: 412, height: 869 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'http://localhost:4192/') + '?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.click('#start'); await sleep(700);
const r = await p.evaluate(() => {
  const f = window.__fps; const m = f.mission;
  m.start(0);
  const site = f.world.sites.find((s) => s.id === m.mission.site);
  f.enemies.debugLog = true;
  // walk in so the defenders spawn, then put the landmark between us and them
  f.setPos(site.x + 30, site.z + 6); f.advance(1.6);
  const e = f.enemies.list.filter((x) => !x.dead)[0];
  const dx = site.x - e.pos.x, dz = site.z - e.pos.z;
  const len = Math.hypot(dx, dz) || 1;
  const px = site.x + (dx / len) * 13, pz = site.z + (dz / len) * 13;
  f.setPos(px, pz);
  f.enemies.fireLog.length = 0;
  const hp0 = f.player.health;
  f.advance(10);
  const log = f.enemies.fireLog.slice();
  return { playerAt: [Math.round(px), Math.round(pz)], siteAt: [Math.round(site.x), Math.round(site.z)], enemyAt: [Math.round(e.pos.x), Math.round(e.pos.z)],
    losNow: f.enemies.losCheck({ x: e.pos.x, y: e.pos.y, z: e.pos.z }, { x: f.player.pos.x, y: f.player.pos.y, z: f.player.pos.z }),
    hp0, hp: Math.round(f.player.health), shots: log.length, blocked: log.filter((l) => l.blocked).length,
    enemyMoved: Math.round(Math.hypot(e.pos.x - (e.home ? e.home.x : e.pos.x), e.pos.z - (e.home ? e.home.z : e.pos.z))),
    perEnemy: f.enemies.list.filter((x) => !x.dead).map((x) => ({
      at: [Math.round(x.pos.x), Math.round(x.pos.z)],
      d: Math.round(Math.hypot(x.pos.x - f.player.pos.x, x.pos.z - f.player.pos.z)),
      los: f.enemies.losCheck({ x: x.pos.x, y: x.pos.y, z: x.pos.z }, { x: f.player.pos.x, y: f.player.pos.y, z: f.player.pos.z }),
      shots: log.filter((l) => l.ex === Math.round(x.pos.x) && l.ez === Math.round(x.pos.z)).length,
      held: Math.round(Math.hypot(x.pos.x - (x.home ? x.home.x : x.pos.x), x.pos.z - (x.home ? x.home.z : x.pos.z))),
    })) };
});
console.log(JSON.stringify({ r, errs: errs.slice(0, 2) }));
await b.close();
