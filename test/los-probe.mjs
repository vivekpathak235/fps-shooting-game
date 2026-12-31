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
  f.setPos(site.x + 30, site.z + 4); f.advance(1.6);
  const enemies = f.enemies.list.filter((e) => !e.dead);
  const out = { spawned: enemies.length, los: [] };
  for (const e of enemies.slice(0, 4)) {
    // clear line to the player's chest, then the same enemy with the player on the far side of the landmark
    const clear = f.enemies.losCheck({ x: e.pos.x, y: e.pos.y, z: e.pos.z }, { x: f.player.pos.x, y: f.player.pos.y, z: f.player.pos.z });
    const behind = f.enemies.losCheck({ x: e.pos.x, y: e.pos.y, z: e.pos.z }, { x: site.x, y: e.pos.y, z: site.z });
    out.los.push({ clear, throughLandmark: behind });
  }
  // stand behind the landmark for 10 s and see whether anything lands
  const hp0 = f.player.health;
  f.setPos(site.x - 14, site.z - 14);
  f.advance(10);
  out.behindWall = { dmg: Math.round(hp0 - f.player.health), hp: Math.round(f.player.health) };
  return out;
});
console.log(JSON.stringify({ r, errs: errs.slice(0, 2) }));
await b.close();
