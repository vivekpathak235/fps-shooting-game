import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:4183/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL + '?touch=1&nofs=1', { waitUntil: 'networkidle2', timeout: 90000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 90000 });
await p.click('#start');
await sleep(900);
const out = {};
out.fpsLayout = await p.evaluate(() => {
  const vis = (id) => {
    const el = document.getElementById(id);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return st.display === 'none' ? null : { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  return { stick: vis('stick'), fire: vis('btnFire'), gas: vis('btnGas') };
});
await p.screenshot({ path: '/downloads/touch-fps.png' });
await p.evaluate(() => { window.__fps.enterCar(); window.__fps.simulate(0.4); });
await sleep(500);
out.driveLayout = await p.evaluate(() => {
  const ids = ['btnLeft','btnRight','btnGas','btnBrake','btnDrive','btnCam','btnMode','carHud','stick'];
  const out = {};
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) { out[id] = 'missing'; continue; }
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden') { out[id] = 'hidden'; continue; }
    const r = el.getBoundingClientRect();
    out[id] = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  }
  const boxes = Object.entries(out).filter(([, v]) => typeof v === 'object');
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [na, a] = boxes[i], [nb, c] = boxes[j];
      const ox = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x);
      const oy = Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y);
      if (ox > 2 && oy > 2) overlaps.push(`${na}/${nb} ${ox}x${oy}`);
    }
  }
  return { boxes: out, overlaps };
});
await p.screenshot({ path: '/downloads/touch-drive.png' });
out.press = await p.evaluate(() => {
  const fire = (id, type) => document.getElementById(id).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch' }));
  const before = window.__fps.state().vehicle;
  fire('btnGas', 'pointerdown');
  window.__fps.simulate(2.5);
  const s1 = window.__fps.state().vehicle;
  fire('btnRight', 'pointerdown');
  window.__fps.simulate(1.2);
  const s2 = window.__fps.state().vehicle;
  fire('btnRight', 'pointerup');
  fire('btnGas', 'pointerup');
  window.__fps.simulate(0.3);
  return { kmh: s1.kmh, gear: s1.gear, yawDelta: +(s2.yaw - s1.yaw).toFixed(3), kmhAfter: window.__fps.state().vehicle.kmh, beforeKmh: before.kmh };
});
out.brake = await p.evaluate(() => {
  const fire = (id, type) => document.getElementById(id).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 2, pointerType: 'touch' }));
  fire('btnBrake', 'pointerdown');
  window.__fps.simulate(3);
  const s = window.__fps.state().vehicle;
  fire('btnBrake', 'pointerup');
  return { kmh: s.kmh, speed: s.speed };
});
await p.screenshot({ path: '/downloads/touch-drive2.png' });
out.backOnFoot = await p.evaluate(() => {
  window.__fps.exitCar();
  window.__fps.simulate(0.3);
  const st = getComputedStyle(document.getElementById('stick'));
  const left = getComputedStyle(document.getElementById('btnLeft'));
  return { stickVisible: st.display !== 'none', arrowsHidden: left.display === 'none', driving: window.__fps.state().vehicle.driving };
});
await sleep(300);
await p.screenshot({ path: '/downloads/touch-fps2.png' });
out.errors = errs.slice(0, 3);
console.log(JSON.stringify(out, null, 1));
await b.close();
