// Answers "I was shot while nothing had an angle on me" in minutes.
// Runs against whatever build the URL serves; changes nothing on the page except
// wrapping the enemy fire call so every round is recorded with its own LOS check.
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = (process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/') + '?t=1';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 412, height: 869, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.click('#start'); await sleep(700);

const result = await p.evaluate(() => {
  const f = window.__fps; const m = f.mission; const en = f.enemies;
  en.debugLog = true; en.fireLog.length = 0;
  const audit = [];
  const orig = en.enemyFire.bind(en);
  en.enemyFire = (enemy, player, dist) => {
    const hpBefore = player.health;
    const los = en.losCheck ? en.losCheck({ x: enemy.pos.x, y: enemy.pos.y, z: enemy.pos.z }, { x: player.pos.x, y: player.pos.y, z: player.pos.z }) : null;
    orig(enemy, player, dist);
    audit.push({ d: Math.round(dist), los, dmg: Math.round(hpBefore - player.health),
      shooter: [Math.round(enemy.pos.x), Math.round(enemy.pos.z)], me: [Math.round(player.pos.x), Math.round(player.pos.z)],
      home: enemy.home ? Math.round(Math.hypot(enemy.pos.x - enemy.home.x, enemy.pos.z - enemy.home.z)) : null });
  };
  m.start(0);
  const site = f.world.sites.find((s) => s.id === m.mission.site);
  f.setPos(site.x + 30, site.z + 6); f.advance(1.6);
  // walk him round the landmark in eight positions, 4 s in each, to sample angles
  const spots = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    spots.push([site.x + Math.cos(a) * 13, site.z + Math.sin(a) * 13]);
  }
  let hp = f.player.health;
  const perSpot = [];
  for (const [x, z] of spots) {
    f.setPos(x, z);
    const before = f.player.health;
    const n0 = audit.length;
    f.advance(4);
    perSpot.push({ at: [Math.round(x), Math.round(z)], shots: audit.length - n0, dmg: Math.round(before - f.player.health) });
  }
  const bad = audit.filter((s) => s.los === false);
  return { shots: audit.length, badShots: bad.length, badSample: bad.slice(0, 6), perSpot,
    dmgTotal: Math.round(hp - f.player.health), hp: Math.round(f.player.health), state: m.state };
});
console.log(JSON.stringify({ result, errs: errs.slice(0, 2) }));
await b.close();
