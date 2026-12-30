import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 500 });
const errs = [];
p.on('pageerror', (e) => errs.push('pageerror ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 200)); });
p.on('requestfailed', (r) => errs.push('reqfail ' + r.url().slice(-60)));
try {
  await p.goto('https://vivekpathak235.github.io/fps-shooting-game/?nofs=1', { waitUntil: 'domcontentloaded', timeout: 45000 });
  const t0 = Date.now();
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 45000 });
  console.log('READY after', Math.round((Date.now() - t0) / 1000), 's');
  const s = await p.evaluate(() => ({ bundle: [...document.scripts].map((x) => x.src.split('/').pop()).join(','), sites: window.__fps.world.sites.length, colliders: window.__fps.state().colliders, targets: window.__fps.state().targets, draws: window.__fps.sceneInfo() }));
  console.log(JSON.stringify(s));
} catch (e) {
  console.log('FAILED', String(e).slice(0, 160));
}
console.log('errors', JSON.stringify(errs.slice(0, 4)));
await b.close();
