import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const out = {};
for (const [w, h] of [[412, 869], [360, 640]]) {
  const p = await b.newPage(); await p.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4192/?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
  await p.click('#start'); await sleep(600);
  await p.evaluate(() => window.__fps.mission.openList()); await sleep(500);
  const r = await p.evaluate(() => {
    const grid = document.getElementById('misGrid');
    const panel = document.getElementById('misPanel');
    const close = document.getElementById('misClose');
    const gr = grid.getBoundingClientRect(), pr = panel.getBoundingClientRect(), cr = close ? close.getBoundingClientRect() : null;
    const last = document.querySelectorAll('#misGrid .mis')[9].getBoundingClientRect();
    return { scrollable: grid.scrollHeight > grid.clientHeight + 1, gridBottom: Math.round(gr.bottom), panelBottom: Math.round(pr.bottom), closeVisible: cr ? cr.bottom <= window.innerHeight + 1 && cr.top >= 0 : null, lastTileBottom: Math.round(last.bottom), vh: window.innerHeight };
  });
  await p.screenshot({ path: `/downloads/grid2-${w}.png` });
  out[w + 'x' + h] = { r, errs: errs.slice(0, 2) };
  await p.close();
}
console.log(JSON.stringify(out));
await b.close();
