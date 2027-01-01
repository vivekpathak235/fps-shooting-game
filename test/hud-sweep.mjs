import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sizes = (process.env.SIZES || '360x640,393x786,412x869').split(',').map((s) => s.split('x').map(Number));
const IDS = ['objective','objArrow','healthWrap','ammo','weaponName','fps','perf','btnMute','btnFullscreen','stick','btnFire','btnReload','btnJump','btnSwap','btnAds','hint','reload','missions','results','misGrid'];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const report = [];
for (const [w, h] of sizes) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto((process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/') + '?t=1', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 60000 });
  await p.click('#start'); await sleep(600);
  const scan = async (label) => {
    const r = await p.evaluate((ids) => {
      const vis = [];
      for (const id of ids) {
        const e = document.getElementById(id);
        if (!e) continue;
        const st = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        if (st.display === 'none' || st.visibility === 'hidden' || r.width < 1 || r.height < 1) continue;
        vis.push({ id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
      }
      const pairs = [];
      for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
        const a = vis[i], c = vis[j];
        const ox = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x);
        const oy = Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y);
        if (ox > 2 && oy > 2) pairs.push([a.id, c.id, ox + 'x' + oy]);
      }
      const covered = [];
      for (const v of vis) {
        const cx = v.x + v.w / 2, cy = v.y + v.h / 2;
        const top = document.elementFromPoint(cx, cy);
        const host = document.getElementById(v.id);
        if (top && host && top !== host && !host.contains(top) && !top.contains(host)) covered.push([v.id, top.id || top.tagName.toLowerCase()]);
      }
      return { vis, pairs, covered };
    }, IDS);
    if (r.pairs.length || r.covered.length) report.push({ size: w + 'x' + h, label, pairs: r.pairs, covered: r.covered });
  };
  await p.evaluate(() => window.__fps.mission.start(0)); await sleep(900); await scan('gameplay');
  await p.evaluate(() => { const f = window.__fps; f.player.yaw = f.player.yaw + Math.PI; f.advance(0.5); }); await sleep(400); await scan('objective-offscreen');
  await p.evaluate(() => { const f = window.__fps; const m = f.mission; const s = f.world.sites.find((x) => x.id === m.mission.site); f.setPos(s.x + 2, s.z + 2); f.advance(1.4); for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(99, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true); f.advance(0.8); f.setPos(s.x + 12, s.z + 12); f.advance(0.5); }); await sleep(400); await scan('hold');
  await p.click('#fps'); await sleep(300); await scan('stats-open');
  await p.click('#fps'); await sleep(200);
  await p.evaluate(() => window.__fps.mission.openList()); await sleep(500); await scan('missions-grid');
  await p.evaluate(() => { const g = document.querySelectorAll('#misGrid .mis'); const tiles = []; for (const t of g) { const r = t.getBoundingClientRect(); tiles.push({ t: t.querySelector('b').textContent, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), scrollW: t.scrollWidth, clientW: t.clientWidth }); } window.__tiles = tiles; }); 
  const tiles = await p.evaluate(() => window.__tiles);
  const tileOverlaps = [];
  for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) {
    const a = tiles[i], c = tiles[j];
    const ox = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x);
    const oy = Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y);
    if (ox > 2 && oy > 2) tileOverlaps.push([a.t, c.t, ox + 'x' + oy]);
  }
  const clipped = tiles.filter((t) => t.scrollW > t.clientW + 1).map((t) => t.t);
  report.push({ size: w + 'x' + h, label: 'tiles', count: tiles.length, tileOverlaps, clipped });
  await p.evaluate(() => { const f = window.__fps; f.mission.closeList(); const m = f.mission; const s = f.world.sites.find((x) => x.id === m.mission.site); f.setPos(s.x + 2, s.z + 2); f.advance(1.4); for (const e of f.enemies.list.slice()) if (!e.dead) e.damage(99, { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, true); f.advance(0.6); for (let i = 0; i < 10 && m.state === 'hold'; i++) f.advance(4); }); await sleep(600); await scan('results');
  report.push({ size: w + 'x' + h, errs: errs.slice(0, 2) });
  await p.close();
}
console.log(JSON.stringify(report));
await b.close();
