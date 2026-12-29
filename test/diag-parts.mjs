import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 500, height: 300 });
await p.goto('http://localhost:4181/?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
const out = await p.evaluate(() => {
  const { THREE, vehicle } = window.__fps;
  const rows = [];
  vehicle.root.children[0].children.forEach((c) => {

    const bb = new THREE.Box3().setFromObject(c);
    rows.push({
      color: c.material.color.getHexString(),
      type: c.material.type,
      verts: c.geometry.attributes.position.count,
      min: bb.min.toArray().map(v => +v.toFixed(2)),
      max: bb.max.toArray().map(v => +v.toFixed(2)),
    });
  });
  return rows;
});
console.log(JSON.stringify(out, null, 1));
await b.close();
