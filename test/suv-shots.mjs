import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);
const info = await p.evaluate(() => {
  const w = window.__fps.world;
  const near = (x, z, r) => w.colliders.filter((b) => {
    const cx = Math.max(b.min.x, Math.min(x, b.max.x));
    const cz = Math.max(b.min.z, Math.min(z, b.max.z));
    return Math.hypot(x - cx, z - cz) < r;
  }).length;
  const spots = {};
  for (const [name, x, z] of [['spawn', 9.5, 29], ['road', 18, 90], ['field', 0, 60], ['open', -60, 40], ['south', 40, -40]]) {
    spots[name] = { colliders: near(x, z, 9), h: +w.groundHeightAt(x, z).toFixed(2) };
  }
  window.__fps.weapons.scene.visible = false;
  return { spots, colliders: w.colliders.length };
});
console.log(JSON.stringify(info));
const shot = async (name, camOff, yaw) => {
  await p.evaluate(({ camOff, yaw }) => {
    const v = window.__fps.vehicle;
    v.teleport(-60, 40, yaw);
    const cam = window.__fps.camera;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const ox = camOff[0] * c - camOff[2] * s;
    const oz = camOff[0] * s + camOff[2] * c;
    cam.position.set(v.pos.x + ox, v.pos.y + camOff[1], v.pos.z + oz);
    cam.lookAt(v.pos.x, v.pos.y + 0.75, v.pos.z);
    cam.fov = 42; cam.updateProjectionMatrix();
    window.__fps.renderOnce();
  }, { camOff, yaw });
  await sleep(350);
  await p.screenshot({ path: `/downloads/${name}.png` });
};
await shot('suv-front34', [5.2, 2.1, -6.2], 0);
await shot('suv-rear34', [-5.4, 2.3, 6.4], 0);
await p.evaluate(() => { window.__fps.weapons.scene.visible = true; });
await b.close();
