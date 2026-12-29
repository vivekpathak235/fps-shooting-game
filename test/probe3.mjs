import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 600 });
await p.goto('http://localhost:4173/', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
const out = await p.evaluate(() => {
  const w = window.__fps.weapons;
  const list = [];
  w.guns.m416.model.group.traverse((o) => {
    if (o.isMesh && o.material) {
      const m = o.material;
      list.push({ geo: o.geometry.type, color: m.color ? m.color.getHexString() : null, metal: m.metalness, rough: m.roughness, map: !!m.map, roughMap: !!m.roughnessMap, env: m.envMapIntensity });
    }
  });
  const seen = [];
  for (const l of list) { const k = l.color + '|' + l.metal + '|' + l.rough + '|' + l.map; if (!seen.find(s => s.k === k)) seen.push({ k, ...l }); }
  return seen.slice(0, 8);
});
console.log(JSON.stringify(out, null, 1));
await b.close();
