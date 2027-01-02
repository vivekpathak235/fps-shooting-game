import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://127.0.0.1:8099/?v=stack1';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--mute-audio'] });
const p = await b.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push({ message: String(e.message), stack: String(e.stack || '').slice(0, 1500) }));
await p.evaluateOnNewDocument(() => {
  window.__errs = [];
  window.addEventListener('error', (e) => { window.__errs.push({ m: e.message, s: (e.error && e.error.stack) || '' }); });
});
await p.setViewport({ width: 412, height: 869, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 90000 });
await p.click('#start');
for (let i = 0; i < 6; i++) {
  await sleep(700);
  const s = await p.evaluate(() => { const f = window.__fps; const st = f.state(); return { t: Date.now() % 100000, drawCalls: st.drawCalls, fps: st.fps, pos: st.pos.map(n => +n.toFixed(2)), errs: (window.__errs || []).length }; });
  console.log(JSON.stringify(s));
}
const e = await p.evaluate(() => window.__errs || []);
console.log(JSON.stringify({ pageErrors: errs, windowErrs: e }, null, 1));
await b.close();
