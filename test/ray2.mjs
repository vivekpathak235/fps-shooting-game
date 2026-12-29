import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1000, height: 600 });
await p.goto('http://localhost:4184/?nofs=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.click('#start');
await sleep(800);
await p.evaluate(() => { const f = window.__fps; f.setPos(0, 38); f.look(0.35, 0); f.simulate(0.2); f.renderOnce(); });
await sleep(200);
const hits = await p.evaluate(() => {
  const f = window.__fps; const T = f.THREE;
  const rc = new T.Raycaster();
  const out = [];
  for (const [px, py] of [[150, 240], [165, 245], [205, 238], [120, 232], [212, 250]]) {
    const ndc = new T.Vector2((px / 1000) * 2 - 1, -(py / 600) * 2 + 1);
    rc.setFromCamera(ndc, f.camera);
    const is = rc.intersectObjects(f.scene.children, true).filter((h) => !h.object.isPoints).slice(0, 3).map((h) => {
      const chain = [];
      let o = h.object;
      while (o) { chain.push(o.type + (o.name ? ':' + o.name : '') + (o.isInstancedMesh ? '#i' : '')); o = o.parent; }
      return { d: +h.distance.toFixed(1), chain: chain.join(" < "), mat: h.object.material && h.object.material.color ? h.object.material.color.getHexString() : "-", inst: h.instanceId, geo: h.object.geometry.type, wp: h.point.toArray().map((v) => +v.toFixed(1)) };
    });
    out.push({ px, py, is });
  }
  return out;
});
console.log(JSON.stringify(hits, null, 1));
await b.close();
