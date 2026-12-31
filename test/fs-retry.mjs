import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--window-size=412,915'] });
const p = await b.newPage();
await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await p.goto((process.env.URL || 'http://localhost:4188/'), { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
// first attempt is refused, second must go through
await p.evaluate(() => {
  window.__log = [];
  const el = document.documentElement;
  window.__orig = el.requestFullscreen;
  let first = true;
  el.requestFullscreen = function (...a) {
    if (first) { first = false; window.__log.push('refused-once'); return Promise.reject(new DOMException('denied', 'NotAllowedError')); }
    window.__log.push('retried');
    return window.__orig.apply(this, a);
  };
});
await p.tap('#start');
await sleep(900);
const a1 = await p.evaluate(() => ({ log: window.__log.slice(), fs: !!document.fullscreenElement }));
await p.tap('canvas');
await sleep(1200);
const a2 = await p.evaluate(() => ({ log: window.__log.slice(), fs: !!document.fullscreenElement }));
console.log(JSON.stringify({ firstTap: a1, secondTap: a2 }));
await b.close();
