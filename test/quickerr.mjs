import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 500 });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('https://vivekpathak235.github.io/fps-shooting-game/?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
const t0 = Date.now();
let ok = false;
try { await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 }); ok = true; } catch (e) { console.log('not ready:', e.message.slice(0, 120)); }
console.log('ready', ok, 'after', Math.round((Date.now() - t0) / 1000), 's');
if (ok) {
  const s = await p.evaluate(() => ({ sites: window.__fps.world.sites.length, colliders: window.__fps.state().colliders, targets: window.__fps.state().targets }));
  console.log(JSON.stringify(s));
}
await b.close();
