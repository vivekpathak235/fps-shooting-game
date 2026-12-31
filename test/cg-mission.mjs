import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 450, deviceScaleFactor: 1 });
const logs = [];
const errs = [];
p.on('console', (m) => { const t = m.text(); if (t.includes('[crazygames]')) logs.push(t.replace('[crazygames] ', '')); });
p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/crazygames/') + '?muteAudio=true', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await sleep(800);
await p.click('#start');
await sleep(900);
const out = await p.evaluate(() => {
  const f = window.__fps;
  const site = f.world.sites.find((s) => s.id === 'checkpoint-valley');
  f.setPos(site.x, site.z + 26);
  const yaw = Math.atan2(-(site.x - (site.x)), -(site.z - (site.z + 26)));
  f.look(yaw, -0.02);
  f.advance(2.4);
  f.renderOnce();
  return {
    state: f.mission.state, enemies: f.enemies.list.filter((e) => !e.dead).length,
    obj: document.getElementById('objText').textContent,
    fsButton: !!document.getElementById('btnFullscreen'),
    hp: f.state().health,
  };
});
await sleep(200);
await p.screenshot({ path: '/downloads/cg-mission-800x450.png' });
console.log(JSON.stringify({ out, logs, errs: errs.slice(0, 2) }));
await b.close();
