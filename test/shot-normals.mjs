import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);

const views = [
  ['wall', -18, -6.4, 0.0, 0.02],
  ['ground', 6, 8, 0.6, -0.75],
  ['bunker', -66, -60, 0.78, 0.02],
];

const toggleNormals = (on) =>
  p.evaluate((on) => {
    const { scene } = window.__fps;
    if (!window.__nmList) {
      const mats = new Set();
      scene.traverse((o) => {
        if (o.isMesh && o.material && o.material.isMeshStandardMaterial && o.material.normalMap) mats.add(o.material);
      });
      window.__nmList = [...mats].map((m) => ({ m, map: m.normalMap }));
    }
    for (const e of window.__nmList) {
      e.m.normalMap = on ? e.map : null;
      e.m.needsUpdate = true;
    }
    return { mats: window.__nmList.length, on };
  }, on);

const info = await p.evaluate(() => {
  const { scene } = window.__fps;
  const seen = new Map();
  scene.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.isMeshStandardMaterial) return;
    const m = o.material;
    if (seen.has(m.uuid)) return;
    seen.set(m.uuid, {
      name: o.name || (o.parent && o.parent.name) || '',
      color: m.color ? m.color.getHexString() : '',
      map: !!m.map,
      normalMap: !!m.normalMap,
      normalScale: m.normalScale ? [Number(m.normalScale.x.toFixed(2)), Number(m.normalScale.y.toFixed(2))] : null,
    });
  });
  return [...seen.values()];
});
console.log('materials with normal maps:', info.filter((m) => m.normalMap).length, 'of', info.length);
console.log(JSON.stringify(info.filter((m) => !m.normalMap)));

for (const [name, x, z, yaw, pitch] of views) {
  await p.evaluate(({ x, z, yaw, pitch }) => {
    const { player } = window.__fps;
    player.teleport(x, z);
    window.__fps.look(yaw, pitch);
    window.__fps.advance(0.3);
  }, { x, z, yaw, pitch });
  console.log(name, 'off', JSON.stringify(await toggleNormals(false)));
  await sleep(200);
  await p.screenshot({ path: `/downloads/nm-${name}-off.png` });
  console.log(name, 'on', JSON.stringify(await toggleNormals(true)));
  await sleep(200);
  await p.screenshot({ path: `/downloads/nm-${name}-on.png` });
}
await b.close();
