import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'https://vivekpathak235.github.io/fps-shooting-game/?v=probe1';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hide-scrollbars','--mute-audio'] });
const p = await b.newPage();
const pageErrors = [], consoleMsgs = [], failed = [];
p.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 400)));
p.on('console', (m) => { if (['error','warning'].includes(m.type())) consoleMsgs.push(m.type() + ': ' + String(m.text()).slice(0, 300)); });
p.on('requestfailed', (r) => failed.push(r.url().slice(-80) + ' ' + (r.failure() && r.failure().errorText)));
await p.setViewport({ width: 412, height: 869, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const t0 = Date.now();
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 120000 });
const loadMs = Date.now() - t0;
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 90000 });
await p.click('#start');
await sleep(1200);
const st = await p.evaluate(() => {
  const f = window.__fps;
  const s = f.state();
  const gl = f.renderer && f.renderer.getContext ? f.renderer.getContext() : null;
  return {
    ready: f.ready, missionState: f.mission.state, objTitle: document.getElementById('objTitle').textContent,
    objDist: document.getElementById('objDist').textContent, health: s.health, dead: s.dead,
    drawCalls: s.drawCalls, triangles: s.triangles, fps: s.fps, chunks: s.chunks,
    contextLost: gl ? gl.isContextLost() : null,
    glError: gl ? gl.getError() : null,
    errors: s.errors, weapon: s.weapon, mag: s.mag, pos: s.pos,
  };
});
await p.screenshot({ path: '/downloads/probe-live-412x869.png' });
await sleep(1500);
const st2 = await p.evaluate(() => { const f = window.__fps; const s = f.state(); return { pos: s.pos, fps: s.fps, drawCalls: s.drawCalls, errors: s.errors }; });
await p.screenshot({ path: '/downloads/probe-live-412x869b.png' });
console.log(JSON.stringify({ url: URL, loadMs, st, st2, pageErrors, consoleMsgs, failed }, null, 1));
await b.close();
