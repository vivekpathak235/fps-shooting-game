import * as THREE from 'three';
import { createWorld } from './world.js';
import { Player } from './player.js';
import { WeaponSystem } from './weapon.js';
import { Input } from './input.js';
import { Enemies } from './enemies.js';
import { audio } from './audio.js';
import { CG, initCrazyGames } from './crazygames.js';
import { PostFX } from './post.js';
import { autoQuality, savedQuality, saveQuality, qualityFor, QUALITY_IDS } from './quality.js';
import { createSky } from './sky.js';
import { ChunkTerrain } from './chunks.js';
import { Vehicle } from './vehicle.js';
import { Mission } from './mission.js';

const canvas = document.getElementById('game');
const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('start');
const loadFill = document.getElementById('loadfill');
const errBox = document.getElementById('err');
const ammoEl = document.getElementById('ammo');
const ammoMagEl = document.getElementById('ammoMag');
const weaponNameEl = document.getElementById('weaponName');
const fsBtn = document.getElementById('btnFullscreen');
const muteBtn = document.getElementById('btnMute');
const ammoResEl = document.getElementById('ammoRes');
const ammoSepEl = document.querySelector('#ammo .sep');
const fpsEl = document.getElementById('fps');
const reloadEl = document.getElementById('reload');
const hintEl = document.getElementById('hint');
const crosshair = document.getElementById('crosshair');
const reddot = document.getElementById('reddot');
const hitmark = document.getElementById('hitmark');
const perfEl = document.getElementById('perf');
const perfFps = document.getElementById('perfFps');
const perfCalls = document.getElementById('perfCalls');
const perfTris = document.getElementById('perfTris');
const perfChunks = document.getElementById('perfChunks');
const perfQual = document.getElementById('perfQual');

const errors = [];
window.addEventListener('error', (e) => {
  errors.push(String(e.message));
  if (errBox) errBox.textContent = errors.slice(-4).join('\n');
});
window.addEventListener('unhandledrejection', (e) => {
  errors.push(String(e.reason));
  if (errBox) errBox.textContent = errors.slice(-4).join('\n');
});

const isMobile =
  (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
  'ontouchstart' in window ||
  new URLSearchParams(location.search).has('touch');

// Graphics quality. A stored choice wins; otherwise the device hints decide,
// which is what a phone gets. Every level moves the same set of knobs, so the
// player can raise or lower it from the performance panel without a reload.
const storedQuality = savedQuality();
let qualityLocked = !!storedQuality;
let qualityId = storedQuality || autoQuality(isMobile);
let Q = qualityFor(qualityId);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !isMobile,
  powerPreference: 'high-performance',
  stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = Q.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.autoClear = false;

let post = null;
try {
  post = new PostFX(renderer);
  post.enabled = Q.post;
} catch (e) {
  post = null;
  console.warn('post-processing unavailable', e);
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.06, Q.far);
camera.rotation.order = 'YXZ';

const input = new Input(canvas);
if (input.isTouch) document.body.classList.add('touch');

let world;
let chunks;
let sky;
let player;
let vehicle;
let weapons;
let enemies;
let mission;
let running = false;
// CrazyGames staging only: their SDK owns fullscreen, the loading events and the
// mute setting, so the in-game fullscreen button is removed and their mute wins
// over ours.
let cg = null;
let cgMuted = false;
if (CG) {
  const fsBtnEl = document.getElementById('btnFullscreen');
  if (fsBtnEl) fsBtnEl.remove();
  initCrazyGames({
    onMute(m) {
      cgMuted = m;
      audio.setMuted(m);
      const mb = document.getElementById('btnMute');
      if (mb) mb.classList.toggle('muted', !!audio.muted);
    },
  }).then((c) => { cg = c; });
}
let ready = false;

let fpsAccum = 0;
let fpsFrames = 0;
let fpsValue = 0;
let lowFpsTicks = 0;
let lastCalls = 0;
let slowTicks = 0;
let ambientTimer = 0;
let lastTris = 0;
let postDropped = false;
let hudTimer = 0;
let hitmarkT = 0;
let spreadPx = 5;

function updateAmmo(info) {
  const mag = typeof info === 'number' ? info : info.mag;
  ammoMagEl.textContent = String(mag);
  const res = info && typeof info === 'object' ? info.reserve : undefined;
  const known = res !== undefined;
  ammoResEl.textContent = known ? String(res === Infinity ? '∞' : res) : '';
  if (ammoResEl) ammoResEl.style.display = known ? '' : 'none';
  if (ammoSepEl) ammoSepEl.style.display = known ? '' : 'none';
  if (ammoEl) ammoEl.classList.toggle('dry', res === 0);
  ammoEl.classList.toggle('low', mag <= 3);
}

function updateWeapon(id, name) {
  if (weaponNameEl) weaponNameEl.textContent = name;
}

function setReloading(on) {
  reloadEl.classList.toggle('on', on);
}

function onHit(hit, damage) {
  hitmarkT = 0.09;
  hitmark.classList.add('on');
  crosshair.classList.add('hit');
  return enemies && enemies.tryHit(hit, damage) ? 'enemy' : undefined;
}

async function main() {
  world = await createWorld(renderer, scene, (p) => {
    loadFill.style.width = `${Math.round(p * 100)}%`;
  });

  // streamed terrain beyond the hand-built map, all from one height field
  chunks = new ChunkTerrain(scene, {
    heightAt: world.terrainHeight,
    colorAt: world.terrainColorAt,
    treeDensity: world.treeDensityAt,
    roadAt: (x, z) => world.roads.nearRoad(x, z, 3),
    material: world.terrainMaterial,
    propGeo: world.propGeo,
    propMat: world.propMat,
    radius: Q.chunkRadius,
    caps: Q.caps,
    treeFar: Q.treeFar,
    trunkFar: Q.trunkFar,
    colliders: world.colliders,
    limit: world.bounds - 8,
  });
  if (scene.fog) scene.fog.density = Q.fog;
  // the sky sphere owns the horizon: the HDRI above it, the fog colour below,
  // so the ground can stop wherever the chunks stop without a visible edge
  sky = createSky(scene.background && scene.background.isTexture ? scene.background : null, {
    fogColor: scene.fog ? scene.fog.color.getHex() : 0xd7c1a0,
    intensity: scene.backgroundIntensity == null ? 0.92 : scene.backgroundIntensity,
  });
  scene.background = null;
  scene.add(sky.mesh);
  sky.update(camera, camera.far);
  // the player walks on the drawn streamed surface, not the analytic height
  world.setStreamSurface((x, z) => chunks.surfaceAt(x, z));
  chunks.update({ x: world.spawn.x, z: world.spawn.z });

  player = new Player(camera, world, input);
  vehicle = new Vehicle(scene, world, input, camera);
  enemies = new Enemies(world, scene, { maxAlive: isMobile ? 5 : 8 });
  weapons = new WeaponSystem(world, input, {
    onAmmo: updateAmmo,
    onWeapon: updateWeapon,
    onReload: setReloading,
    onHit,
    getTargets: () => world.targets.concat(enemies.targets),
  });
  mission = new Mission({
    world, player, enemies, weapons, camera, scene,
    onStateChange: (st) => { if (st === 'failed') running = false; },
    // retry and menu both have to put the game back into a state you can play
    // from: retry resumes the run, menu returns to the start panel
    onRestart: () => {
      overlay.classList.add('hide');
      running = true;
      if (!input.isTouch && input.lock) input.lock(); // the click that restarts is the gesture
      enemies.reset();
      enemies.ambientOn = false;
      if (weapons && weapons.refill) weapons.refill();
    },
    onMenu: () => {
      // the mission list is the menu: the start panel would cover it
      running = false;
      overlay.classList.add('hide');
    },
  });
  enemies.onKillCb = (enemy, headshot) => { if (mission) mission.onKill(headshot); };
  enemies.onPlayerHit = (dmg, from) => {
    const taken = player.damage(dmg, from);
    if (taken > 0 && mission) mission.onPlayerDamage(taken, from);
  };
  enemies.onShotSound = (from, to) => { audio.shotAt(from, to); };
  // line of sight for hostile fire: the same world targets the player's own
  // shots use, so an enemy cannot shoot through the landmark or the ground
  const losRay = new THREE.Raycaster();
  const losA = new THREE.Vector3();
  const losDir = new THREE.Vector3();
  // the terrain is a solid mesh and a ray at chest height clips it on any rise,
  // so ground is tested by height sampling and only props are raycast
  let propTargets = null;
  const losProps = () => {
    if (!propTargets) {
      const all = weapons.getTargets() || [];
      propTargets = all.filter((t) => t && t !== all[0]);
    }
    return propTargets;
  };
  enemies.losCheck = (from, to) => {
    const h0 = from.y + 1.35;
    const h1 = to.y + 1.2;
    for (let i = 1; i < 7; i++) {
      const t = i / 7;
      const x = from.x + (to.x - from.x) * t;
      const z = from.z + (to.z - from.z) * t;
      if (world.terrainY(x, z) > h0 + (h1 - h0) * t + 0.25) return false;
    }
    losA.set(from.x, h0, from.z);
    losDir.set(to.x - from.x, h1 - h0, to.z - from.z);
    const len = losDir.length();
    if (len < 0.6) return true;
    losRay.set(losA, losDir.normalize());
    losRay.far = len - 0.8;
    const hits = losRay.intersectObjects(losProps(), true);
    return hits.length === 0;
  };
  weapons.setEnvironment(scene.environment);
  weapons.setAspect(window.innerWidth / window.innerHeight);
  player.weapons = weapons; // lets the player drive ADS zoom from the equipped gun

  // quality trim for phones
  if (isMobile) {
    world.sun.shadow.mapSize.set(1024, 1024);
    world.sun.shadow.map?.dispose();
    world.sun.shadow.map = null;
  }

  updateAmmo({ mag: weapons.state.mag });
  ready = true;
  if (cg) cg.loadingStop();
  startBtn.disabled = false;
  startBtn.textContent = input.isTouch ? 'Tap to play' : 'Click to play';

  requestAnimationFrame(loop);

  // expose a small debug surface for automated checks
  window.__fps = {
    get mission() {
      return mission;
    },
    get ready() {
      return ready;
    },
    state() {
      return {
        pos: player.pos.toArray(),
        camPos: camera.position.toArray(),
        yaw: player.yaw,
        pitch: player.pitch,
        onGround: player.onGround,
        speed: player.horizontalSpeed,
        health: player.health,
        dead: player.dead,
        protected: player.protectedNow,
        mag: weapons.state.mag,
        reserve: weapons.state.reserve === Infinity ? 'unlimited' : weapons.state.reserve,
        reloading: weapons.state.reloading,
        shots: weapons.shots,
        hits: weapons.hits,
        weapon: weapons.activeId,
        weapons: weapons.debugState(),
        fps: fpsValue,
        ads: player.adsT,
        aiming: input.aiming,
        fov: camera.fov,
        recoilPending: player.recoilPending,
        bounds: world.bounds,
        colliders: world.colliders.length,
        targets: world.targets.length,
        chunks: chunks ? chunks.stats : null,
        roads: world.roads ? world.roads.stats() : null,
        water: world.water ? world.water.stats() : null,
        sky: sky ? sky.stats() : null,
        audio: audio.ambienceState(),
        vehicle: vehicle ? vehicle.state() : null,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        enemies: enemies ? enemies.state() : null,
        errors: errors.slice(),
      };
    },
    setPos(x, z, y) {
      player.teleport(x, z, y);
    },
    look(yaw, pitch) {
      player.lookAt(yaw, pitch);
    },
    lookPixels(dx, dy) {
      input.lookX += dx;
      input.lookY += dy;
    },
    key(code, down) {
      if (down) input.keys.add(code);
      else input.keys.delete(code);
      if (code === 'Space' && down) input.jumpQueued = true;
      if (code === 'KeyR' && down) input.reloadQueued = true;
    },
    fire() {
      input.firing = true;
    },
    stopFire() {
      input.firing = false;
    },
    reload() {
      weapons.startReload();
    },
    simulate(seconds, step = 1 / 60) {
      const n = Math.max(1, Math.round(seconds / step));
      for (let i = 0; i < n; i++) {
        if (vehicle) vehicle.tick(step, player);
        if (vehicle && vehicle.driving) {
          player.pos.copy(vehicle.pos);
          weapons.scene.visible = false;
        } else {
          if (weapons) weapons.scene.visible = true;
          if (player) player.update(step);
          if (weapons) weapons.update(step, player);
        }
        if (enemies) enemies.update(step, player);
        if (mission) mission.update(step);
        if (chunks) chunks.update(player.pos);
        if (sky) sky.update(camera, camera.far);
        // ambience follows where he is: how open and high the ground is, how
        // much forest is around him, and how close the water is
        ambientTimer += step;
    if (ambientTimer > 0.15) {
      const p = player.pos;
      const forest = world.treeDensityAt ? world.treeDensityAt(p.x, p.z, p.y, 0) : 0;
      const water = world.water ? world.water.proximity(p.x, p.z) : 0;
      const exposure = Math.min(1, Math.max(0, (p.y - 30) / 220));
      audio.updateAmbient(ambientTimer, { forest, water, exposure });
      ambientTimer = 0;
    }
      }
      return {
        shots: weapons ? weapons.shots : 0,
        mag: weapons ? weapons.state.mag : 0,
        pos: player ? player.pos.toArray() : null,
        yaw: player ? player.yaw : 0,
        pitch: player ? player.pitch : 0,
        firing: input.firing,
        firePointer: input._firePointer,
        lookPointer: input._lookPointer,
      };
    },
    advance(seconds, step = 1 / 60) {
      const n = Math.max(1, Math.round(seconds / step));
      for (let i = 0; i < n; i++) {
        if (vehicle) vehicle.tick(step, player);
        if (vehicle && vehicle.driving) {
          player.pos.copy(vehicle.pos);
          weapons.scene.visible = false;
        } else {
          if (weapons) weapons.scene.visible = true;
          if (player) player.update(step);
          if (weapons) weapons.update(step, player);
        }
        if (enemies) enemies.update(step, player);
        if (mission) mission.update(step);
        if (chunks) chunks.update(player.pos);
        if (sky) sky.update(camera, camera.far);
        // ambience follows where he is: how open and high the ground is, how
        // much forest is around him, and how close the water is
        ambientTimer += step;
    if (ambientTimer > 0.15) {
      const p = player.pos;
      const forest = world.treeDensityAt ? world.treeDensityAt(p.x, p.z, p.y, 0) : 0;
      const water = world.water ? world.water.proximity(p.x, p.z) : 0;
      const exposure = Math.min(1, Math.max(0, (p.y - 30) / 220));
      audio.updateAmbient(ambientTimer, { forest, water, exposure });
      ambientTimer = 0;
    }
      }
      if (post) post.render(scene, camera, weapons.scene, weapons.camera, step);
      else {
        renderer.clear();
        renderer.render(scene, camera);
        renderer.clearDepth();
        renderer.render(weapons.scene, weapons.camera);
      }
      updateHud(step);
    },
    renderOnce() {
      if (post) {
        post.render(scene, camera, weapons.scene, weapons.camera, 0);
        return;
      }
      renderer.clear();
      renderer.render(scene, camera);
      renderer.clearDepth();
      renderer.render(weapons.scene, weapons.camera);
    },
    get post() {
      return post;
    },
    get world() {
      return world;
    },
    // scene-only render stats, for the perf and regression suites
    sceneInfo() {
      renderer.info.reset();
      renderer.info.autoReset = false;
      renderer.clear();
      renderer.render(scene, camera);
      const out = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      renderer.info.autoReset = true;
      return out;
    },
    get chunks() {
      return chunks;
    },
    get vehicle() {
      return vehicle;
    },
    enterCar() {
      if (vehicle) vehicle.enter(player);
      return vehicle ? vehicle.state() : null;
    },
    exitCar() {
      if (vehicle) vehicle.exit(player);
      return vehicle ? vehicle.state() : null;
    },
    carTeleport(x, z, yaw) {
      if (vehicle) vehicle.teleport(x, z, yaw);
      return vehicle ? vehicle.state() : null;
    },
    setCarMode(m) {
      if (vehicle) { vehicle.mode = m; vehicle.gear = 1; }
      return vehicle ? vehicle.state() : null;
    },
    THREE,
    get scene() {
      return scene;
    },
    get camera() {
      return camera;
    },
    get player() {
      return player;
    },
    get weapons() {
      return weapons;
    },
    get pistol() {
      return weapons.guns.pistol;
    },
    get renderer() {
      return renderer;
    },
    get world() {
      return world;
    },
    // scene-only render stats, for the perf and regression suites
    sceneInfo() {
      renderer.info.reset();
      renderer.info.autoReset = false;
      renderer.clear();
      renderer.render(scene, camera);
      const out = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      renderer.info.autoReset = true;
      return out;
    },
    get enemies() {
      return enemies;
    },
    get input() {
      return input;
    },
    get audioRef() {
      return audio;
    },
    toggleMute() {
      return audio.toggleMute();
    },
    setMuted(m) {
      audio.setMuted(m);
      return audio.ambienceState();
    },
    setSkyClamp(r, g, b) {
      if (sky) sky.setClampMul(r, g, b);
      return sky ? sky.stats() : null;
    },
    setSkyHorizon(v) {
      if (sky) sky.setHorizon(v);
      return sky ? sky.stats() : null;
    },
    setQuality(id) {
      applyQuality(id);
      return { quality: qualityId, label: Q.label, caps: Q.caps, radius: Q.chunkRadius, pixelRatio: renderer.getPixelRatio(), shadows: renderer.shadowMap.enabled, far: camera.far, post: post ? post.enabled : false };
    },
    quality() {
      return { id: qualityId, label: Q.label, caps: Q.caps, radius: Q.chunkRadius, treeFar: Q.treeFar, trunkFar: Q.trunkFar, pixelRatio: renderer.getPixelRatio(), shadows: renderer.shadowMap.enabled, far: camera.far, fog: scene.fog ? scene.fog.density : null, post: post ? post.enabled : false, perfOn };
    },
    setPerf(on) {
      setPerf(on);
      return perfOn;
    },
    setSensitivity(v) {
      return input.setSensitivity(v);
    },
    getSensitivity() {
      return input.getSensitivity();
    },
    setAdsSensitivity(v) {
      return input.setAdsSensitivity(v);
    },
    getAdsSensitivity() {
      return input.getAdsSensitivity();
    },
    setAds(on) {
      input.aiming = !!on;
      return input.aiming;
    },
    opticInfo() {
      const g = weapons.active.model.optic;
      return { hasOptic: !!g, adsT: player.adsT };
    },
    weaponInfo() {
      return {
        active: weapons.activeId,
        adsT: weapons.adsT,
        adsFov: weapons.active.config.adsFov,
        damage: weapons.active.config.damage,
        pitchKick: weapons.active.config.pitchKick,
        yawKick: weapons.active.config.yawKick,
        spread: weapons.active.config.spread,
        adsSpread: weapons.active.config.adsSpread,
        interval: weapons.active.config.interval,
        recover: weapons.active.config.recover,
      };
    },
  };
}

function updateHud(dt) {
  if (weapons) {
    const ads = player.adsT;
    const movingSpread = Math.min(1, player.horizontalSpeed / player.walkSpeed);
    const target =
      (5 + movingSpread * 7 + Math.min(1, weapons.active.recoil) * 7 + (player.onGround ? 0 : 6)) *
      (1 - ads * 0.55);
    spreadPx += (target - spreadPx) * Math.min(1, dt * 14);
    crosshair.style.setProperty('--spread', `${spreadPx.toFixed(1)}px`);
    const hasOptic = !!(weapons.active.model && weapons.active.model.optic);
    crosshair.classList.toggle('ads', ads > 0.45 && !hasOptic);
    if (reddot) reddot.classList.toggle('on', hasOptic && ads > 0.5);
  }
  if (hitmarkT > 0) {
    hitmarkT -= dt;
    if (hitmarkT <= 0) {
      hitmark.classList.remove('on');
      crosshair.classList.remove('hit');
    }
  }
  hudTimer += dt;
  if (hudTimer > 0.35) {
    hudTimer = 0;
    fpsValue = Math.round(fpsAccum / Math.max(1, fpsFrames));
    fpsEl.textContent = `${fpsValue} FPS`;
    if (perfOn && perfEl) {
      perfFps.textContent = String(fpsValue);
      perfCalls.textContent = String(lastCalls);
      perfTris.textContent = lastTris > 9999 ? `${Math.round(lastTris / 1000)}k` : String(lastTris);
      perfChunks.textContent = chunks ? String(chunks.stats.chunks) : '--';
      perfQual.textContent = Q.label;
    }
    // a device that cannot hold a frame at the level it started on steps down
    // once, on measured frame time - but never overrides a level the player
    // picked himself
    if (!qualityLocked && running && fpsValue > 0 && fpsValue < 22) {
      slowTicks++;
      if (slowTicks >= 6) {
        slowTicks = 0;
        if (qualityId === 'high') applyQuality('medium', true);
        else if (qualityId === 'medium') applyQuality('low', true);
      }
    } else if (fpsValue >= 26) {
      slowTicks = 0;
    }
    // if the phone cannot hold the post pass, drop it rather than stutter
    if (post && post.enabled && !postDropped && isMobile && running) {
      if (fpsValue > 0 && fpsValue < 26) lowFpsTicks++;
      else lowFpsTicks = 0;
      if (lowFpsTicks >= 5) {
        post.enabled = false;
        postDropped = true;
      }
    }
    fpsAccum = 0;
    fpsFrames = 0;
  }
}

let lastTime = performance.now();
// The frame body is wrapped: one exception used to skip the requestAnimationFrame
// at the end of the loop and end the game for good - the screen went black while
// the HUD stayed up (the way it died on his phone on 2 Jan). Now a bad frame is
// recorded and the loop carries on.
function loop(now) {
  try {
    frame(now);
  } catch (e) {
    if (errors.length > 24) errors.shift();
    errors.push(String(e && e.stack ? e.stack : e));
    if (errBox) errBox.textContent = errors.slice(-4).join('\n');
    if (typeof console !== 'undefined' && console.error) console.error(e);
    renderer.info.autoReset = true;
  }
  requestAnimationFrame(loop);
}

function frame(now) {
  const raw = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(0.05, Math.max(0.0001, raw));
  fpsAccum += 1 / Math.max(0.0001, raw);
  fpsFrames++;
  // the readout wants the whole frame - shadow pass, world, post - so the
  // counters are reset here and read back in the HUD update
  renderer.info.autoReset = false;
  renderer.info.reset();

  if (running && player) {
    vehicle.tick(dt, player);
    if (vehicle.driving) {
      // the truck is the player: enemies chase it, the gun is holstered
      player.pos.copy(vehicle.pos);
      weapons.scene.visible = false;
    } else {
      weapons.scene.visible = true;
      player.update(dt);
      weapons.update(dt, player);
    }
    enemies.update(dt, player);
    if (mission) mission.update(dt);
    world.update(dt, player.pos);
    if (chunks) chunks.update(player.pos);
    if (sky) sky.update(camera, camera.far);
    // ambience follows where he is: how open and high the ground is, how much
    // forest is around him, and how close the water is
    ambientTimer += dt;
    if (ambientTimer > 0.15) {
      const p = player.pos;
      const forest = world.treeDensityAt ? world.treeDensityAt(p.x, p.z, p.y, 0) : 0;
      const water = world.water ? world.water.proximity(p.x, p.z) : 0;
      const exposure = Math.min(1, Math.max(0, (p.y - 30) / 220));
      audio.updateAmbient(ambientTimer, { forest, water, exposure });
      ambientTimer = 0;
    }
  }
  updateHud(dt);

  if (post) {
    // no motion blur: drag-to-aim is the same input as a flick, so any smear
    // would fire while he is aiming. Shake and the FOV kick carry the feel.
    post.setMotion(0, 0, 1);
    post.render(scene, camera, weapons.scene, weapons.camera, dt);
  } else {
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(weapons.scene, weapons.camera);
  }
  // read back after the whole frame: shadow pass, world and post all counted.
  // autoReset goes back to its default afterwards so anything else that
  // renders and reads the counters still gets its own numbers, not the frame's
  lastCalls = renderer.info.render.calls;
  lastTris = renderer.info.render.triangles;
  renderer.info.autoReset = true;
}

let autoFullscreenTried = false;
let autoFullscreenAttempts = 0;
// Browsers only grant fullscreen from a user gesture, so the first tap on
// play goes fullscreen by itself. A request can still be refused - on desktop
// the pointer-lock request in the same gesture often wins the race - so a
// refusal does not count as tried: the next tap asks again, up to three times.
// Once he leaves fullscreen himself we never force it back on; the button
// still toggles it manually.
function tryAutoFullscreen() {
  if (autoFullscreenTried) return;
  if (new URLSearchParams(location.search).has('nofs')) return;
  if (autoFullscreenAttempts >= 3) return;
  autoFullscreenAttempts++;
  try {
    if (fsElement() || !fsEnabled()) { autoFullscreenTried = true; return; }
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) { autoFullscreenTried = true; return; }
    const p = req.call(el);
    if (p && typeof p.then === 'function') {
      p.then(
        () => { autoFullscreenTried = true; },
        () => { /* refused: leave it armed for the next tap */ }
      );
    } else {
      autoFullscreenTried = true;
    }
  } catch (_) {}
}

// A refused request stays armed: the next tap anywhere asks again, up to the
// three-attempt cap, and stops for good once one succeeds. A tap after he has
// left fullscreen himself never re-enters, because success disarms it.
document.addEventListener('pointerdown', () => {
  if (!autoFullscreenTried) tryAutoFullscreen();
}, { capture: true, passive: true });

function start() {
  audio.init();
  // ambience starts with the same gesture that unlocks the context, never
  // before it, and the mute choice is remembered
  try {
    if (localStorage.getItem('fps.muted') === '1') audio.setMuted(true);
  } catch (e) {
    /* private mode */
  }
  audio.startAmbience();
  overlay.classList.add('hide');
  running = true;
  if (mission) mission.start();
  if (cg) cg.gameplayStart();
  if (enemies && !enemies.started) enemies.start(player);
  // pointer lock first: it needs the same user gesture that fullscreen wants
  if (!input.isTouch) input.lock();
  tryAutoFullscreen();
  setTimeout(() => hintEl.classList.add('hide'), 7000);
}

startBtn.addEventListener('click', (e) => {
  e.preventDefault();
  start();
});

canvas.addEventListener('click', () => {
  if (!running) start();
});

input.onLockChange = (locked) => {
  if (!locked && !input.isTouch) {
    running = false;
    if (cg) cg.gameplayStop();
    // the mission releases the cursor itself when it shows the results panel;
    // the start overlay must not come up over the top of it
    const resultsUp = mission && (mission.state === 'done' || mission.state === 'failed');
    if (!resultsUp) {
      overlay.classList.remove('hide');
      startBtn.textContent = 'Click to resume';
    }
  }
};

function resizeViewport() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pixelRatio));
  renderer.setSize(w, h, false);
  if (post) post.setSize(w, h);
  if (weapons) weapons.setAspect(w / h);
}

window.addEventListener('resize', resizeViewport);
window.addEventListener('orientationchange', () => {
  resizeViewport();
  setTimeout(resizeViewport, 350); // the browser reports the old size for a moment
});

// ---- fullscreen ----
const FS_ENTER = 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5';
const FS_EXIT = 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5';
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const fsEnabled = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
function syncFsIcon() {
  if (!fsBtn) return;
  const path = fsBtn.querySelector('path');
  if (path) path.setAttribute('d', fsElement() ? FS_EXIT : FS_ENTER);
  fsBtn.title = fsElement() ? 'Exit fullscreen' : 'Fullscreen';
  fsBtn.setAttribute('aria-label', fsBtn.title);
}
// ---------- performance panel ----------
// Off by default. It exists so a number can be read off the phone the game is
// actually played on, instead of guessing from a desktop. Tapping the quality
// row steps through the levels and stores the choice.
let perfOn = false;
function setPerf(on) {
  perfOn = !!on;
  if (perfEl) perfEl.classList.toggle('on', perfOn);
}
function applyQuality(id, auto = false) {
  if (!QUALITY_IDS.includes(id)) return;
  qualityId = id;
  Q = qualityFor(id);
  // an automatic step down is not a choice, so it is not stored and it does
  // not stop the game from stepping down again if the frame time stays bad
  if (!auto) {
    qualityLocked = true;
    saveQuality(id);
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (post) post.setSize(window.innerWidth, window.innerHeight);
  if (renderer.shadowMap.enabled !== Q.shadows) {
    renderer.shadowMap.enabled = Q.shadows;
    scene.traverse((o) => {
      if (!o.material) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) m.needsUpdate = true;
    });
  }
  camera.far = Q.far;
  camera.updateProjectionMatrix();
  if (scene.fog) scene.fog.density = Q.fog;
  // the sky sphere follows the new far plane
  if (sky) sky.update(camera, camera.far);
  if (post) post.enabled = Q.post;
  if (chunks) chunks.setQuality({ radius: Q.chunkRadius, caps: Q.caps, treeFar: Q.treeFar, trunkFar: Q.trunkFar });
  if (perfQual) perfQual.textContent = Q.label;
}
if (fpsEl) {
  fpsEl.style.pointerEvents = 'auto';
  fpsEl.style.cursor = 'pointer';
  fpsEl.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setPerf(!perfOn);
  });
}
if (perfQual) {
  perfQual.style.pointerEvents = 'auto';
  perfQual.style.cursor = 'pointer';
  perfQual.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const i = QUALITY_IDS.indexOf(qualityId);
    applyQuality(QUALITY_IDS[(i + 1) % QUALITY_IDS.length]);
  });
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'F3' || e.code === 'KeyP') {
    if (e.repeat) return;
    setPerf(!perfOn);
  }
});

if (muteBtn) {
  const paint = () => muteBtn.classList.toggle('muted', !!audio.muted);
  paint();
  muteBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (cgMuted) return; // the portal has muted us; the button must not undo it
    audio.toggleMute();
    paint();
  });
}

if (fsBtn) {
  if (!fsEnabled()) {
    fsBtn.style.display = 'none'; // browser has no fullscreen API (e.g. iPhone Safari)
  } else {
    fsBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (!fsElement()) {
          const el = document.documentElement;
          const req = el.requestFullscreen || el.webkitRequestFullscreen;
          const p = req && req.call(el);
          if (p && typeof p.then === 'function') {
            p.then(() => { syncFsIcon(); resizeViewport(); }, () => {});
          }
        } else {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) {
            const p = exit.call(document);
            if (p && typeof p.then === 'function') p.then(() => { syncFsIcon(); resizeViewport(); }, () => {});
          }
        }
      } catch (_) {}
    });
  }
  for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(ev, () => {
      syncFsIcon();
      resizeViewport();
      setTimeout(resizeViewport, 350);
    });
  }
  syncFsIcon();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { running = false; if (cg) cg.gameplayStop(); }
});

// ---- sensitivity sliders ----
function wireSettings() {
  const look = document.getElementById('sensLook');
  const lookVal = document.getElementById('sensLookVal');
  const ads = document.getElementById('sensAds');
  const adsVal = document.getElementById('sensAdsVal');
  if (look && lookVal) {
    look.value = String(input.getSensitivity());
    lookVal.textContent = Number(input.getSensitivity()).toFixed(2);
    look.addEventListener('input', () => {
      const v = input.setSensitivity(look.value);
      lookVal.textContent = v.toFixed(2);
    });
    look.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  if (ads && adsVal) {
    ads.value = String(input.getAdsSensitivity());
    adsVal.textContent = Number(input.getAdsSensitivity()).toFixed(2);
    ads.addEventListener('input', () => {
      const v = input.setAdsSensitivity(ads.value);
      adsVal.textContent = v.toFixed(2);
    });
    ads.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
}
wireSettings();

main().catch((e) => {
  errors.push(String(e && e.stack ? e.stack : e));
  if (errBox) errBox.textContent = String(e && e.message ? e.message : e);
  console.error(e);
});
