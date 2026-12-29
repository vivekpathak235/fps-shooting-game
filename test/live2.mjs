import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
const errs = [];
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
p.on('pageerror', (e) => errs.push(e.message));
await p.goto('https://vivekpathak235.github.io/fps-shooting-game/', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await p.click('#start');
await sleep(600);
const st = await p.evaluate(() => { window.__fps.setPos(-2, 8); window.__fps.look(0.3, -0.03); window.__fps.advance(0.1); return window.__fps.state(); });
console.log('LIVE', JSON.stringify({ tris: st.triangles, errors: st.errors, console: errs.slice(0,3) }));
await p.screenshot({ path: '/downloads/fps-final.png' });
await b.close();
