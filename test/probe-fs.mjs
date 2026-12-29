import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const p = await b.newPage();
p.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 200)));
p.on('pageerror', (e) => console.log('pageerror:', e.message));
p.on('error', (e) => console.log('crashed:', e.message));
await p.setViewport({ width: 1100, height: 620 });
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(2000);
const st = await p.evaluate(() => ({
  fs: !!document.fullscreenElement,
  w: innerWidth,
  h: innerHeight,
  errs: window.__fps.state().errors,
}));
console.log('after start:', JSON.stringify(st));
try {
  await p.screenshot({ path: '/downloads/probe-fs.png' });
  console.log('screenshot ok');
} catch (e) {
  console.log('screenshot failed:', e.message);
}
await b.close();
