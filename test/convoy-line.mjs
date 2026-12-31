import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4184/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);

const out = await p.evaluate(() => {
  const f = window.__fps;
  const w = f.world;
  const s = w.sites.find((x) => x.id === 'convoy-crags');
  let best = null;
  for (const r of w.roads.routes) {
    for (let i = 0; i < r.samples.length; i++) {
      const q = r.samples[i];
      const d = Math.hypot(q[0] - s.x, q[1] - s.z);
      if (!best || d < best.d) best = { d, x: q[0], z: q[1], i, route: r.id };
    }
  }
  const r = w.roads.routes.find((x) => x.id === best.route);
  const back = Math.max(2, Math.round((best.d + 12) / 5));
  const cam = r.samples[Math.max(0, best.i - back)];
  const dist = Math.hypot(s.x - cam[0], s.z - cam[1]);
  const pitch = Math.atan2(s.y + 1.4 - (w.groundHeightAt(cam[0], cam[1]) + 1.7), dist) + 0.04;
  const yaw = Math.atan2(-(s.x - cam[0]), -(s.z - cam[1]));
  f.setPos(cam[0], cam[1]);
  f.look(yaw, pitch);
  f.simulate(1.4);
  f.renderOnce();

  // probe the thin bright line: sweep the patch it occupies
  const THREE = f.THREE || window.THREE;
  const rc = new THREE.Raycaster();
  const v2 = new THREE.Vector2();
  const seen = new Map();
  for (let px = 700; px <= 745; px += 2) {
    for (let py = 212; py <= 280; py += 2) {
      v2.set((px / 1000) * 2 - 1, -((py / 600) * 2 - 1));
      rc.setFromCamera(v2, f.camera);
      const h = rc.intersectObjects(f.scene.children, true).find((x) => x.object.name !== 'sky');
      if (!h) continue;
      const o = h.object;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const key = o.uuid;
      if (!seen.has(key)) {
        seen.set(key, {
          px: [px, py],
          d: +h.distance.toFixed(1),
          type: o.type,
          geo: o.geometry && o.geometry.type,
          params: o.geometry && o.geometry.parameters ? JSON.parse(JSON.stringify(o.geometry.parameters)) : null,
          mat: m && m.type,
          color: m && m.color ? '#' + m.color.getHexString() : null,
          emissive: m && m.emissive ? '#' + m.emissive.getHexString() : null,
          pos: o.position.toArray().map((v) => +v.toFixed(2)),
          rot: [o.rotation.x, o.rotation.y, o.rotation.z].map((v) => +v.toFixed(2)),
          scale: o.scale.toArray().map((v) => +v.toFixed(2)),
          name: o.name || '',
          parent: o.parent && o.parent.type,
          instanced: !!(o.isInstancedMesh),
          count: o.count || 0,
        });
      }
    }
  }
  return { cam: [+cam[0].toFixed(1), +cam[1].toFixed(1)], yaw: +yaw.toFixed(3), pitch: +pitch.toFixed(3), hits: [...seen.values()] };
});
console.log('CAM', out.cam, 'yaw', out.yaw, 'pitch', out.pitch); for (const h of out.hits) console.log(JSON.stringify(h));
await p.screenshot({ path: '/downloads/convoy-line.png' });
await b.close();
