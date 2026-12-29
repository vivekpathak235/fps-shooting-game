import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);
await p.evaluate(() => {
  const { player } = window.__fps;
  player.teleport(18, 60);
  window.__fps.look(0.05, -0.03);
});
const blurNow = () => p.evaluate(() => Number((window.__fps.post ? window.__fps.post.blur : -1).toFixed(3)));

// 1. straight walk
await p.evaluate(() => window.__fps.key('KeyW', true));
await sleep(1400);
const walkBlur = await blurNow();
await p.screenshot({ path: '/downloads/re-walk.png' });
await p.evaluate(() => window.__fps.key('KeyW', false));
await sleep(500);

// 2. normal strafe
await p.evaluate(() => window.__fps.key('KeyD', true));
await sleep(1400);
const strafeBlur = await blurNow();
await p.screenshot({ path: '/downloads/re-strafe.png' });
await p.evaluate(() => window.__fps.key('KeyD', false));
await sleep(500);

// 3. hard flick: feed a large look delta every frame through the real input path
await p.evaluate(() => {
  window.__flickTimer = setInterval(() => window.__fps.lookPixels(240, 0), 16);
});
await sleep(1200);
const flickBlur = await blurNow();
await p.screenshot({ path: '/downloads/re-flick.png' });
await p.evaluate(() => clearInterval(window.__flickTimer));
await sleep(400);
const afterBlur = await blurNow();
console.log(JSON.stringify({ walkBlur, strafeBlur, flickBlur, afterBlur, errors: errs.slice(0,2) }));
await b.close();
