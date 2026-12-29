import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 600 });
await p.goto('http://localhost:4173/', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await p.click('#start');
await new Promise(r=>setTimeout(r,500));
const out = await p.evaluate(() => {
  const w = window.__fps.weapons;
  window.__fps.advance(0.4);
  const g = w.guns[w.activeId];
  return { active: w.activeId, visible: g.model.group.visible, pos: g.model.group.position.toArray().map(v=>+v.toFixed(3)), scale: g.model.group.scale.toArray(), children: g.model.group.children.length, inScene: !!g.model.group.parent, sceneChildren: w.scene.children.length, camAspect: w.camera.aspect, xScale: g.xScale, equipT: w.equipT };
});
console.log(JSON.stringify(out));
await b.close();
