import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 520 });
await p.goto(URL + '?nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(700);
const out = await p.evaluate(() => {
  const { player, chunks, THREE, scene } = window.__fps;
  player.teleport(250, 40);
  for (let i = 0; i < 20; i++) window.__fps.simulate(0.1);
  const rock = chunks.props[0];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(2,2,2), pos = new THREE.Vector3();
  // park 6 rocks in a line straight ahead of the camera, 4..9 m out
  const cam = window.__fps.camera;
  const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  for (let i = 0; i < 6; i++) {
    pos.copy(cam.position).addScaledVector(fwd, 4 + i * 1.2);
    pos.y = player.pos.y;
    m.compose(pos, q, sc);
    rock.setMatrixAt(i, m);
  }
  rock.count = 6;
  rock.instanceMatrix.needsUpdate = true;
  // also report what a raycast down from above the rock hits
  const ray = new THREE.Raycaster(new THREE.Vector3(pos.x, pos.y + 30, pos.z), new THREE.Vector3(0,-1,0), 0.1, 60);
  const hits = ray.intersectObjects(scene.children, true).slice(0,4).map(h => ({ name: h.object.type + ':' + (h.object.name||''), y: +h.point.y.toFixed(2) }));
  return { playerY: +player.pos.y.toFixed(2), rockParentType: rock.parent.type, rockWorldPos: rock.getWorldPosition(new THREE.Vector3()).toArray().map(v=>+v.toFixed(1)), hits, rockVisible: rock.visible, layers: rock.layers.mask, camLayers: cam.layers.mask };
});
console.log(JSON.stringify(out));
await p.evaluate(() => { window.__fps.look(1.2, -0.25); window.__fps.simulate(0.2); window.__fps.renderOnce(); });
await sleep(300);
await p.screenshot({ path: '/downloads/diag-rock-front.png' });
await b.close();
