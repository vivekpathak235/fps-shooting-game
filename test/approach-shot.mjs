import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage(); await p.setViewport({ width: 412, height: 869, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('https://vivekpathak235.github.io/fps-shooting-game/?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.click('#start'); await sleep(800);
await p.evaluate(() => window.__fps.mission.start(0));
await sleep(1500);
// stand still at the approach distance for 12 s of simulated time and prove nothing fires
const r = await p.evaluate(() => {
  const f = window.__fps;
  const hp0 = f.player.health;
  f.advance(12);
  return { hp0, hp: Math.round(f.player.health), dist: Math.round(f.mission.distanceToMarker()), enemies: f.enemies.list.filter((e) => !e.dead).length, state: f.mission.state };
});
await sleep(600);
await p.screenshot({ path: '/downloads/approach-412.png' });
console.log(JSON.stringify({ r, errs: errs.slice(0, 2) }));
await b.close();
