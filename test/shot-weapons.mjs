import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = 'https://vivekpathak235.github.io/fps-shooting-game/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
async function open(w, h, touch) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, deviceScaleFactor: touch ? 2 : 1, isMobile: !!touch, hasTouch: !!touch });
  await p.goto(URL + (touch ? '?touch=1' : ''), { waitUntil: 'networkidle2', timeout: 60000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
  await p.click('#start');
  await sleep(600);
  return p;
}
const d = await open(1280, 720, false);
await d.evaluate(() => {
  const { enemies, player, weapons } = window.__fps;
  enemies.reset();
  player.teleport(0, 26);
  player.lookAt(0, -0.03);
  enemies.spawnAt(1.5, 16);
  enemies.spawnAt(-2.5, 12);
  weapons.switchTo('ak47');
  window.__fps.advance(0.5);
  weapons.guns.ak47.cooldown = 0;
  window.__fps.input.firing = true;
  window.__fps.advance(0.04);
  window.__fps.input.firing = false;
});
await sleep(250);
await d.screenshot({ path: '/downloads/fps-ak47.png' });
await d.evaluate(() => { window.__fps.weapons.switchTo('m416'); window.__fps.advance(0.5); });
await sleep(250);
await d.screenshot({ path: '/downloads/fps-m416.png' });
const m = await open(390, 844, true);
await m.evaluate(() => {
  const { player, weapons, enemies } = window.__fps;
  enemies.reset();
  player.teleport(2, 12);
  player.lookAt(0.3, -0.02);
  weapons.switchTo('m416');
  window.__fps.advance(0.4);
});
await sleep(250);
await m.screenshot({ path: '/downloads/fps-phone-rifle.png' });
console.log('shots done');
await b.close();
