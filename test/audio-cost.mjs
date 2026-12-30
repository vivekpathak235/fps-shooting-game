import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1&touch=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.evaluate(() => document.getElementById('start').click());
await sleep(800);
const out = await p.evaluate(() => {
  const f = window.__fps;
  const a = f.audioRef;
  const t0 = performance.now();
  for (let i = 0; i < 400; i++) a.updateAmbient(0.15, { forest: 0.6, water: 0.3, exposure: 0.5 });
  const t1 = performance.now();
  const amb = a.ambienceState();
  // and the whole state() call the HUD uses, for scale
  const t2 = performance.now();
  for (let i = 0; i < 200; i++) f.state();
  const t3 = performance.now();
  return { updateAmbientMs: +((t1 - t0) / 400).toFixed(3), stateMs: +((t3 - t2) / 200).toFixed(3), amb };
});
console.log(JSON.stringify(out));
await b.close();
