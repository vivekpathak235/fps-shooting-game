import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 500 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto('http://localhost:4173/?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(600);
const out = await p.evaluate(() => {
  const { THREE, scene, vehicle } = window.__fps;
  const root = vehicle.root;
  const box = new THREE.Box3().setFromObject(root);
  const r = {
    inScene: !!root.parent && root.parent.isScene,
    pos: root.position.toArray().map(v => +v.toFixed(2)),
    visible: root.visible,
    children: root.children.length,
    meshes: [],
    boxMin: box.min.toArray().map(v => +v.toFixed(2)),
    boxMax: box.max.toArray().map(v => +v.toFixed(2)),
    sceneChildren: scene.children.length,
  };
  root.traverse((o) => { if (o.isMesh) r.meshes.push({ g: o.geometry?.type, verts: o.geometry?.attributes?.position?.count || 0, vis: o.visible, mat: o.material?.type, color: o.material?.color?.getHexString?.() }); });
  return r;
});
console.log(JSON.stringify(out, null, 1));
console.log('errors', JSON.stringify(errs.slice(0,4)));
await b.close();
