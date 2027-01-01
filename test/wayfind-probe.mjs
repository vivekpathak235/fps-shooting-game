import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage(); await p.setViewport({ width: 412, height: 869, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/') + '?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
await p.click('#start'); await sleep(700);
await p.evaluate(() => window.__fps.mission.start(0));
await sleep(800);
const probe = async (label, mutate) => {
  if (mutate) { await p.evaluate(mutate); await sleep(1800); }
  return p.evaluate((label) => {
    const f = window.__fps; const m = f.mission;
    const arrow = document.getElementById('objArrow');
    const ar = arrow.getBoundingClientRect();
    const cs = getComputedStyle(arrow);
    const marker = m.marker;
    let screen = null;
    if (marker) {
      const v = marker.position.clone().project(f.camera);
      screen = { x: Math.round((v.x * 0.5 + 0.5) * window.innerWidth), y: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight), z: +v.z.toFixed(3) };
    }
    return { label, dist: Math.round(m.distanceToMarker()), state: m.state,
      markerExists: !!marker, markerVisible: marker ? marker.visible : null,
      markerScreen: screen, inFrustum: screen ? (Math.abs(screen.x - window.innerWidth / 2) < window.innerWidth / 2 && screen.y > 0 && screen.y < window.innerHeight && screen.z < 1) : null,
      arrow: { display: cs.display, opacity: cs.opacity, w: Math.round(ar.width), h: Math.round(ar.height), x: Math.round(ar.x), y: Math.round(ar.y) },
      yaw: +f.player.yaw.toFixed(2), bearing: getComputedStyle(document.getElementById('objBearing')).transform, arrowText: document.getElementById('objArrow').textContent.trim() };
  }, label);
};
const out = [];
out.push(await probe('facing-target'));
out.push(await probe('target-behind', () => { const f = window.__fps; f.player.yaw += Math.PI; }));
out.push(await probe('target-right', () => { const f = window.__fps; f.player.yaw -= Math.PI / 2; }));
await p.screenshot({ path: '/downloads/wayfind-side.png' });
console.log(JSON.stringify({ out, errs: errs.slice(0, 2) }));
await b.close();
