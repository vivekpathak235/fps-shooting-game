import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--window-size=412,915'] });
const p = await b.newPage();
await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await p.goto((process.env.URL || 'http://localhost:4188/'), { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
const pre = await p.evaluate(() => ({
  enabled: !!(document.fullscreenEnabled || document.webkitFullscreenEnabled),
  isTouch: window.__fps.input.isTouch,
  hasNofs: location.search.includes('nofs'),
}));
await p.evaluate(() => {
  window.__fsLog = [];
  const el = document.documentElement;
  const orig = el.requestFullscreen;
  el.requestFullscreen = function (...a) {
    window.__fsLog.push('called');
    try {
      const r = orig.apply(this, a);
      if (r && r.then) r.then(() => window.__fsLog.push('resolved'), (e) => window.__fsLog.push('rejected:' + (e && e.name) + ':' + (e && e.message)));
      return r;
    } catch (e) { window.__fsLog.push('threw:' + e.name); throw e; }
  };
});
await p.tap('#start');
await sleep(1200);
const post = await p.evaluate(() => ({
  log: window.__fsLog,
  fsElement: !!document.fullscreenElement,
  running: !!window.__fps.state().running,
}));
console.log(JSON.stringify({ pre, post }));
await b.close();
