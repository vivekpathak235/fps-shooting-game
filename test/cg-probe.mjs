import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 450, deviceScaleFactor: 1 });
const logs = [];
const errs = [];
p.on('console', (m) => { const t = m.text(); if (t.includes('[crazygames]')) logs.push(t.replace('[crazygames] ', '')); });
p.on('pageerror', (e) => errs.push(e.message));
p.on('requestfailed', (r) => errs.push('reqfail ' + r.url()));
await p.goto((process.env.URL || 'http://localhost:4189/') + '?muteAudio=true', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await sleep(1500);
const pre = await p.evaluate(() => ({
  fsButton: !!document.getElementById('btnFullscreen'),
  sdkLoaded: !!(window.CrazyGames && window.CrazyGames.SDK),
  muted: window.__fps.state().muted,
  muteClass: document.getElementById('btnMute') ? document.getElementById('btnMute').className : null,
  hud: {
    ammo: document.getElementById('ammoMag') ? getComputedStyle(document.getElementById('ammoMag')).fontSize : null,
    fps: document.getElementById('fps') ? getComputedStyle(document.getElementById('fps')).fontSize : null,
  },
}));
await p.click('#start');
await sleep(1200);
const post = await p.evaluate(() => ({ muted: window.__fps.state().muted }));
await p.screenshot({ path: '/downloads/cg-800x450.png' });
console.log(JSON.stringify({ pre, post, logs, errs: errs.slice(0, 4) }));
await b.close();
