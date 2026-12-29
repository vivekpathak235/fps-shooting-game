import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
const errs = [], failed = [], tex = [];
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
p.on('pageerror', (e) => errs.push(e.message));
p.on('requestfailed', (r) => failed.push(r.url()));
p.on('response', (r) => { const u = r.url(); if (u.includes('/textures/') || u.includes('/hdri/')) tex.push(u.split('/').pop() + ' ' + r.status()); });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await p.click('#start');
await sleep(900);
const st = await p.evaluate(() => {
  const s = window.__fps.state();
  const { renderer, scene, camera, weapons } = window.__fps;
  renderer.clear(); renderer.render(scene, camera);
  const worldCalls = renderer.info.render.calls, tris = renderer.info.render.triangles;
  const mats = [];
  const seen = new Set();
  scene.traverse((o) => {
    if (o.isMesh && o.material && !seen.has(o.material.uuid)) {
      seen.add(o.material.uuid);
      const m = o.material;
      if (m.isMeshStandardMaterial) mats.push({ map: !!m.map, n: !!m.normalMap, ao: !!m.aoMap, r: !!m.roughnessMap, met: !!m.metalnessMap, metalness: m.metalness });
    }
  });
  const wm = {};
  for (const id of ['ak47', 'm416', 'pistol']) {
    let m = null;
    weapons.guns[id].model.group.traverse((o) => { if (!m && o.isMesh && o.material && o.material.isMeshStandardMaterial) m = o.material; });
    wm[id] = m ? { map: !!m.map, n: !!m.normalMap, ao: !!m.aoMap, r: !!m.roughnessMap } : 'none';
  }
  return { errors: s.errors, worldCalls, tris, mats, wm };
});
console.log('errors:', JSON.stringify(st.errors), 'console:', JSON.stringify(errs.slice(0, 3)), 'failed:', JSON.stringify(failed.slice(0, 3)));
console.log('draws', st.worldCalls, 'tris', st.tris, 'standard mats', st.mats.length);
console.log('all standard mats have map/normal/ao/rough/metal:', JSON.stringify(st.mats.every((m) => m.map && m.n && m.ao && m.r && m.met)));
console.log('weapon mats', JSON.stringify(st.wm));
console.log('textures served:', tex.length, JSON.stringify(tex.slice(0, 5)));
await p.screenshot({ path: '/downloads/fps-pbr-desktop.png' });
await b.close();
