import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
const views = [
  { w: 412, h: 915, label: '412x915' },
  { w: 360, h: 640, label: '360x640' },
  { w: 844, h: 390, label: '844x390-landscape' },
];
for (const v of views) {
  await p.setViewport({ width: v.w, height: v.h, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1&touch=1', { waitUntil: 'networkidle2', timeout: 60000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
  await p.evaluate(() => document.getElementById('start').click());
  await sleep(900);
  const r = await p.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) }; };
    const hint = document.getElementById('perfHint');
    const fps = document.getElementById('fps');
    const fs = document.getElementById('btnFullscreen');
    const h = box(hint), f = box(fps), full = fs && fs.style.display !== 'none' ? box(fs) : null;
    const overlap = (a, c) => !(a.r <= c.x || c.r <= a.x || a.b <= c.y || c.b <= a.y);
    return { text: hint.textContent, hint: h, fps: f, fullscreen: full, hitsFps: overlap(h, f), hitsFull: full ? overlap(h, full) : false };
  });
  await p.screenshot({ path: `/downloads/hintfit-${v.label}.png` });
  console.log(v.label, JSON.stringify(r));
}
await b.close();
