import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 500 });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)));
p.on('console', (m) => console.log('CONSOLE', m.type(), m.text().slice(0, 200)));
await p.goto('https://vivekpathak235.github.io/fps-shooting-game/?nofs=1', { waitUntil: 'domcontentloaded', timeout: 45000 });
await sleep(25000);
const st = await p.evaluate(() => ({
  ready: !!(window.__fps && window.__fps.ready),
  fpsExists: !!window.__fps,
  err: document.getElementById('err') ? document.getElementById('err').textContent : 'no err el',
  fill: document.getElementById('loadfill') ? document.getElementById('loadfill').style.width : '',
  startTxt: document.getElementById('start') ? document.getElementById('start').textContent : '',
}));
console.log(JSON.stringify(st));
await p.screenshot({ path: '/downloads/live-load.png' });
await b.close();
