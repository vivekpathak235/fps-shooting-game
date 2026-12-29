import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 540 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await p.evaluate(() => { window.__needSim = false; });
console.log('DIAG started', Date.now() % 100000);
await sleep(700);
const all = [['spawn', 0, 38, 0.35, 0], ['alpine', 980, -980, 0.6, -0.05], ['forest', -640, -840, 2.1, -0.02]];
const want = (process.env.SPOTS || 'spawn').split(',');
const spots = all.filter((s) => want.includes(s[0]));


const inv = await p.evaluate(() => {
  const f = window.__fps;
  const inst = [];
  f.scene.traverse((o) => { if (o.isInstancedMesh) inst.push(`count=${o.count} cap=${o.instanceMatrix.count} geo=${o.geometry.type} mat=${o.material.type} col=${o.material.color ? o.material.color.getHexString() : '-'} parent=${o.parent.name || o.parent.type}`); });
  const g = f.scene.getObjectByName('chunk-terrain');
  let verts = 0, idx = 0, deg = 0, nonfin = 0, meshes = 0, info = null;
  let matType = null, fog = null;
  for (const m of g.children) {
    if (!m.isMesh || m.isInstancedMesh) continue;
    meshes++;
    const geo = m.geometry; const pa = geo.attributes.position; const ia = geo.index;
    verts += pa.count; idx += ia ? ia.count : 0;
    if (!info) { info = { name: m.name, verts: pa.count, idx: ia.count }; matType = m.material.type; fog = m.material.fog; }
    if (ia) for (let t = 0; t < ia.count; t += 3) {
      const a = ia.getX(t), bb = ia.getX(t + 1), c = ia.getX(t + 2);
      const ax = pa.getX(a), ay = pa.getY(a), az = pa.getZ(a);
      const bx = pa.getX(bb), by = pa.getY(bb), bz = pa.getZ(bb);
      const cx = pa.getX(c), cy = pa.getY(c), cz = pa.getZ(c);
      if (![ax,ay,az,bx,by,bz,cx,cy,cz].every(Number.isFinite)) { nonfin++; continue; }
      const ux = bx-ax, uy = by-ay, uz = bz-az, vx = cx-ax, vy = cy-ay, vz = cz-az;
      const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
      if (Math.hypot(nx, ny, nz) < 1e-9) deg++;
    }
  }
  return { inst, meshes, verts, idx, deg, nonfin, info, matType, fog };
});
console.log('DIAG instanced:', JSON.stringify(inv.inst, null, 1));
console.log('DIAG chunks:', JSON.stringify({ meshes: inv.meshes, verts: inv.verts, idx: inv.idx, deg: inv.deg, nonfin: inv.nonfin, info: inv.info, matType: inv.matType, fog: inv.fog }));

const shot = async (tag, spot) => {
  const [name, x, z, yaw, pitch] = spot;
  await p.evaluate(({ x, z, yaw, pitch }) => { const f = window.__fps; f.setPos(x, z); f.look(yaw, pitch); if (window.__needSim) { try { f.simulate(0.5); } catch (e) {} } f.renderOnce(); }, { x, z, yaw, pitch });
  await sleep(120);
  await p.screenshot({ path: `/downloads/dg-${tag}-${name}.png` });
};
const apply = async (mode) => p.evaluate((mode) => {
  const f = window.__fps; const T = f.THREE;
  const g = f.scene.getObjectByName('chunk-terrain');
  if (!window.__orig) {
    window.__orig = g.children.filter((c) => c.isMesh && !c.isInstancedMesh).map((m) => ({ m, mat: m.material, idx: m.geometry.index ? m.geometry.index.array.slice() : null }));
  }
  for (const rec of window.__orig) {
    const m = rec.m;
    m.material = rec.mat;
    if (rec.idx && m.geometry.index && m.geometry.index.array.length !== rec.idx.length) {
      m.geometry.setIndex(new T.BufferAttribute(rec.idx, 1));
    }
    m.visible = true;
  }
  f.scene.traverse((o) => { if (o.isInstancedMesh) o.visible = true; });
  if (mode === 'noskirt') {
    for (const rec of window.__orig) {
      const m = rec.m; const pa = m.geometry.attributes.position;
      let N = Math.round(Math.sqrt(pa.count));
      while (N * N + 4 * (N - 1) !== pa.count && N > 2) N--;
      const seg = N - 1;
      const main = seg * seg * 6;
      const arr = new Uint32Array(rec.idx.slice(0, main));
      m.geometry.setIndex(new T.BufferAttribute(arr, 1));
    }
  } else if (mode === 'basic') {
    const mat = new T.MeshBasicMaterial({ color: 0x8fa86a });
    for (const rec of window.__orig) rec.m.material = mat;
  } else if (mode === 'nofog') {
    for (const rec of window.__orig) { const c = rec.mat.clone(); c.fog = false; c.needsUpdate = true; rec.m.material = c; }
  } else if (mode === 'noinst') {
    f.scene.traverse((o) => { if (o.isInstancedMesh) o.visible = false; });
  }
  f.renderOnce();
}, mode);

const modes = (process.env.MODES || 'base,noskirt').split(',');
for (const mode of modes) {
  await apply(mode);
  for (const spot of spots) await shot(mode, spot);
  console.log('DIAG shot', mode, Date.now() % 100000);
}
await b.close();
