import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 500 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(process.env.URL, { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(900);
await p.evaluate(() => {
  const f = window.__fps;
  f.setPos(0, 38);
  f.look(0.8, 0.45);           // up and away from the sun
  f.simulate(1.2);
  f.renderOnce();
});
await sleep(200);
await p.screenshot({ path: process.env.OUT });
console.log(JSON.stringify({ out: process.env.OUT, errs: errs.slice(0, 2) }));
await b.close();
