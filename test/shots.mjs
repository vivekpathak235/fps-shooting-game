import puppeteer from 'puppeteer-core';

const URL = process.env.URL || 'http://localhost:4173/';
const OUT = '/downloads';
const MODE = process.env.SHOTS || 'desk';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--hide-scrollbars',
    '--window-size=1280,800',
  ],
});
const errs = [];

async function openPage(w, h, touch) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: touch ? 2 : 1, isMobile: !!touch, hasTouch: !!touch });
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(URL + (touch ? '?touch=1' : ''), { waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
  await page.click('#start');
  await sleep(600);
  return page;
}

async function shot(page, name, setup) {
  await page.evaluate(setup);
  await sleep(150);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
}

if (MODE === 'desk') {
  const page = await openPage(1280, 720, false);
  await shot(page, 'shot-spawn', () => {
    window.__fps.setPos(0, 36);
    window.__fps.look(0.02, -0.02);
    window.__fps.advance(0.08);
  });
  await shot(page, 'shot-outpost', () => {
    window.__fps.setPos(-16, -6);
    window.__fps.look(0.05, -0.02);
    window.__fps.advance(0.08);
  });
  await shot(page, 'shot-firing', () => {
    window.__fps.setPos(-10, 2);
    window.__fps.look(0.55, -0.02);
    window.__fps.advance(0.05);
    window.__fps.pistol.lastFire = -99;
    window.__fps.fire();
    window.__fps.advance(0.02);
    window.__fps.stopFire();
  });
} else if (MODE === 'weapon') {
  const page = await openPage(900, 600, false);
  await page.evaluate(() => {
    const { pistol, renderer } = window.__fps;
    pistol.camera.fov = 20;
    pistol.camera.updateProjectionMatrix();
    pistol.model.position.set(0.0, 0.0, -0.42);
    pistol.model.rotation.set(0.06, -0.75, 0.02);
    pistol.basePos.copy(pistol.model.position);
    pistol.baseRot.copy(pistol.model.rotation);
    pistol.xScale = 1;
    window.__fps.setPos(0, 20);
    window.__fps.look(0.1, 0.02);
    window.__fps.advance(0.05);
  });
  await sleep(150);
  await page.screenshot({ path: `${OUT}/shot-weapon.png` });
  console.log('shot weapon');
} else {
  const page = await openPage(390, 844, true);
  await shot(page, 'shot-phone', () => {
    window.__fps.setPos(2, 12);
    window.__fps.look(0.3, -0.02);
    window.__fps.advance(0.08);
  });
  const layout = await page.evaluate(() => {
    const ids = ['btnFire', 'btnReload', 'btnJump', 'stick', 'ammo', 'fps'];
    const r = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      const b = el.getBoundingClientRect();
      r[id] = [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)];
    }
    return { r, w: innerWidth, h: innerHeight };
  });
  console.log('layout', JSON.stringify(layout));
}

console.log('errors:', errs.slice(0, 5));
await browser.close();
