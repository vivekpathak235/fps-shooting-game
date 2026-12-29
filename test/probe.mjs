import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 600 });
await p.goto('http://localhost:4173/', { waitUntil: 'networkidle2', timeout: 60000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 60000 });
await p.click('#start');
await new Promise(r=>setTimeout(r,600));
const out = await p.evaluate(() => {
  const { enemies, player, weapons, THREE } = window.__fps;
  enemies.reset();
  player.teleport(0, 30);
  const e = enemies.spawnAt(0, 22);
  const eye = player.camera.position.y;
  const aim = Math.atan2(e.pos.y + 1.15 - eye, player.pos.z - e.pos.z);
  player.lookAt(0, aim);
  const origin = new THREE.Vector3(); player.camera.getWorldPosition(origin);
  const dir = new THREE.Vector3(0,0,-1).applyQuaternion(player.camera.quaternion);
  const rc = new THREE.Raycaster(origin, dir, 0.1, 60);
  const hits = rc.intersectObjects(window.__fps.world.targets.concat(enemies.targets), true);
  const first = hits[0];
  return {
    eye, enemyY: e.pos.y, aim,
    camDir: dir.toArray().map(v=>+v.toFixed(3)),
    firstHit: first ? { name: first.object.name || first.object.type, dist: +first.distance.toFixed(2), point: first.point.toArray().map(v=>+v.toFixed(2)), isEnemy: !!(first.object.userData && first.object.userData.enemy) } : null,
    enemyPos: e.pos.toArray().map(v=>+v.toFixed(2)),
    targets: enemies.targets.length,
    weapon: weapons.activeId,
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
