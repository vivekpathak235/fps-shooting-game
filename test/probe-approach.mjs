import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage(); await p.setViewport({ width: 900, height: 520 });
await p.goto('http://localhost:4192/?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.click('#start'); await sleep(600);
await p.evaluate(() => window.__fps.mission.start(4));
await sleep(2000);
const a = await p.evaluate(() => {
  const f = window.__fps;
  return { pos: [+f.player.pos.x.toFixed(1), +f.player.pos.y.toFixed(1), +f.player.pos.z.toFixed(1)], ground: +f.world.terrainY(f.player.pos.x, f.player.pos.z).toFixed(1), pitch: +f.player.pitch.toFixed(3), yaw: +f.player.yaw.toFixed(3), state: f.mission.state, dist: Math.round(f.mission.distanceToMarker()) };
});
await p.screenshot({ path: '/downloads/probe-approach.png' });
console.log(JSON.stringify(a));
await b.close();
