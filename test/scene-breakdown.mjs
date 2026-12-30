import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(600);
const pt = { x: Number(process.env.PX || 0), z: Number(process.env.PZ || 38) };
const r = await p.evaluate((pt) => {
  const f = window.__fps;
  f.setPos(pt.x, pt.z);
  f.look(0, -0.05);
  f.simulate(2.2);
  const rows = [];
  f.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    if (!g) return;
    const per = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const inst = o.isInstancedMesh ? o.count : 1;
    rows.push({
      name: o.name || (o.parent && o.parent.name) || '(unnamed)',
      instanced: !!o.isInstancedMesh,
      per: Math.round(per),
      inst,
      tris: Math.round(per * inst),
      cast: o.castShadow,
      visible: o.visible,
    });
  });
  rows.sort((a, b) => b.tris - a.tris);
  const meshes = rows.length;
  const casters = rows.filter((r) => r.cast && r.visible).length;
  const total = rows.reduce((s, r) => s + r.tris, 0);
  return { meshes, casters, total, top: rows.slice(0, 14), groups: rows.reduce((m, r) => { const k = r.name.replace(/_\d+$/, ''); m[k] = (m[k] || 0) + r.tris; return m; }, {}) };
}, pt);
console.log('meshes', r.meshes, 'casters', r.casters, 'totalTris', r.total);
for (const t of r.top) console.log(String(t.tris).padStart(7), 'per', String(t.per).padStart(5), 'x', String(t.inst).padStart(5), t.cast ? 'cast' : '    ', t.name);
const g = Object.entries(r.groups).sort((a, b) => b[1] - a[1]).slice(0, 12);
console.log('groups', JSON.stringify(g));
await b.close();
