// Nothing may overlap anything else on a phone, at any shape.
//
// Every visible HUD and touch element is measured, compared pairwise, and hit
// tested at its centre with elementFromPoint. Runs as a touch phone at each
// size, through gameplay, an off-screen objective, the hold beat, the stats
// panel, the mission grid and driving.
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sizes = (process.env.SIZES || '1568x741,915x412,800x360,412x869').split(',').map((s) => s.split('x').map(Number));
const IDS = ['objective', 'navBadge', 'healthWrap', 'ammo', 'weaponName', 'fps', 'perf', 'btnMute', 'btnFullscreen',
  'stick', 'btnFire', 'btnReload', 'btnJump', 'btnSwap', 'btnAds', 'hint', 'reload', 'missions', 'results',
  'btnDrive', 'btnLeft', 'btnRight', 'btnGas', 'btnBrake', 'btnCam', 'btnMode', 'carHud', 'carPrompt', 'carView'];
const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio'],
});
const out = { url: process.env.URL || 'http://127.0.0.1:8099/', sizes: [], problems: 0 };
for (const [w, h] of sizes) {
  const p = await b.newPage();
  // a phone: touch input at every size, landscape ones included
  await p.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(out.url + '?t=1&muteAudio=true', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 90000 });
  await p.click('#start');
  await sleep(600);
  const size = { size: w + 'x' + h, states: [], errors: errs };
  const scan = async (label) => {
    const r = await p.evaluate((ids) => {
      const vis = [];
      for (const id of ids) {
        const e = document.getElementById(id);
        if (!e) continue;
        const st = getComputedStyle(e);
        const rc = e.getBoundingClientRect();
        if (st.display === 'none' || st.visibility === 'hidden' || rc.width < 1 || rc.height < 1) continue;
        vis.push({ id, x: Math.round(rc.x), y: Math.round(rc.y), w: Math.round(rc.width), h: Math.round(rc.height) });
      }
      const pairs = [];
      for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
        const a = vis[i], c = vis[j];
        const ox = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x);
        const oy = Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y);
        if (ox > 2 && oy > 2) pairs.push({ a: a.id, b: c.id, overlap: ox + 'x' + oy });
      }
      const covered = [];
      for (const v of vis) {
        const top = document.elementFromPoint(v.x + v.w / 2, v.y + v.h / 2);
        const host = document.getElementById(v.id);
        if (top && host && top !== host && !host.contains(top) && !top.contains(host)) covered.push({ id: v.id, by: top.id || top.tagName.toLowerCase() });
      }
      const off = vis.filter((v) => v.x < -1 || v.y < -1 || v.x + v.w > innerWidth + 1 || v.y + v.h > innerHeight + 1).map((v) => v.id);
      return { vis, pairs, covered, off };
    }, IDS);
    const state = { label, elements: r.vis.length, pairs: r.pairs, covered: r.covered, offscreen: r.off };
    if (r.pairs.length || r.covered.length || r.off.length) out.problems += r.pairs.length + r.covered.length + r.off.length;
    size.states.push(state);
  };
  await p.evaluate(() => window.__fps.mission.start(0));
  await sleep(800);
  await scan('gameplay');
  // wayfinding: put the objective square to his right and read the badge
  const badge = await p.evaluate(() => {
    const f = window.__fps, m = f.mission;
    const s = f.world.sites.find((x) => x.id === m.mission.site);
    f.setPos(s.x + 60, s.z, 0);
    f.look(Math.atan2(-(s.x - (s.x + 60)), -(s.z - s.z)) + Math.PI / 2, -0.03);
    f.advance(0.35);
    f.renderOnce();
    const el = document.getElementById('navArrow');
    const st = getComputedStyle(el);
    return { shown: document.getElementById('navBadge').classList.contains('on'), arrow: el.style.transform, dist: document.getElementById('navDist').textContent, bearing: document.getElementById('objBearing').style.transform, matrix: st.transform };
  });
  size.wayfinding = badge;
  await p.screenshot({ path: '/workspace/fps/test/hold-out/wayfind-' + w + 'x' + h + '.png' });
  await scan('objective-right');
  await p.evaluate(() => {
    const f = window.__fps; const m = f.mission;
    const s = f.world.sites.find((x) => x.id === m.mission.site);
    f.setPos(s.x + 2, s.z + 2); f.advance(1.4);
    for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(99, f.player.pos);
    f.advance(0.6);
  });
  await sleep(400);
  await scan('hold');
  await p.click('#fps');
  await sleep(300);
  await scan('stats-open');
  await p.click('#fps');
  await sleep(200);
  await p.evaluate(() => window.__fps.mission.openList());
  await sleep(400);
  await scan('missions-grid');
  await p.evaluate(() => { document.getElementById('misClose').click(); const f = window.__fps; f.enterCar(); f.advance(0.4); f.renderOnce(); });
  await sleep(500);
  await scan('driving');
  out.sizes.push(size);
  await p.close();
}
console.log(JSON.stringify(out, null, 1));
await b.close();
