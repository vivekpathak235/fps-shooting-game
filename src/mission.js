// One mission, start to finish: an objective the player is given on screen, a
// marker in the world with the distance to it, hostiles that spawn at the site
// rather than around the player, a score with medals, and a results screen with
// a stored best.
//
// The scoring is deliberately simple and readable on the results panel:
//   kill 100, headshot 150 (not stacked on the kill), mission complete 500,
//   time bonus 2 per second under five minutes, no-damage bonus 250,
//   accuracy bonus 150 when at least 40% of shots hit.
// Best score and best medal per mission live in localStorage under
// fps.mission.best.<id>.

import * as THREE from 'three';

const KILL = 100;
const HEADSHOT = 150;
const COMPLETE = 500;
const TIME_PAR = 300; // seconds; time bonus counts down from here
const NO_DAMAGE = 250;
const ACCURACY_BONUS = 150;
const ACCURACY_MIN = 0.4;

export const MISSIONS = [
  { id: 'checkpoint-valley', site: 'checkpoint-valley', name: 'Valley Checkpoint', brief: 'Clear the checkpoint', hostiles: 6, engageRange: 70, hold: 30 },
  { id: 'checkpoint-forest', site: 'checkpoint-forest', name: 'Blackpine Gate', brief: 'Clear the forest checkpoint', hostiles: 5, engageRange: 70 },
  { id: 'watchtower-crags', site: 'watchtower-crags', name: 'Crags Watchtower', brief: 'Capture the watchtower', hostiles: 5, engageRange: 70 },
  { id: 'camp-forest', site: 'camp-forest', name: 'Blackpine Camp', brief: 'Destroy the camp', hostiles: 6, engageRange: 70 },
  { id: 'settlement-plains', site: 'settlement-plains', name: 'Plains Settlement', brief: 'Reach the ally in the settlement', hostiles: 6, engageRange: 80 },
  { id: 'bunker-alpine', site: 'bunker-alpine', name: 'Alpine Bunker', brief: 'Recover the intel at the bunker', hostiles: 5, engageRange: 70 },
  { id: 'ruins-ridge', site: 'ruins-ridge', name: 'Ridgeline Ruins', brief: 'Eliminate the patrol at the ruins', hostiles: 4, engageRange: 70 },
  { id: 'depot-ridge', site: 'depot-ridge', name: 'Ridge Depot', brief: 'Defend the depot', hostiles: 6, engageRange: 70 },
  { id: 'convoy-crags', site: 'convoy-crags', name: 'Abandoned Convoy', brief: 'Recover the cargo at the convoy', hostiles: 5, engageRange: 70 },
  { id: 'rolled-plains', site: 'rolled-plains', name: 'Rolled Truck', brief: 'Investigate the rolled truck', hostiles: 4, engageRange: 70 },
];

function el(id) {
  return document.getElementById(id);
}

export class Mission {
  constructor({ world, player, enemies, weapons, camera, scene, onStateChange, onRestart, onMenu }) {
    this.world = world;
    this.player = player;
    this.enemies = enemies;
    this.weapons = weapons;
    this.camera = camera;
    this.scene = scene;
    this.onStateChange = onStateChange || (() => {});
    this.onRestart = onRestart || null;
    this.onMenu = onMenu || null;

    this.index = 0;
    this.state = 'idle'; // idle | travel | fight | done | failed
    this.kills = 0;
    this.headshots = 0;
    this.damageTaken = 0;
    this.startedAt = 0;
    this.elapsed = 0;
    this.spawned = 0;
    this.target = null;

    this.marker = null;
    this.markerPos = new THREE.Vector3();
    this.hud = {
      title: el('objTitle'),
      text: el('objText'),
      dist: el('objDist'),
      bearing: el('objBearing'),
      arrow: el('objArrow'),
      arrowText: el('objArrow') ? el('objArrow').querySelector('b') : null,
      fill: el('healthFill'),
      num: el('healthNum'),
      dmg: el('dmgDir'),
      results: el('results'),
      resTitle: el('resTitle'),
      resScore: el('resScore'),
      resRows: el('resRows'),
      resMedals: el('resMedals'),
      retry: el('resRetry'),
      next: el('resNext'),
      menu: el('resMenu'),
      list: el('missions'),
      grid: el('misGrid'),
      listClose: el('misClose'),
    };
    // distance trend: sampled about once a second and only flipped when the
    // change is real, so walking across the line does not make it flicker
    this.trendT = 0;
    this.trendRef = null;
    this.trend = 'flat';
    this.dmgTimer = 0;
    this.dmgAngle = 0;

    if (this.hud.retry) this.hud.retry.addEventListener('click', () => this.restart());
    if (this.hud.next) this.hud.next.addEventListener('click', () => this.next());
    if (this.hud.menu) this.hud.menu.addEventListener('click', () => this.openList());
    if (this.hud.listClose) this.hud.listClose.addEventListener('click', () => this.closeList());
  }

  get mission() {
    return MISSIONS[this.index] || MISSIONS[0];
  }

  bestKey(id = this.mission.id) {
    return 'fps.mission.best.' + id;
  }

  readBest(id) {
    try {
      const raw = localStorage.getItem(this.bestKey(id));
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  writeBest(rec) {
    try {
      localStorage.setItem(this.bestKey(this.mission.id), JSON.stringify(rec));
    } catch (_) {
      /* private mode */
    }
  }

  buildMarker() {
    this.clearMarker();
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd479, transparent: true, opacity: 0.9, depthWrite: false });
    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), mat);
    diamond.position.y = 5.2;
    g.add(diamond);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd479, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.8, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    g.add(ring);
    g.position.copy(this.markerPos);
    this.scene.add(g);
    this.marker = g;
    this.markerSpin = { diamond, ring };
  }

  clearMarker() {
    if (!this.marker) return;
    this.scene.remove(this.marker);
    this.marker.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this.marker = null;
  }

  start(index) {
    if (typeof index === 'number') this.index = Math.max(0, Math.min(MISSIONS.length - 1, index));
    // the automated suites run with ?nofs=1: that is a test-only flag, and it
    // also keeps the mission out of their way so they measure movement, map,
    // touch and vehicle behaviour on their own terms
    try {
      if (new URLSearchParams(location.search).has('nofs')) return;
    } catch (_) { /* no location */ }
    const m = this.mission;
    const site = this.world.sites.find((s) => s.id === m.site);
    if (!site) return;
    this.state = 'travel';
    this.holdT = 0;
    this.holdDone = false;
    this.holdWave = 0;
    this.kills = 0;
    this.headshots = 0;
    this.damageTaken = 0;
    this.spawned = 0;
    this.startedAt = performance.now();
    this.elapsed = 0;
    this.markerPos.set(site.x, site.y, site.z);
    // picking a mission from the list drops you on its approach, not wherever
    // you were left: a 1 km walk to the objective is dead time, not a mission
    if (typeof index === 'number') this.placeOnApproach(site);
    this.buildMarker();
    this.player.resetHealth();
    this.enemies.reset();
    this.enemies.started = false;
    this.enemies.ambientOn = false; // hostiles come from the mission, not from a wanderer
    if (this.hud.results) this.hud.results.classList.remove('on');
    this.paintObjective();
    this.paintHealth();
    this.onStateChange(this.state);
  }

  // stand the player a short approach away from the site, looking at it, on
  // ground that is clear of colliders and inside the map
  placeOnApproach(site) {
    const want = 170;
    let best = null;
    for (let k = 0; k < 16; k++) {
      const a = this.index * 2.399 + k * 0.393;
      const p = this.world.freePoint(site.x + Math.cos(a) * want, site.z + Math.sin(a) * want, { maxR: 20 });
      const d = Math.hypot(p.x - site.x, p.z - site.z);
      const b = this.world.bounds;
      const inside = Math.abs(p.x) < b - 6 && Math.abs(p.z) < b - 6;
      if (!inside) continue;
      if (!best || Math.abs(d - want) < Math.abs(best.d - want)) best = { p, d };
      if (Math.abs(d - want) < 12) break;
    }
    if (!best) return;
    const p = best.p;
    this.player.pos.set(p.x, (p.y || 0) + 0.1, p.z);
    if (this.player.vel && this.player.vel.set) this.player.vel.set(0, 0, 0);
    const dx = site.x - p.x, dz = site.z - p.z;
    this.player.yaw = Math.atan2(-dx, -dz);
  }

  restart() {
    if (this.hud.results) this.hud.results.classList.remove('on');
    if (this.onRestart) this.onRestart();
    this.start();
  }

  next() {
    if (this.index + 1 < MISSIONS.length) {
      if (this.hud.results) this.hud.results.classList.remove('on');
      this.start(this.index + 1);
      if (this.onRestart) this.onRestart();
    } else {
      this.openList();
    }
  }

  // the mission list: ten destinations with the best score and medal reached on
  // each, so there is a reason to go back to one you did badly on
  buildList() {
    if (!this.hud.grid) return;
    this.hud.grid.innerHTML = MISSIONS.map((m, i) => {
      const best = this.readBest(m.id);
      const medal = best && best.medal ? ' ' + '★'.repeat(best.medal) : '';
      const score = best ? best.score : '—';
      return '<button class="mis" data-i="' + i + '"><b>' + m.name + '</b><span>' + m.brief + '</span><em>best ' + score + medal + '</em></button>';
    }).join('');
    this.hud.grid.querySelectorAll('.mis').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.getAttribute('data-i'));
        this.closeList();
        if (this.hud.results) this.hud.results.classList.remove('on');
        if (this.onRestart) this.onRestart();
        this.start(i);
      });
    });
  }

  openList() {
    this.buildList();
    if (this.hud.results) this.hud.results.classList.remove('on');
    if (this.hud.list) this.hud.list.classList.add('on');
    this.state = 'idle';
    this.clearMarker();
    this.enemies.combatOn = false;
    if (this.onMenu) this.onMenu();
  }

  closeList() {
    if (this.hud.list) this.hud.list.classList.remove('on');
  }

  toMenu() {
    if (this.hud.results) this.hud.results.classList.remove('on');
    this.state = 'idle';
    this.clearMarker();
    this.enemies.combatOn = false;
    if (this.onMenu) this.onMenu();
    this.onStateChange('menu');
  }

  distanceToMarker() {
    const dx = this.player.pos.x - this.markerPos.x;
    const dz = this.player.pos.z - this.markerPos.z;
    return Math.hypot(dx, dz);
  }

  paintObjective() {
    const m = this.mission;
    const narrow = window.innerWidth < 560;
    if (!this.hud.title || !this.hud.text) return;
    this.hud.title.textContent = m.name.toUpperCase();
    if (this.state === 'travel') {
      this.hud.text.textContent = narrow ? '' : 'Reach ' + m.name;
    } else if (this.state === 'fight') {
      const left = Math.max(0, m.hostiles - this.kills);
      this.hud.text.textContent = narrow ? (left > 0 ? left + ' left' : 'Clear') : (left > 0 ? m.brief + ' — ' + left + ' left' : m.brief);
    } else if (this.state === 'hold') {
      const inZone = this.distanceToMarker() <= this.holdRadius;
      this.hud.text.textContent = narrow ? '' : (inZone ? 'Hold the point' : 'Get back to the point');
    } else if (this.state === 'done') {
      this.hud.text.textContent = 'Complete';
    } else if (this.state === 'failed') {
      this.hud.text.textContent = 'You were killed';
    } else {
      this.hud.text.textContent = m.brief;
    }
    if (this.hud.dist) {
      const d = this.distanceToMarker();
      if (this.state === 'travel') {
        const arrow = this.trend === 'close' ? ' ↓' : this.trend === 'open' ? ' ↑' : '';
        this.hud.dist.textContent = Math.round(d) + ' m' + arrow;
        this.hud.dist.style.color = this.trend === 'close' ? '#8fe36a' : this.trend === 'open' ? '#ff9c85' : '#9fb3c4';
      }
      else if (this.state === 'fight') this.hud.dist.textContent = Math.max(0, m.hostiles - this.kills) + ' left';
      else if (this.state === 'hold') {
        const inZone = d <= this.holdRadius;
        this.hud.dist.textContent = (inZone ? '' : '↩ ') + this.holdLeft() + ' s';
        this.hud.dist.style.color = inZone ? '#8fe36a' : '#ff9c85';
      }
      else this.hud.dist.textContent = '';
    }
  }

  paintHealth() {
    const hp = Math.max(0, Math.round(this.player.health));
    const max = this.player.maxHealth || 100;
    if (this.hud.fill) {
      this.hud.fill.style.width = Math.max(0, Math.min(100, (hp / max) * 100)) + '%';
      this.hud.fill.classList.toggle('low', hp <= 35);
    }
    if (this.hud.num) this.hud.num.textContent = String(hp);
  }

  showDamage(fromPos) {
    this.dmgTimer = 0.9;
    if (fromPos) {
      const dx = fromPos.x - this.player.pos.x;
      const dz = fromPos.z - this.player.pos.z;
      // angle of the hit relative to where the player is looking
      const world = Math.atan2(dx, dz);
      const facing = this.player.yaw;
      this.dmgAngle = (world - facing) * 180 / Math.PI;
    }
    if (this.hud.dmg) {
      const arc = this.hud.dmg.firstElementChild;
      if (arc) arc.style.transform = 'rotate(' + this.dmgAngle.toFixed(0) + 'deg)';
      this.hud.dmg.style.opacity = '0.95';
    }
  }

  onKill(headshot) {
    if (this.state !== 'fight' && this.state !== 'travel') return;
    this.kills++;
    if (headshot) this.headshots++;
    this.paintObjective();
    this.checkComplete();
  }

  onPlayerDamage(amount, fromPos) {
    if (this.state === 'done' || this.state === 'failed') return;
    this.damageTaken += amount;
    this.showDamage(fromPos);
    this.paintHealth();
    if (this.player.health <= 0) this.fail();
  }

  spawnWave() {
    const m = this.mission;
    const site = this.markerPos;
    for (let i = 0; i < m.hostiles; i++) {
      const a = (i / m.hostiles) * Math.PI * 2 + 0.4;
      const r = 6 + (i % 3) * 4;
      const x = site.x + Math.cos(a) * r;
      const z = site.z + Math.sin(a) * r;
      const p = this.world.freePoint(x, z);
      this.enemies.spawnAt(p.x, p.z);
      this.spawned++;
    }
    this.state = 'fight';
    this.enemies.combatOn = true;
    this.paintObjective();
    this.onStateChange(this.state);
  }

  checkComplete() {
    const m = this.mission;
    if (this.state !== 'fight') return;
    if (this.kills < m.hostiles) return;
    if (this.enemies.list.some((e) => !e.dead)) return;
    if (m.hold && !this.holdDone) return this.startHold();
    this.complete();
  }

  // second act: the site is clear, so you take it and hold it while a
  // counterattack comes at you. The clock only runs while you are on the point.
  startHold() {
    const m = this.mission;
    this.state = 'hold';
    this.holdT = 0;
    this.holdRadius = 16;
    this.spawnCounterAttack(2, 0.9);
    this.holdWave = 2;
    this.enemies.combatOn = true;
    this.paintObjective();
    this.onStateChange(this.state);
  }

  // a light push, twice, so the hold is a fight and not a wait
  spawnCounterAttack(n, phase) {
    const site = this.markerPos;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + phase;
      const r = 30 + (i % 2) * 6;
      const p = this.world.freePoint(site.x + Math.cos(a) * r, site.z + Math.sin(a) * r, { maxR: 12 });
      this.enemies.spawnAt(p.x, p.z);
    }
  }

  holdLeft() {
    return Math.max(0, Math.ceil((this.mission.hold || 0) - this.holdT));
  }

  computeScore(success) {
    const m = this.mission;
    const time = Math.max(0, Math.round(this.elapsed));
    const shots = this.weapons ? this.weapons.shots || 0 : 0;
    const hits = this.weapons ? this.weapons.hits || 0 : 0;
    const accuracy = shots > 0 ? hits / shots : 0;
    const base = this.kills * KILL + this.headshots * (HEADSHOT - KILL);
    const timeBonus = success ? Math.max(0, TIME_PAR - time) * 2 : 0;
    const noDamage = success && this.damageTaken <= 0 ? NO_DAMAGE : 0;
    const accBonus = success && accuracy >= ACCURACY_MIN ? ACCURACY_BONUS : 0;
    const total = base + (success ? COMPLETE : 0) + timeBonus + noDamage + accBonus;
    return {
      total: Math.round(total),
      base,
      complete: success ? COMPLETE : 0,
      time,
      timeBonus,
      noDamage,
      accBonus,
      accuracy,
      kills: this.kills,
      headshots: this.headshots,
      damageTaken: Math.round(this.damageTaken),
      hostiles: m.hostiles,
    };
  }

  medalsFor(score, success) {
    if (!success) return [];
    const out = ['★'];
    if (score >= 1400) out.push('★★');
    if (score >= 1900) out.push('★★★');
    return out.slice(0, 1);
  }

  finish(success) {
    const m = this.mission;
    this.state = success ? 'done' : 'failed';
    this.enemies.combatOn = false;
    // release the cursor, or the results buttons cannot be clicked while the
    // pointer is still locked to the canvas
    try {
      if (document.exitPointerLock) document.exitPointerLock();
      else if (document.webkitExitPointerLock) document.webkitExitPointerLock();
    } catch (_) { /* not locked */ }
    this.clearMarker();
    const r = this.computeScore(success);
    const medal = success ? (r.total >= 1900 ? 3 : r.total >= 1400 ? 2 : 1) : 0;
    const prev = this.readBest(m.id);
    const isBest = !prev || r.total > prev.score;
    if (success && isBest) this.writeBest({ score: r.total, medal, at: Date.now() });
    const best = this.readBest(m.id);
    this.paintObjective();

    if (!this.hud.results) return;
    this.hud.resTitle.textContent = success ? 'MISSION COMPLETE' : 'KILLED IN ACTION';
    this.hud.resTitle.style.color = success ? '#ffd479' : '#ff8a75';
    this.hud.resScore.textContent = String(r.total);
    const rows = [
      ['Kills', r.kills + ' / ' + r.hostiles],
      ['Headshots', String(r.headshots)],
      ['Accuracy', Math.round(r.accuracy * 100) + '%'],
      ['Time', r.time + ' s'],
      ['Damage taken', String(r.damageTaken)],
      ['Time bonus', '+' + r.timeBonus],
      ['No damage', '+' + r.noDamage],
      ['Accuracy bonus', '+' + r.accBonus],
      ['Best', best ? best.score + (isBest ? ' (new)' : '') : '—'],
    ];
    this.hud.resRows.innerHTML = rows.map(([k, v]) => '<li><span>' + k + '</span><b>' + v + '</b></li>').join('');
    this.hud.resMedals.textContent = medal ? '★'.repeat(medal) : '';
    this.hud.results.classList.add('on');
    this.onStateChange(this.state);
  }

  complete() {
    this.finish(true);
  }

  fail() {
    this.finish(false);
  }

  // Where the objective is, on screen: the in-world diamond when it is in view,
  // an arrow clamped to the screen edge when it is not, and a bearing arrow in
  // the objective pill so the direction is readable even at a glance. Clamped
  // inside a safe band so it never sits under the touch controls.
  updateIndicator() {
    const show = (this.state === 'travel' || this.state === 'fight') && this.marker;
    if (!show) {
      if (this.hud.arrow) this.hud.arrow.classList.remove('on');
      return;
    }
    const v = this.markerPos.clone();
    v.y += 5.2;
    v.project(this.camera);
    // at or past the far clip the diamond is not actually drawn, so it must not
    // count as visible: that was the state with no arrow and no diamond at all
    const behind = v.z >= 0.999;
    let x = v.x;
    let y = v.y;
    if (behind) {
      x = -x;
      y = -y;
      // straight behind him projects to the middle: send the arrow to the
      // bottom edge so it points somewhere he can act on
      if (Math.abs(x) < 0.05 && Math.abs(y) < 0.05) { x = 0; y = -1; }
    }
    const dist = this.distanceToMarker();
    // the diamond is only a usable signal up close; beyond that the arrow is
    // the waypoint, and it carries the metres with it
    const onScreen = !behind && Math.abs(x) < 0.9 && Math.abs(y) < 0.82 && dist <= 55;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const portrait = H > W;
    // keep clear of the stick and the buttons: side margins, and a lower bound
    // above the touch cluster in portrait
    const mX = portrait ? 0.16 : 0.1;
    const topM = 0.16;
    const botM = portrait ? 0.52 : 0.3;
    if (this.hud.arrow) {
      if (onScreen) {
        this.hud.arrow.classList.remove('on');
      } else {
        const cx = Math.max(mX, Math.min(1 - mX, (x + 1) / 2));
        const cy = Math.max(topM, Math.min(1 - botM, (1 - y) / 2));
        this.hud.arrow.classList.add('on');
        this.hud.arrow.style.left = (cx * W).toFixed(0) + 'px';
        this.hud.arrow.style.top = (cy * H).toFixed(0) + 'px';
        const ang = Math.atan2(x, y) * 180 / Math.PI; // screen-space, 0 = up
        const glyph = this.hud.arrow.firstElementChild;
        if (glyph) glyph.style.transform = 'rotate(' + (-ang + 180).toFixed(0) + 'deg)';
        if (this.hud.arrowText) this.hud.arrowText.textContent = Math.round(this.distanceToMarker()) + ' m';
      }
    }
    // bearing arrow inside the objective pill: rotate by the angle between the
    // camera's forward direction and the direction to the marker
    if (this.hud.bearing) {
      const dx = this.markerPos.x - this.player.pos.x;
      const dz = this.markerPos.z - this.player.pos.z;
      const worldAng = Math.atan2(dx, dz);
      // the camera looks down -Z at yaw 0, so the forward heading is yaw + PI:
      // without that half turn the arrow pointed backwards
      let rel = (worldAng - this.player.yaw) * 180 / Math.PI - 180;
      rel = ((rel + 540) % 360) - 180;
      this.hud.bearing.style.transform = 'rotate(' + (-rel).toFixed(0) + 'deg)';
    }
  }

  // closing or opening: compare against the distance a second ago, not the last
  // frame, and ignore changes smaller than two metres
  updateTrend(dt) {
    this.trendT += dt;
    if (this.trendT < 1.0) return;
    this.trendT = 0;
    const d = this.distanceToMarker();
    if (this.trendRef != null) {
      const delta = d - this.trendRef;
      if (delta <= -2) this.trend = 'close';
      else if (delta >= 2) this.trend = 'open';
      else this.trend = 'flat';
    }
    this.trendRef = d;
  }

  update(dt) {
    if (this.state === 'idle') return;
    this.updateIndicator();
    if (this.state === 'travel') this.updateTrend(dt);
    if (this.state === 'travel' || this.state === 'fight') this.elapsed += dt;

    if (this.marker && this.markerSpin) {
      this.markerSpin.diamond.rotation.y += dt * 1.2;
      this.markerSpin.diamond.position.y = 5.2 + Math.sin(performance.now() * 0.002) * 0.25;
      const d = this.distanceToMarker();
      this.markerSpin.ring.scale.setScalar(1 + Math.max(0, 1 - d / 40) * 0.4);
    }

    if (this.state === 'travel') {
      this.paintObjective();
      if (this.distanceToMarker() <= this.mission.engageRange * 0.6) this.spawnWave();
    } else if (this.state === 'fight') {
      if (this.enemies.list.every((e) => e.dead)) this.checkComplete();
    } else if (this.state === 'hold') {
      const inZone = this.distanceToMarker() <= this.holdRadius;
      if (inZone) this.holdT = Math.min(this.mission.hold || 0, this.holdT + dt);
      if (this.holdT >= (this.mission.hold || 0) * 0.5 && this.holdWave < 4) {
        this.spawnCounterAttack(2, 2.4);
        this.holdWave = 4;
      }
      this.paintObjective();
      if (this.holdT >= (this.mission.hold || 0)) {
        this.holdDone = true;
        this.complete();
      }
    }

    if (this.dmgTimer > 0) {
      this.dmgTimer = Math.max(0, this.dmgTimer - dt);
      if (this.dmgTimer === 0 && this.hud.dmg) this.hud.dmg.style.opacity = '0';
    }
    this.paintHealth();
  }

  state_() {
    return {
      mission: this.mission.id,
      state: this.state,
      kills: this.kills,
      headshots: this.headshots,
      hostiles: this.mission.hostiles,
      elapsed: Math.round(this.elapsed),
      damageTaken: Math.round(this.damageTaken),
      distance: Math.round(this.distanceToMarker()),
      best: this.readBest(this.mission.id),
    };
  }
}
