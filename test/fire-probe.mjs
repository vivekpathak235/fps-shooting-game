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
  const out = { start: { hp: f.player.health, dist: Math.round(m.distanceToMarker()), enemies: f.enemies.list.length }, steps: [] };
  const park = (d) => { f.setPos(site.x + d, site.z + d * 0.2); };
  // the approach: 170 m out, standing in the open for 15 s
  let hp0 = f.player.health; f.advance(15);
  out.steps.push({ at: 170, seconds: 15, dmg: Math.round(hp0 - f.player.health), enemies: f.enemies.list.filter((e) => !e.dead).length });
  for (const d of [80, 60, 50, 42]) {
    park(d); f.advance(0.2);
    const before = f.player.health;
    f.advance(8);
    out.steps.push({ at: d, seconds: 8, dmg: Math.round(before - f.player.health), enemies: f.enemies.list.filter((e) => !e.dead).length, state: m.state });
  }
  for (const d of [35, 25, 15]) {
    park(d); f.advance(0.2);
    const before = f.player.health;
    f.advance(8);
    out.steps.push({ at: d, seconds: 8, dmg: Math.round(before - f.player.health), enemies: f.enemies.list.filter((e) => !e.dead).length, state: m.state });
  }
  out.end = { hp: Math.round(f.player.health), state: m.state };
  return out;
});
console.log(JSON.stringify({ r, errs: errs.slice(0, 2) }));
await b.close();
