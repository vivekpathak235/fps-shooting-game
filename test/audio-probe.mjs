import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 140)); });
await p.goto((process.env.URL || 'http://localhost:4184/') + '?nofs=1&touch=1', { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
const before = await p.evaluate(() => window.__fps.state().audio);
await p.evaluate(() => document.getElementById('start').click());
await sleep(900);
const spots = [
  { id: 'spawn', x: 0, z: 38 },
  { id: 'road', x: 18, z: 80 },
  { id: 'bank', x: 245, z: 1050 },
  { id: 'forest', x: -640, z: -840 },
  { id: 'alpine', x: 700, z: -700 },
];
const rows = [];
for (const s of spots) {
  const r = await p.evaluate((s) => {
    const f = window.__fps;
    f.setPos(s.x, s.z);
    f.simulate(2.5);
    const st = f.state();
    return { id: s.id, pos: st.pos.map((v) => Math.round(v)), surface: f.world.surfaceAt(f.player.pos.x, f.player.pos.z), audio: st.audio };
  }, s);
  rows.push(r);
}
const cost = await p.evaluate(() => {
  const f = window.__fps;
  const a = window.__fps.audio || null;
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) {
    const p = f.player.pos;
    f.state();
  }
  const t1 = performance.now();
  return { stateCalls200: +(t1 - t0).toFixed(1) };
});
const muted = await p.evaluate(() => { const m = window.__fps.toggleMute(); const st = window.__fps.state().audio; window.__fps.toggleMute(); return { afterToggle: m, state: st }; });
await p.screenshot({ path: '/downloads/audio-phone.png' });
console.log(JSON.stringify({ before, rows, cost, muted, errors: errs.slice(0, 3) }, null, 1));
await b.close();
