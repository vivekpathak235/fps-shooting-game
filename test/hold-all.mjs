// Every mission, start to finish, at two phone sizes.
//
// For each mission: open the mission list, click its card, approach the site,
// clear the defenders, stand on the point for the hold beat while the
// counterattack comes in, and read the results panel. Also runs a passive pass
// where the player never fires back during the hold, to measure what the
// counterattackers actually cost.
//
// Writes /workspace/fps/test/hold-out/report.json after every mission so a long
// run can be watched, and PNGs into /workspace/fps/test/hold-out/.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.URL || 'http://127.0.0.1:8099/';
const OUT = process.env.OUT || '/workspace/fps/test/hold-out';
const MODE = process.env.MODE || 'both'; // both | play | passive
const ONLY = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;
const SIZES = [
  { w: 360, h: 640, tag: '360x640' },
  { w: 412, h: 869, tag: '412x869' },
].filter((s) => !process.env.SIZE || s.tag === process.env.SIZE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

const report = { url: URL, startedAt: new Date().toISOString(), runs: [], failures: [] };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio'],
});

async function openPage(size) {
  const p = await browser.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  p.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 300)));
  p.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(String(m.text()).slice(0, 300));
  });
  await p.setViewport({ width: size.w, height: size.h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto(URL + '?muteAudio=true', { waitUntil: 'networkidle2', timeout: 120000 });
  await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });
  await p.waitForFunction("!document.getElementById('start').disabled", { timeout: 90000 });
  await sleep(400);
  await p.click('#start');
  await sleep(600);
  return { p, pageErrors, consoleErrors };
}

// pick the mission off the grid, the way a player does
async function selectMission(p, i) {
  return p.evaluate((idx) => {
    const f = window.__fps;
    f.mission.openList();
    const grid = document.getElementById('misGrid');
    const cards = grid.querySelectorAll('button.mis');
    const btn = grid.querySelector('button[data-i="' + idx + '"]');
    const label = btn ? btn.textContent : null;
    if (btn) btn.click();
    const m = f.mission;
    return {
      cards: cards.length,
      cardLabel: label,
      missionId: m.mission.id,
      missionName: m.mission.name,
      hold: m.mission.hold || 0,
      state: m.state,
      dist: Math.round(m.distanceToMarker()),
      hp: Math.round(f.state().health),
      listOpen: document.getElementById('missions').classList.contains('on'),
    };
  }, i);
}

// walk in to the site: stand 40 m out, look at it, let the wave spawn
async function approach(p) {
  return p.evaluate(() => {
    const f = window.__fps;
    const m = f.mission;
    const site = f.world.sites.find((s) => s.id === m.mission.site);
    let spot = null;
    for (let k = 0; k < 32; k++) {
      const a = k * 0.61;
      const q = f.world.freePoint(site.x + Math.cos(a) * 40, site.z + Math.sin(a) * 40, { maxR: 8 });
      const d = Math.hypot(q.x - site.x, q.z - site.z);
      if (d > 30 && d < 46) { spot = q; break; }
    }
    if (!spot) spot = { x: site.x + 40, z: site.z };
    f.setPos(spot.x, spot.z);
    f.look(Math.atan2(-(site.x - spot.x), -(site.z - spot.z)), -0.03);
    f.advance(0.4);
    return {
      state: m.state,
      spawned: m.spawned,
      alive: f.enemies.aliveCount,
      dist: Math.round(m.distanceToMarker()),
      hp: Math.round(f.state().health),
      objText: document.getElementById('objText').textContent,
    };
  });
}

// clear the site: kill the defenders (the mission's own kill path, so the
// score, the kill count and the completion check all run for real)
async function clearSite(p) {
  return p.evaluate(() => {
    const f = window.__fps;
    const m = f.mission;
    let guard = 0;
    while (m.state === 'fight' && guard++ < 400) {
      for (const e of f.enemies.list) if (!e.dead) e.damage(99, f.player.pos);
      f.simulate(0.1);
    }
    f.renderOnce();
    return {
      state: m.state,
      kills: m.kills,
      spawned: m.spawned,
      alive: f.enemies.aliveCount,
      holdT: m.holdT,
      holdRadius: m.holdRadius,
      hp: Math.round(f.state().health),
      objText: document.getElementById('objText').textContent,
      objDist: document.getElementById('objDist').textContent,
    };
  });
}

async function standOnPoint(p) {
  return p.evaluate(() => {
    const f = window.__fps;
    const m = f.mission;
    const site = f.world.sites.find((s) => s.id === m.mission.site);
    const q = f.world.freePoint(site.x, site.z, { maxR: 6 });
    f.setPos(q.x, q.z);
    f.look(Math.atan2(-(site.x - q.x), -(site.z - q.z)), -0.04);
    f.advance(0.25);
    f.renderOnce();
    return {
      state: m.state,
      holdT: +m.holdT.toFixed(1),
      left: m.holdLeft(),
      dist: Math.round(m.distanceToMarker()),
      inZone: m.distanceToMarker() <= m.holdRadius,
      hp: Math.round(f.state().health),
      objTitle: document.getElementById('objTitle').textContent,
      objText: document.getElementById('objText').textContent,
      objDist: document.getElementById('objDist').textContent,
    };
  });
}

// the hold beat. fight === true: a competent player, each counterattacker gets
// about 2.4 s of fire before it goes down. fight === false: he never fires.
async function holdBeat(p, seconds, fight) {
  return p.evaluate((secs, shooting) => {
    const f = window.__fps;
    const m = f.mission;
    const ages = new Map();
    const startHp = f.state().health;
    let killed = 0;
    let peakAlive = 0;
    let guard = 0;
    while (m.state === 'hold' && m.holdT < secs && guard++ < 600) {
      const alive = f.enemies.list.filter((e) => !e.dead);
      peakAlive = Math.max(peakAlive, alive.length);
      for (const e of alive) {
        const age = (ages.get(e) || 0) + 0.2;
        ages.set(e, age);
        if (shooting && age >= 2.4) {
          e.damage(99, f.player.pos);
          killed++;
        }
      }
      f.simulate(0.2);
    }
    f.renderOnce();
    return {
      state: m.state,
      holdT: +m.holdT.toFixed(1),
      left: m.holdLeft(),
      hp: Math.round(f.state().health),
      damage: Math.round(startHp - f.state().health),
      totalDamage: Math.round(m.damageTaken),
      killed,
      peakAlive,
      alive: f.enemies.aliveCount,
      objText: document.getElementById('objText').textContent,
      objDist: document.getElementById('objDist').textContent,
    };
  }, seconds, fight);
}

async function results(p) {
  return p.evaluate(() => {
    const f = window.__fps;
    const m = f.mission;
    const panel = document.getElementById('results');
    const rows = [...document.querySelectorAll('#resRows li')].map((li) => li.textContent);
    return {
      state: m.state,
      resultsOn: panel.classList.contains('on'),
      title: document.getElementById('resTitle').textContent,
      score: document.getElementById('resScore').textContent,
      medals: document.getElementById('resMedals').textContent,
      rows,
      elapsed: Math.round(m.elapsed),
      kills: m.kills,
      damageTaken: Math.round(m.damageTaken),
      errors: f.state().errors.slice(0, 5),
    };
  });
}

async function shoot(p, file) {
  const dest = path.join(OUT, file);
  await p.screenshot({ path: dest });
  return dest;
}

for (const size of SIZES) {
  // one page per size: the world takes a while to build, so reloading for every
  // mission would cost more than the missions themselves
  const shared = await openPage(size);
  const t0 = Date.now();
  for (let i = 0; i < 10; i++) {
    if (ONLY && !ONLY.includes(i)) continue;
    const run = { size: size.tag, missionIndex: i, steps: {}, frames: [], problems: [], ms: 0 };
    const started = Date.now();
    const page = shared.p;
    const opened = shared;
    try {
      run.steps.select = await selectMission(page, i);
      if (run.steps.select.state !== 'travel') run.problems.push('select: state ' + run.steps.select.state);
      if (!(run.steps.select.dist > 120 && run.steps.select.dist < 210)) run.problems.push('select: start distance ' + run.steps.select.dist);
      if (run.steps.select.listOpen) run.problems.push('select: mission list still open');
      if (!run.steps.select.hold) run.problems.push('select: mission has no hold beat');

      run.steps.approach = await approach(page);
      if (run.steps.approach.state !== 'fight') run.problems.push('approach: state ' + run.steps.approach.state);
      if (run.steps.approach.alive < 1) run.problems.push('approach: no hostiles spawned');

      run.steps.clear = await clearSite(page);
      if (run.steps.clear.state !== 'hold') run.problems.push('clear: state ' + run.steps.clear.state + ' after clearing');
      if (run.steps.clear.kills < 4) run.problems.push('clear: only ' + run.steps.clear.kills + ' kills');

      run.steps.stand = await standOnPoint(page);
      if (!run.steps.stand.inZone) run.problems.push('stand: not inside the 16 m zone');
      if (MODE !== 'passive') {
        run.frames.push(await shoot(page, `hold-start-${size.tag}-m${i}.png`));
      }

      // first half of the hold, then a frame mid-beat, then the rest
      run.steps.holdA = await holdBeat(page, 15, MODE !== 'passive');
      if (MODE !== 'passive') {
        run.frames.push(await shoot(page, `hold-mid-${size.tag}-m${i}.png`));
      }
      run.steps.holdB = await holdBeat(page, 40, MODE !== 'passive');
      run.steps.result = await results(page);
      if (MODE !== 'passive') {
        run.frames.push(await shoot(page, `hold-done-${size.tag}-m${i}.png`));
      }
      if (run.steps.result.state !== 'done') run.problems.push('end: state ' + run.steps.result.state + ' (' + run.steps.result.title + ')');
      if (!run.steps.result.resultsOn) run.problems.push('end: results panel not shown');
      if (run.steps.result.errors.length) run.problems.push('page errors: ' + run.steps.result.errors.join(' | '));
      if (opened.pageErrors.length) run.problems.push('pageerror: ' + opened.pageErrors.join(' | '));
      const realConsole = opened.consoleErrors.filter((t) => !/favicon|net::ERR_|Failed to load resource/i.test(t));
      if (realConsole.length) run.problems.push('console: ' + realConsole.join(' | '));
    } catch (err) {
      run.problems.push('threw: ' + String(err.message).slice(0, 300));
    }
    run.ms = Date.now() - started;
    report.runs.push(run);
    if (run.problems.length) report.failures.push({ size: size.tag, missionIndex: i, problems: run.problems });
    save();
    console.log(size.tag, i, run.steps.select ? run.steps.select.missionName : '?', run.ms + 'ms', run.problems.length ? 'PROBLEMS ' + run.problems.join('; ') : 'ok');
  }
  console.log('page lifetime', Date.now() - t0, 'ms');
  await shared.p.close().catch(() => {});
}

await browser.close();
report.finishedAt = new Date().toISOString();
report.summary = {
  runs: report.runs.length,
  failures: report.failures.length,
};
save();
console.log('DONE', JSON.stringify(report.summary));
