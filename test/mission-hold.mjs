import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const out = {};
for (const [w, h, mobile] of [[360, 640, true], [900, 520, false]]) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto((process.env.URL || 'http://localhost:4192/') + '?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
  await p.click('#start'); await sleep(700);
  const r = await p.evaluate(() => {
    const f = window.__fps; const m = f.mission;
    m.start(0);
    const site = f.world.sites.find((s) => s.id === m.mission.site);
    const travel = { state: m.state, dist: Math.round(m.distanceToMarker()) };
    f.setPos(site.x + 2, site.z + 2); f.advance(1.4);
    const fight = { state: m.state, enemies: f.enemies.list.length };
    for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(9, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true);
    f.advance(0.4);
    const holdStart = { state: m.state, enemies: f.enemies.list.length, left: m.holdLeft(), pill: document.getElementById('objDist').textContent };
    // walk away: the clock must not run
    f.setPos(site.x + 60, site.z + 60); f.advance(2);
    const away = { left: m.holdLeft(), text: document.getElementById('objText').textContent, dist: document.getElementById('objDist').textContent };
    // back on the point, hold it out
    f.setPos(site.x + 2, site.z + 2);
    for (let i = 0; i < 8 && m.state === 'hold'; i++) { f.advance(5); for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(9, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true); }
    const done = { state: m.state, score: (document.getElementById('resScore') || {}).textContent, results: document.getElementById('results').className };
    return { travel, fight, holdStart, away, done, hp: Math.round(f.player.health) };
  });
  // fresh run for the frame: park in the hold with time on the clock
  await p.evaluate(() => {
    const f = window.__fps; const m = f.mission; m.start(0);
    const site = f.world.sites.find((s) => s.id === m.mission.site);
    f.setPos(site.x + 2, site.z + 2); f.advance(1.4);
    for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(9, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true);
    f.advance(0.6);
    f.setPos(site.x + 12, site.z + 12);
    f.player.yaw = Math.atan2(-(site.x - f.player.pos.x), -(site.z - f.player.pos.z));
    f.advance(9);
  });
  await sleep(1200);
  await p.screenshot({ path: `/downloads/hold-${w}.png` });
  out[w + 'x' + h] = { r, errs: errs.slice(0, 2) };
  await p.close();
}
console.log(JSON.stringify(out));
await b.close();
