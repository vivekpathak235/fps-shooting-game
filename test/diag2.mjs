import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
await p.goto('http://localhost:4173/?nofs=1', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await p.click('#start');
await new Promise(r=>setTimeout(r,600));
await p.evaluate(() => { window.__fps.player.teleport(250, 40); for (let i=0;i<20;i++) window.__fps.simulate(0.1); window.__fps.look(1.2, -0.6); window.__fps.renderOnce(); });
await new Promise(r=>setTimeout(r,400));
await p.screenshot({ path: '/downloads/chunk-down.png' });
const info = await p.evaluate(() => {
  const { scene, camera, THREE } = window.__fps;
  const ray = new THREE.Raycaster(new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z), new THREE.Vector3(0,-1,0), 0.1, 50);
  const hits = ray.intersectObjects(scene.children, true).map(h => ({ n: h.object.name, d: +h.distance.toFixed(2) }));
  return { hits: hits.slice(0,4) };
});
console.log(JSON.stringify(info));
await b.close();
