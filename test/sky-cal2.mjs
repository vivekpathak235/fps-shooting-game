import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(700);
const muls = [[0.97,0.78,0.62],[0.95,0.74,0.55],[0.93,0.70,0.48]];
const out = [];
for (const m of muls) {
  await p.evaluate((m) => {
    const f = window.__fps;
    f.setQuality('low');
    f.setSkyClamp(m[0], m[1], m[2]);
    f.setPos(700, -700);
    f.look(2.356, -0.01);
    f.simulate(2.2);
    f.renderOnce();
  }, m);
  await sleep(120);
  await p.screenshot({ path: `/downloads/cal2-${m.join('_')}.png` });
  out.push(m.join('_'));
}
console.log('shots', out.join(' '));
await b.close();
